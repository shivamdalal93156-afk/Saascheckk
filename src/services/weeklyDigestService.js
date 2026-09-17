import { query } from '../config/db.js';
import { extractLatestUserMessage } from './wasteLedgerService.js';
import { fetchWithRetry } from './suggestionGenerator.js';

/**
 * Redacts secrets, API keys, bearer tokens, and DB URIs from prompt snippets.
 */
export function redactSecrets(text) {
  if (!text) return '';
  return text
    // 1. Specific known provider prefix patterns
    .replace(/AQ\.[a-zA-Z0-9_-]{15,}/gi, '[REDACTED_API_KEY]')
    .replace(/AIza[a-zA-Z0-9_-]{30,}/gi, '[REDACTED_API_KEY]')
    .replace(/sk-ant-[a-zA-Z0-9_-]{15,}/gi, '[REDACTED_API_KEY]')
    .replace(/sk-[a-zA-Z0-9_-]{15,}/gi, '[REDACTED_API_KEY]')
    .replace(/xox[baprs]-[a-zA-Z0-9_-]{10,}/gi, '[REDACTED_TOKEN]')
    
    // 2. Auth tokens & DB URIs
    .replace(/Bearer\s+[a-zA-Z0-9\._\-]{15,}/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/(postgres|postgresql|mongodb|mysql):\/\/[^\s'"]+/gi, '[REDACTED_DATABASE_URI]')
    
    // 3. Generic context-based secret assignment (e.g. key = "xyz...", api_key: "abc...")
    .replace(/(?:key|token|secret|api_key|apikey|password|auth)\s*[:=]\s*['"]?([a-zA-Z0-9._-]{20,})['"]?/gi, (match, secret) => {
      return match.replace(secret, '[REDACTED_SECRET]');
    });
}

/**
 * Fetches model auto-routing summary metrics from public.routing_suggestions_log.
 * 
 * @param {string} orgId - Organization UUID.
 * @param {Array<string>|string|null} [developerKeyIds=null] - Developer key ID(s) filter.
 * @param {number} [days=7] - Interval in days.
 */
export async function fetchModelRoutingSummary(orgId, developerKeyIds = null, days = 7) {
  let devKeyClause = '';
  const params = [orgId];
  let paramIdx = 2;

  if (developerKeyIds) {
    if (Array.isArray(developerKeyIds) && developerKeyIds.length > 0) {
      params.push(developerKeyIds);
      devKeyClause = ` AND developer_key_id = ANY($${paramIdx}::uuid[])`;
      paramIdx++;
    } else if (typeof developerKeyIds === 'string') {
      params.push(developerKeyIds);
      devKeyClause = ` AND developer_key_id = $${paramIdx}`;
      paramIdx++;
    }
  }

  const daysInt = parseInt(days, 10) || 7;

  try {
    const summaryRes = await query(
      `SELECT 
         COUNT(*)::integer as total_evaluations,
         COUNT(*) FILTER (WHERE was_auto_routed = true)::integer as total_auto_routed,
         COUNT(*) FILTER (WHERE was_auto_routed = false)::integer as total_passthrough,
         COALESCE(SUM(estimated_savings_usd) FILTER (WHERE was_auto_routed = true), 0)::numeric as aggregate_routing_savings_usd,
         COUNT(*) FILTER (WHERE routing_miss = true OR escalated_to_original = true)::integer as cascade_escalation_count,
         COALESCE(SUM(wasted_cheap_cost_usd) FILTER (WHERE routing_miss = true OR escalated_to_original = true), 0)::numeric as cascade_wasted_cost_usd
       FROM public.routing_suggestions_log
       WHERE org_id = $1 ${devKeyClause} AND created_at >= NOW() - INTERVAL '${daysInt} days'`,
      params
    );

    const row = summaryRes.rows[0] || {};
    const totalEvals = parseInt(row.total_evaluations || 0, 10);
    const totalRouted = parseInt(row.total_auto_routed || 0, 10);

    return {
      total_evaluations: totalEvals,
      total_auto_routed: totalRouted,
      total_passthrough: parseInt(row.total_passthrough || 0, 10),
      aggregate_routing_savings_usd: Number(parseFloat(row.aggregate_routing_savings_usd || 0).toFixed(6)),
      cascade_escalations: {
        count: parseInt(row.cascade_escalation_count || 0, 10),
        wasted_cost_usd: Number(parseFloat(row.cascade_wasted_cost_usd || 0).toFixed(6)),
        wasted_tokens: 0
      },
      complexity_metrics: {
        avg_score: 0,
        distribution: {
          simple_1_2: 0,
          moderate_3: 0,
          complex_4_5: 0
        }
      }
    };
  } catch (err) {
    console.error('[Weekly Digest] Error fetching model routing summary:', err.message);
    return {
      total_evaluations: 0,
      total_auto_routed: 0,
      total_passthrough: 0,
      aggregate_routing_savings_usd: 0,
      cascade_escalations: { count: 0, wasted_cost_usd: 0, wasted_tokens: 0 },
      complexity_metrics: { avg_score: 0, distribution: { simple_1_2: 0, moderate_3: 0, complex_4_5: 0 } }
    };
  }
}

/**
 * Builds the compact evidence packet for the top-N wasted sessions of an org over the last 7 days.
 */
export async function buildEvidencePacket(orgId, topN = 5) {
  const ledgerRes = await query(
    `SELECT 
       session_id, project_name, loop_waste_usd, missed_cache_savings_usd,
       discarded_output_usd, structural_overhead_usd, potential_optimization_usd,
       unused_file_bloat_usd, session_termination_flagged,
       (COALESCE(loop_waste_usd,0) + COALESCE(missed_cache_savings_usd,0) + COALESCE(discarded_output_usd,0) + COALESCE(unused_file_bloat_usd,0)) as waste_detected_usd,
       COALESCE(session_created_at, last_computed_at) as last_computed_at
     FROM public.waste_ledger
     WHERE org_id = $1 AND COALESCE(session_created_at, last_computed_at) >= NOW() - INTERVAL '7 days' 
       AND (COALESCE(loop_waste_usd,0) + COALESCE(missed_cache_savings_usd,0) + COALESCE(discarded_output_usd,0) + COALESCE(unused_file_bloat_usd,0)) > 0
     ORDER BY (COALESCE(loop_waste_usd,0) + COALESCE(missed_cache_savings_usd,0) + COALESCE(discarded_output_usd,0) + COALESCE(unused_file_bloat_usd,0)) DESC, COALESCE(session_created_at, last_computed_at) DESC
     LIMIT $2`,
    [orgId, topN]
  );

  const sessions = [];

  for (const ledgerRow of ledgerRes.rows) {
    const sId = ledgerRow.session_id;

    const logsRes = await query(
      `SELECT id, prompt_text, input_tokens, output_tokens, created_at
       FROM public.prompt_logs
       WHERE org_id = $1 AND session_id = $2
       ORDER BY created_at ASC`,
      [orgId, sId]
    );

    const logs = logsRes.rows;
    let selectedLogs = [];
    if (logs.length > 0) {
      if (logs.length <= 3) {
        selectedLogs = logs;
      } else {
        const midIdx = Math.floor(logs.length / 2);
        selectedLogs = [logs[0], logs[midIdx], logs[logs.length - 1]];
      }
    }

    const sanitizedSnippets = selectedLogs.map(l => {
      const rawUserMsg = extractLatestUserMessage(l.prompt_text);
      const sanitized = redactSecrets(rawUserMsg);
      const truncated = sanitized.length > 250 ? sanitized.slice(0, 250) + '...' : sanitized;
      return {
        prompt_log_id: l.id,
        sanitized_snippet: truncated
      };
    });

    sessions.push({
      evidence_row_id: sId,
      project_name: ledgerRow.project_name || 'default',
      waste_signals: {
        loop_waste_usd: parseFloat(ledgerRow.loop_waste_usd || 0),
        missed_cache_savings_usd: parseFloat(ledgerRow.missed_cache_savings_usd || 0),
        discarded_output_usd: parseFloat(ledgerRow.discarded_output_usd || 0),
        structural_overhead_usd: parseFloat(ledgerRow.structural_overhead_usd || 0),
        potential_optimization_usd: parseFloat(ledgerRow.potential_optimization_usd || 0),
        unused_file_bloat_usd: parseFloat(ledgerRow.unused_file_bloat_usd || 0),
        session_termination_flagged: Boolean(ledgerRow.session_termination_flagged),
        total_waste_detected_usd: parseFloat(ledgerRow.waste_detected_usd || 0)
      },
      prompt_snippets: sanitizedSnippets
    });
  }

  return {
    orgId,
    generatedAt: new Date().toISOString(),
    sessions
  };
}

/**
 * 2-Pass Non-LLM Grounding & Category Accuracy Validator
 */
export function validateClaim(claimObj, evidencePacket) {
  if (global.TEST_FORCE_VALIDATION_FAIL_REASON) {
    const reason = global.TEST_FORCE_VALIDATION_FAIL_REASON;
    global.TEST_FORCE_VALIDATION_FAIL_REASON = null; // Clear so it only fails once
    return { isValid: false, reason };
  }
  const citedIds = claimObj.evidence_row_ids || [];
  if (!Array.isArray(citedIds) || citedIds.length === 0) {
    return { isValid: false, reason: 'No evidence row IDs cited in claim' };
  }

  // Find cited session evidence rows in packet
  const citedSessions = evidencePacket.sessions.filter(s => citedIds.includes(s.evidence_row_id));
  if (citedSessions.length === 0) {
    return { isValid: false, reason: 'Cited evidence_row_ids do not exist in evidence packet' };
  }

  // PASS 1: Category Signal Accuracy Check (Strictly Waste Signals Only)
  const category = (claimObj.category_enum || '').toUpperCase();
  let categorySignalFired = false;

  for (const session of citedSessions) {
    const s = session.waste_signals;
    // DEBUG_LOOP and DISCARDED_OUTPUT claim types removed from weekly digest
    if (category === 'CACHE_MISS' && s.missed_cache_savings_usd > 0) {
      categorySignalFired = true;
    } else if (category === 'OVER_PROMPTING' && s.potential_optimization_usd > 0) {
      categorySignalFired = true;
    } else if (category === 'IRRELEVANT_FILE_INCLUSION' && s.unused_file_bloat_usd > 0) {
      // Strictly requires Signal 4 (unused_file_bloat_usd > 0). Since Signal 4 is parked (0), this always fails!
      categorySignalFired = true;
    }
  }

  if (!categorySignalFired) {
    return {
      isValid: false,
      reason: `Category Accuracy Fail: Category '${category}' did not correspond to any positive waste signal in cited session(s)`
    };
  }

  // PASS 2: Content-Only Term Matching Check (Strictly Prompt Snippets)
  // Excludes project_name, dollar values, category labels, and metadata to prevent trivial passes
  const snippetCorpus = citedSessions
    .flatMap(s => s.prompt_snippets.map(sn => sn.sanitized_snippet))
    .join(' ')
    .toLowerCase();

  if (!snippetCorpus || snippetCorpus.trim().length === 0) {
    return { isValid: false, reason: 'Snippet corpus is empty for cited sessions' };
  }

  const stopWords = new Set([
    'the', 'that', 'with', 'from', 'have', 'this', 'using', 'would', 'should',
    'could', 'because', 'which', 'about', 'session', 'waste', 'tokens', 'dollars',
    'detected', 'savings', 'prompt', 'code', 'error', 'entered', 'unresolved',
    'loop', 'issue', 'found', 'system', 'user', 'failed', 'status',
    'developer', 'attempted', 'tried', 'wanted', 'trying', 'attempt', 'attempts',
    'project', 'task', 'resulted', 'specifically', 'attributed', 'command',
    'execution', 'associated', 'during', 'wasted', 'costs', 'result', 'results',
    'resulting', 'app', 'application'
  ]);

  const claimTerms = (claimObj.claim || '')
    .replace(/[^\w\s]/g, '')
    .split(/\s+/)
    .filter(w => w.length >= 4 && !/^\d+$/.test(w) && !stopWords.has(w.toLowerCase()));

  if (claimTerms.length === 0) {
    return { isValid: false, reason: 'No substantive terms found in claim' };
  }

  let matchedCount = 0;
  for (const term of claimTerms) {
    if (snippetCorpus.includes(term.toLowerCase())) {
      matchedCount++;
    }
  }

  const ratio = matchedCount / claimTerms.length;

  if (ratio < 0.75) {
    return {
      isValid: false,
      reason: `Content Grounding Fail: Only ${(ratio * 100).toFixed(1)}% of substantive claim terms found in cited prompt snippets (required 75%)`
    };
  }

  // PASS 3: Numeric Dollar Verification
  const dollarRegex = /\$(\d+(?:\.\d+)?)/g;
  let dollarMatch;
  const claimDollarAmounts = [];
  while ((dollarMatch = dollarRegex.exec(claimObj.claim)) !== null) {
    claimDollarAmounts.push(parseFloat(dollarMatch[1]));
  }

  if (claimDollarAmounts.length > 0) {
    let maxAllowedWaste = 0;
    let categoryAllowedWaste = 0;
    const category = (claimObj.category_enum || '').toUpperCase();

    for (const s of citedSessions) {
      maxAllowedWaste += s.waste_signals.total_waste_detected_usd;
      // DEBUG_LOOP and DISCARDED_OUTPUT claim types removed
      if (category === 'CACHE_MISS') {
        categoryAllowedWaste += s.waste_signals.missed_cache_savings_usd;
      } else if (category === 'OVER_PROMPTING') {
        categoryAllowedWaste += s.waste_signals.potential_optimization_usd;
      }
    }

    const targetWasteVal = categoryAllowedWaste > 0 ? categoryAllowedWaste : maxAllowedWaste;
    const minAllowedWaste = targetWasteVal * 0.5 - 0.05;

    for (const amount of claimDollarAmounts) {
      if (amount > maxAllowedWaste + 0.05) {
        return {
          isValid: false,
          reason: `Numeric Accuracy Fail: Claimed cost $${amount.toFixed(2)} exceeds the maximum waste in cited sessions ($${maxAllowedWaste.toFixed(2)})`
        };
      }
      if (amount < minAllowedWaste) {
        return {
          isValid: false,
          reason: `Numeric Accuracy Fail: Claimed cost $${amount.toFixed(2)} is drastically below the actual waste ($${targetWasteVal.toFixed(2)})`
        };
      }
    }
  }

  return { isValid: true, ratio, reason: 'Grounded and category-verified' };
}

/**
 * Deterministically composes a founder-friendly narrative summary paragraph strictly from
 * spend breakdown and model auto-routing summary metrics. Zero LLM calls, zero hallucination risk.
 */
export function composeNarrativeSummary(groundedClaims, totalWasteAnalyzed = 0, sessionCount = 0, modelRoutingSummary = null, spendBreakdown = null) {
  let routingSummary = modelRoutingSummary;
  let spend = spendBreakdown;

  // Support flexible argument positions: composeNarrativeSummary(routingSummary, spendBreakdown)
  if (groundedClaims && typeof groundedClaims === 'object' && !Array.isArray(groundedClaims)) {
    if ('total_spend_usd' in groundedClaims || 'narrative_insight' in groundedClaims) {
      spend = groundedClaims;
      routingSummary = totalWasteAnalyzed;
    } else if ('total_evaluations' in groundedClaims) {
      routingSummary = groundedClaims;
      spend = totalWasteAnalyzed;
    }
  }

  let routingText = '';
  if (routingSummary && typeof routingSummary === 'object' && routingSummary.total_auto_routed > 0) {
    const escCount = routingSummary.cascade_escalations?.count || 0;
    const escText = escCount > 0 ? ` (${escCount} cascade escalation${escCount === 1 ? '' : 's'})` : '';
    const savingsVal = parseFloat(routingSummary.aggregate_routing_savings_usd || 0);
    routingText = ` Additionally, SaaSCheck's model auto-router evaluated ${routingSummary.total_evaluations} requests and auto-routed ${routingSummary.total_auto_routed} tasks to cheaper models, saving an estimated $${savingsVal.toFixed(4)}${escText}.`;
  }

  const spendText = spend?.narrative_insight || 'No API model spend recorded for this week.';
  return `${spendText}${routingText}`;
}

/**
 * Generates weekly digest for an organization.
 * Claims generation is deprecated and removed; stores spend breakdown and model routing summary.
 */
export async function generateWeeklyDigestForOrg(orgId) {
  const routingSummary = await fetchModelRoutingSummary(orgId, null, 7);
  const spendBreakdown = await fetchWeeklySpendBreakdown(orgId, 7);

  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.setDate(diff)).toISOString().split('T')[0];

  const narrativeSummary = composeNarrativeSummary([], 0, 0, routingSummary, spendBreakdown);

  const payloadToStore = {
    narrative_summary: narrativeSummary,
    model_routing_summary: routingSummary,
    spend_breakdown: spendBreakdown,
    claims: [] // Intentionally deprecated: claims section removed
  };

  // Upsert into weekly_digests
  await query(
    `INSERT INTO public.weekly_digests (
       org_id, week_start_date, grounded_claims_json, total_waste_analyzed_usd, email_sent
     ) VALUES ($1, $2, $3, $4, false)
     ON CONFLICT (org_id, week_start_date)
     DO UPDATE SET 
       grounded_claims_json = EXCLUDED.grounded_claims_json,
       total_waste_analyzed_usd = EXCLUDED.total_waste_analyzed_usd,
       created_at = NOW()`,
    [orgId, monday, JSON.stringify(payloadToStore), 0]
  );

  return getLatestWeeklyInsights(orgId);
}

/**
 * Fetches real weekly spend breakdown grouped by provider and model with week-over-week (WoW) comparison.
 * Zero-to-nonzero and zero-to-zero edge cases are explicitly guarded.
 */
export async function fetchWeeklySpendBreakdown(orgId, days = 7, referenceDate = null) {
  const daysInt = parseInt(days, 10) || 7;
  const doubleDays = daysInt * 2;

  try {
    let whereClause = `org_id = $1 AND created_at >= NOW() - INTERVAL '${doubleDays} days'`;
    let currentFilter = `WHERE created_at >= NOW() - INTERVAL '${daysInt} days'`;
    let prevFilter = `WHERE created_at >= NOW() - INTERVAL '${doubleDays} days' AND created_at < NOW() - INTERVAL '${daysInt} days'`;
    const params = [orgId];

    if (referenceDate) {
      const ref = new Date(referenceDate);
      if (!isNaN(ref.getTime())) {
        params.push(ref.toISOString());
        whereClause = `org_id = $1 AND created_at >= $2::timestamp with time zone - INTERVAL '${daysInt} days' AND created_at < $2::timestamp with time zone + INTERVAL '${daysInt} days'`;
        currentFilter = `WHERE created_at >= $2::timestamp with time zone AND created_at < $2::timestamp with time zone + INTERVAL '${daysInt} days'`;
        prevFilter = `WHERE created_at >= $2::timestamp with time zone - INTERVAL '${daysInt} days' AND created_at < $2::timestamp with time zone`;
      }
    }

    const sql = `
      SELECT 
        COALESCE(provider, 'unknown') as provider,
        COALESCE(model, 'unknown') as model,
        COALESCE(SUM(cost_usd) FILTER (${currentFilter}), 0)::numeric as current_week_spend,
        COUNT(*) FILTER (${currentFilter})::integer as current_week_requests,
        COALESCE(SUM(cost_usd) FILTER (${prevFilter}), 0)::numeric as prev_week_spend,
        COUNT(*) FILTER (${prevFilter})::integer as prev_week_requests,
        (
          SELECT project_name 
          FROM public.prompt_logs p2 
          WHERE p2.org_id = $1 
            AND p2.provider = prompt_logs.provider 
            AND p2.model = prompt_logs.model 
            AND ${referenceDate ? `p2.created_at >= $2::timestamp with time zone AND p2.created_at < $2::timestamp with time zone + INTERVAL '${daysInt} days'` : `p2.created_at >= NOW() - INTERVAL '${daysInt} days'`}
          GROUP BY project_name 
          ORDER BY SUM(cost_usd) DESC 
          LIMIT 1
        ) as primary_project
      FROM public.prompt_logs
      WHERE ${whereClause}
      GROUP BY provider, model
      HAVING COUNT(*) > 0
      ORDER BY current_week_spend DESC, prev_week_spend DESC
    `;

    const dbRes = await query(sql, params);
    const rows = dbRes.rows || [];

    let totalCurrentSpend = 0;
    let totalPrevSpend = 0;
    let totalCurrentRequests = 0;
    let totalPrevRequests = 0;

    // Group by provider
    const providerMap = {};
    let topSurgeModel = null;
    let maxIncreaseUsd = 0;

    for (const r of rows) {
      const cSpend = parseFloat(r.current_week_spend || 0);
      const pSpend = parseFloat(r.prev_week_spend || 0);
      const cReq = parseInt(r.current_week_requests || 0, 10);
      const pReq = parseInt(r.prev_week_requests || 0, 10);

      totalCurrentSpend += cSpend;
      totalPrevSpend += pSpend;
      totalCurrentRequests += cReq;
      totalPrevRequests += pReq;

      const diffUsd = cSpend - pSpend;
      if (diffUsd > maxIncreaseUsd) {
        maxIncreaseUsd = diffUsd;
        topSurgeModel = {
          provider: r.provider,
          model: r.model,
          increase_usd: Number(diffUsd.toFixed(4)),
          current_spend: Number(cSpend.toFixed(4)),
          project_name: r.primary_project && r.primary_project !== 'default' ? r.primary_project : null
        };
      }

      const pKey = (r.provider || 'unknown').toLowerCase();
      if (!providerMap[pKey]) {
        providerMap[pKey] = {
          provider: r.provider,
          total_spend_usd: 0,
          total_requests: 0,
          models: []
        };
      }

      providerMap[pKey].total_spend_usd += cSpend;
      providerMap[pKey].total_requests += cReq;
      providerMap[pKey].models.push({
        model: r.model,
        spend_usd: Number(cSpend.toFixed(4)),
        requests: cReq,
        prev_spend_usd: Number(pSpend.toFixed(4)),
        prev_requests: pReq,
        primary_project: r.primary_project || null
      });
    }

    const providers = Object.values(providerMap).map(p => ({
      ...p,
      total_spend_usd: Number(p.total_spend_usd.toFixed(4))
    }));

    totalCurrentSpend = Number(totalCurrentSpend.toFixed(4));
    totalPrevSpend = Number(totalPrevSpend.toFixed(4));

    // Calculate WoW percentage and trend with complete edge-case guards
    let wowChangePct = 0;
    let trend = 'steady'; // 'increase' | 'decrease' | 'steady' | 'new' | 'zero'
    let narrativeInsight = '';

    if (totalCurrentSpend === 0 && totalPrevSpend === 0) {
      // EDGE CASE B: Zero-to-zero
      trend = 'zero';
      wowChangePct = 0;
      narrativeInsight = 'No API model spend recorded for this week.';
    } else if (totalPrevSpend === 0 && totalCurrentSpend > 0) {
      // EDGE CASE A: Zero-to-nonzero (New activity)
      trend = 'new';
      wowChangePct = 100;
      const driverPart = topSurgeModel
        ? `, primarily driven by ${topSurgeModel.model}${topSurgeModel.project_name ? ` in '${topSurgeModel.project_name}'` : ''}`
        : '';
      narrativeInsight = `Spend totaled $${totalCurrentSpend.toFixed(2)} this week across ${totalCurrentRequests} request${totalCurrentRequests === 1 ? '' : 's'} (new activity this period${driverPart}).`;
    } else if (totalCurrentSpend === 0 && totalPrevSpend > 0) {
      // Nonzero to zero
      trend = 'decrease';
      wowChangePct = -100;
      narrativeInsight = `Spend dropped 100% this week (down from $${totalPrevSpend.toFixed(2)} to $0.00).`;
    } else {
      // Normal comparison
      const rawPct = ((totalCurrentSpend - totalPrevSpend) / totalPrevSpend) * 100;
      wowChangePct = Number(rawPct.toFixed(1));

      if (wowChangePct > 15) {
        trend = 'increase';
        const driverPart = topSurgeModel
          ? `, primarily driven by increased ${topSurgeModel.model} usage${topSurgeModel.project_name ? ` in '${topSurgeModel.project_name}'` : ''}`
          : '';
        narrativeInsight = `Spend rose ${Math.round(wowChangePct)}% this week${driverPart}.`;
      } else if (wowChangePct < -15) {
        trend = 'decrease';
        narrativeInsight = `Spend decreased ${Math.round(Math.abs(wowChangePct))}% this week compared to last week ($${totalCurrentSpend.toFixed(2)} vs $${totalPrevSpend.toFixed(2)}).`;
      } else {
        trend = 'steady';
        const sign = wowChangePct > 0 ? '+' : '';
        narrativeInsight = `Spend remained steady this week ($${totalCurrentSpend.toFixed(2)} vs $${totalPrevSpend.toFixed(2)} last week, a ${sign}${Math.round(wowChangePct)}% change).`;
      }
    }

    return {
      total_spend_usd: totalCurrentSpend,
      prev_week_spend_usd: totalPrevSpend,
      total_requests: totalCurrentRequests,
      prev_requests: totalPrevRequests,
      wow_change_pct: wowChangePct,
      wow_trend: trend,
      top_driver: topSurgeModel,
      narrative_insight: narrativeInsight,
      providers
    };
  } catch (err) {
    console.error('[Weekly Digest] Error fetching weekly spend breakdown:', err.message);
    return {
      total_spend_usd: 0,
      prev_week_spend_usd: 0,
      total_requests: 0,
      prev_requests: 0,
      wow_change_pct: 0,
      wow_trend: 'zero',
      top_driver: null,
      narrative_insight: 'No API model spend recorded for this week.',
      providers: []
    };
  }
}

/**
 * Fetches latest weekly insights for an org.
 */
export async function getLatestWeeklyInsights(orgId) {
  const dbRes = await query(
    `SELECT id, org_id, week_start_date, grounded_claims_json, total_waste_analyzed_usd, created_at
     FROM public.weekly_digests
     WHERE org_id = $1
     ORDER BY week_start_date DESC
     LIMIT 1`,
    [orgId]
  );
  if (!dbRes.rows[0]) {
    const spendBreakdown = await fetchWeeklySpendBreakdown(orgId, 7);
    const routingSummary = await fetchModelRoutingSummary(orgId, null, 7);
    const narrative = composeNarrativeSummary([], 0, 0, routingSummary, spendBreakdown);
    return {
      id: null,
      org_id: orgId,
      week_start_date: new Date().toISOString().split('T')[0],
      narrative_summary: narrative,
      grounded_claims_json: [], // Intentionally deprecated: claims section removed
      total_waste_analyzed_usd: 0,
      model_routing_summary: routingSummary,
      spend_breakdown: spendBreakdown,
      created_at: new Date().toISOString()
    };
  }

  const row = dbRes.rows[0];
  let claimsData = row.grounded_claims_json;
  let routingSummary = null;
  let spendBreakdown = null;

  if (claimsData && typeof claimsData === 'object' && !Array.isArray(claimsData)) {
    routingSummary = claimsData.model_routing_summary || await fetchModelRoutingSummary(orgId, null, 7);
    spendBreakdown = claimsData.spend_breakdown || null;
  } else {
    routingSummary = await fetchModelRoutingSummary(orgId, null, 7);
  }

  // If spend breakdown was not saved in historical DB row, compute it dynamically
  if (!spendBreakdown) {
    spendBreakdown = await fetchWeeklySpendBreakdown(orgId, 7);
  }

  // Always compose narrative summary from spend breakdown and routing telemetry
  const narrative = composeNarrativeSummary(
    [],
    0,
    0,
    routingSummary,
    spendBreakdown
  );

  return {
    id: row.id,
    org_id: row.org_id,
    week_start_date: row.week_start_date,
    narrative_summary: narrative,
    grounded_claims_json: [], // Intentionally deprecated: claims section removed
    total_waste_analyzed_usd: parseFloat(row.total_waste_analyzed_usd || 0),
    model_routing_summary: routingSummary,
    spend_breakdown: spendBreakdown,
    created_at: row.created_at
  };
}

/**
 * Classifies task type from session prompt text and recommends a specific named skill file.
 * Priority order (highest to lowest): Debugging > Database Schema > API Integration > Data Analysis > PDF/Document > Frontend UI > Generic.
 * First match wins.
 */
import { classifyTaskCategory, getSkillRecommendationForCategory, classifyTaskAndRecommendSkill } from './taskClassifier.js';

export { classifyTaskAndRecommendSkill };

/**
 * Generates the Daily Before/After Prompt-Comparison Digest Report for Founders and Developers.
 *
 * @param {string} orgId - Organization UUID.
 * @param {string|null} [userId=null] - If provided, scopes incidents to this developer only.
 */
export async function generateDailyComparisonReport(orgId, userId = null) {
  let devKeyClause = '';
  let devKeyIds = null;
  const params = [orgId];

  if (userId) {
    const keyRes = await query(`SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2`, [userId, orgId]);
    devKeyIds = keyRes.rows.map(r => r.id);
    if (devKeyIds.length === 0) {
      const routingSummaryEmpty = await fetchModelRoutingSummary(orgId, [], 1);
      return {
        report_type: 'daily_comparison',
        date: new Date().toISOString().split('T')[0],
        incidents: [],
        total_daily_waste_usd: 0,
        model_routing_summary: routingSummaryEmpty
      };
    }
    params.push(devKeyIds);
    devKeyClause = ` AND wl.developer_key_id = ANY($2::uuid[])`;
  }

  const routingSummary = await fetchModelRoutingSummary(orgId, userId ? devKeyIds : null, 1);

  const incidentsRes = await query(
    `SELECT 
       wl.session_id, wl.project_name, wl.loop_waste_usd, wl.discarded_output_usd, 
       wl.missed_cache_savings_usd, wl.unused_file_bloat_usd, COALESCE(wl.session_created_at, wl.last_computed_at) as last_computed_at,
       (COALESCE(wl.loop_waste_usd,0) + COALESCE(wl.discarded_output_usd,0) + COALESCE(wl.missed_cache_savings_usd,0)) as total_incident_waste_usd,
       lr.resolved_prompt as breakout_prompt, lr.failed_reason,
       dk.key_label as developer_name
     FROM public.waste_ledger wl
     LEFT JOIN public.loop_resolutions lr ON wl.session_id = lr.session_id
     LEFT JOIN public.developer_keys dk ON wl.developer_key_id = dk.id
     WHERE wl.org_id = $1 ${devKeyClause}
       AND (COALESCE(wl.loop_waste_usd,0) + COALESCE(wl.discarded_output_usd,0) + COALESCE(wl.missed_cache_savings_usd,0)) > 0
     ORDER BY COALESCE(wl.session_created_at, wl.last_computed_at) DESC
     LIMIT 10`,
    params
  );

  const incidents = [];
  let totalDailyWaste = 0;

  for (const row of incidentsRes.rows) {
    const wasteCost = parseFloat(row.total_incident_waste_usd || 0);
    totalDailyWaste += wasteCost;

    const logsRes = await query(
      `SELECT prompt_text, created_at FROM public.prompt_logs 
       WHERE org_id = $1 AND session_id = $2 
       ORDER BY created_at ASC`,
      [orgId, row.session_id]
    );

    const promptsSequence = logsRes.rows.map(l => redactSecrets(extractLatestUserMessage(l.prompt_text)));
    const whatYouDidText = promptsSequence.length > 0
      ? promptsSequence.join('\n ➔ ')
      : 'Session prompts sequence';

    // Construct "What you should have done instead"
    let wasteType = 'Prompt Iteration Waste';
    if (parseFloat(row.loop_waste_usd || 0) > 0) wasteType = 'Loop Repeat Waste';
    else if (parseFloat(row.discarded_output_usd || 0) > 0) wasteType = 'Discarded Output Waste';
    else if (parseFloat(row.missed_cache_savings_usd || 0) > 0) wasteType = 'Missed Cache Opportunity';

    let whatShouldHaveDone = row.breakout_prompt;
    if (!whatShouldHaveDone) {
      if (promptsSequence.length > 1) {
        whatShouldHaveDone = `Consolidated Prompt: "${promptsSequence[0]} Include complete error context, required dependencies, and write production-ready code in one step."`;
      } else if (promptsSequence.length === 1) {
        whatShouldHaveDone = `Optimized Prompt: "${promptsSequence[0]} [Provide explicit constraints and target outputs up-front to prevent discard/retry loops]."`;
      } else {
        whatShouldHaveDone = 'Use a single consolidated prompt with explicit constraints instead of multi-step trial and error.';
      }
    }

    // Feature 2: Skill-File Coaching Tag (Disabled: pending real skill file validation)
    const turnCount = logsRes.rows.length;
    let coachingNote = null;

    incidents.push({
      session_id: row.session_id,
      developer_name: row.developer_name || 'Developer Key',
      project_name: row.project_name || 'default-project',
      waste_type: wasteType,
      waste_cost_usd: Number(wasteCost.toFixed(4)),
      what_you_did: whatYouDidText,
      what_you_should_have_done: whatShouldHaveDone,
      coaching_note: coachingNote,
      timestamp: row.last_computed_at
    });
  }

  return {
    report_type: 'daily_comparison',
    date: new Date().toISOString().split('T')[0],
    total_daily_waste_usd: Number(totalDailyWaste.toFixed(4)),
    recipient_scope: userId ? 'developer_only' : 'founder_aggregate',
    model_routing_summary: routingSummary,
    incidents
  };
}
