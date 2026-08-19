import { query } from '../config/db.js';
import { extractLatestUserMessage } from './wasteLedgerService.js';
import { fetchWithRetry } from './suggestionGenerator.js';

/**
 * Redacts secrets, API keys, bearer tokens, and DB URIs from prompt snippets.
 */
export function redactSecrets(text) {
  if (!text) return '';
  return text
    .replace(/sk-[a-zA-Z0-9_-]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[a-zA-Z0-9\._\-]+/g, 'Bearer [REDACTED_TOKEN]')
    .replace(/(postgres|postgresql|mongodb|mysql):\/\/[^\s]+/g, '[REDACTED_DATABASE_URI]');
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
         COALESCE(SUM(wasted_cheap_cost_usd) FILTER (WHERE routing_miss = true OR escalated_to_original = true), 0)::numeric as cascade_wasted_cost_usd,
         COALESCE(SUM(wasted_cheap_tokens) FILTER (WHERE routing_miss = true OR escalated_to_original = true), 0)::integer as cascade_wasted_tokens,
         ROUND(COALESCE(AVG(complexity_score), 0), 2)::numeric as avg_complexity_score,
         COUNT(*) FILTER (WHERE complexity_score <= 2)::integer as simple_task_count,
         COUNT(*) FILTER (WHERE complexity_score = 3)::integer as moderate_task_count,
         COUNT(*) FILTER (WHERE complexity_score >= 4)::integer as complex_task_count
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
        wasted_tokens: parseInt(row.cascade_wasted_tokens || 0, 10)
      },
      complexity_metrics: {
        avg_score: Number(parseFloat(row.avg_complexity_score || 0).toFixed(2)),
        distribution: {
          simple_1_2: parseInt(row.simple_task_count || 0, 10),
          moderate_3: parseInt(row.moderate_task_count || 0, 10),
          complex_4_5: parseInt(row.complex_task_count || 0, 10)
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
    if (category === 'DEBUG_LOOP' && (s.loop_waste_usd > 0 || s.session_termination_flagged)) {
      categorySignalFired = true;
    } else if (category === 'CACHE_MISS' && s.missed_cache_savings_usd > 0) {
      categorySignalFired = true;
    } else if (category === 'DISCARDED_OUTPUT' && s.discarded_output_usd > 0) {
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
      if (category === 'DEBUG_LOOP') {
        categoryAllowedWaste += s.waste_signals.loop_waste_usd;
      } else if (category === 'CACHE_MISS') {
        categoryAllowedWaste += s.waste_signals.missed_cache_savings_usd;
      } else if (category === 'DISCARDED_OUTPUT') {
        categoryAllowedWaste += s.waste_signals.discarded_output_usd;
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
 * validated grounded claims and session evidence totals. Zero extra LLM calls, zero hallucination risk.
 */
export function composeNarrativeSummary(groundedClaims, totalWasteAnalyzed = 0, sessionCount = 0, modelRoutingSummary = null) {
  const claims = Array.isArray(groundedClaims) ? groundedClaims : (groundedClaims?.claims || []);
  const totalWaste = typeof totalWasteAnalyzed === 'number' ? totalWasteAnalyzed : parseFloat(totalWasteAnalyzed || 0);

  let routingText = '';
  if (modelRoutingSummary && typeof modelRoutingSummary === 'object' && modelRoutingSummary.total_auto_routed > 0) {
    const escCount = modelRoutingSummary.cascade_escalations?.count || 0;
    const escText = escCount > 0 ? ` (${escCount} cascade escalation${escCount === 1 ? '' : 's'})` : '';
    const savingsVal = parseFloat(modelRoutingSummary.aggregate_routing_savings_usd || 0);
    routingText = ` Additionally, SaaSCheck's model auto-router evaluated ${modelRoutingSummary.total_evaluations} requests and auto-routed ${modelRoutingSummary.total_auto_routed} tasks to cheaper models, saving an estimated $${savingsVal.toFixed(4)}${escText}.`;
  }

  if (!claims || claims.length === 0) {
    const sLabel = sessionCount === 1 ? '1 active development session' : `${sessionCount || 'all'} active development sessions`;
    return `This week your organization logged $${totalWaste.toFixed(4)} across ${sLabel} with zero flagged AI waste patterns. All prompt interactions met efficiency standards.${routingText}`;
  }

  // Aggregate stats by category
  const categories = {
    DEBUG_LOOP: { count: 0, label: 'prompt retry loops' },
    CACHE_MISS: { count: 0, label: 'missed prompt caching opportunities' },
    DISCARDED_OUTPUT: { count: 0, label: 'discarded AI completion outputs' },
    OVER_PROMPTING: { count: 0, label: 'over-prompting overhead' },
    IRRELEVANT_FILE_INCLUSION: { count: 0, label: 'unused file bloat' }
  };

  const citedSessionIds = new Set();

  for (const claim of claims) {
    const cat = (claim.category_enum || '').toUpperCase();
    if (categories[cat]) {
      categories[cat].count++;
    }
    if (Array.isArray(claim.evidence_row_ids)) {
      claim.evidence_row_ids.forEach(id => citedSessionIds.add(id));
    }
  }

  const activeSessionsCount = sessionCount > 0 ? sessionCount : (citedSessionIds.size > 0 ? citedSessionIds.size : 1);
  const sessionText = activeSessionsCount === 1 ? '1 session' : `${activeSessionsCount} sessions`;

  // Build category sentences
  const catSummaries = [];
  if (categories.DEBUG_LOOP.count > 0) {
    const verb = categories.DEBUG_LOOP.count === 1 ? 'was' : 'were';
    const pLabel = categories.DEBUG_LOOP.count === 1 ? '1 prompt loop pattern' : `${categories.DEBUG_LOOP.count} prompt loop patterns`;
    catSummaries.push(`${pLabel} ${verb} flagged`);
  }
  if (categories.CACHE_MISS.count > 0) {
    const verb = categories.CACHE_MISS.count === 1 ? 'was' : 'were';
    const pLabel = categories.CACHE_MISS.count === 1 ? '1 cache miss opportunity' : `${categories.CACHE_MISS.count} cache miss opportunities`;
    catSummaries.push(`${pLabel} ${verb} identified`);
  }
  if (categories.DISCARDED_OUTPUT.count > 0) {
    const verb = categories.DISCARDED_OUTPUT.count === 1 ? 'was' : 'were';
    const pLabel = categories.DISCARDED_OUTPUT.count === 1 ? '1 discarded output turn' : `${categories.DISCARDED_OUTPUT.count} discarded output turns`;
    catSummaries.push(`${pLabel} ${verb} recorded`);
  }
  if (categories.OVER_PROMPTING.count > 0) {
    const verb = categories.OVER_PROMPTING.count === 1 ? 'was' : 'were';
    const pLabel = categories.OVER_PROMPTING.count === 1 ? '1 over-prompting instance' : `${categories.OVER_PROMPTING.count} over-prompting instances`;
    catSummaries.push(`${pLabel} ${verb} detected`);
  }

  let patternText = '';
  if (catSummaries.length === 1) {
    patternText = ` Specifically, ${catSummaries[0]}.`;
  } else if (catSummaries.length > 1) {
    patternText = ` Specifically, ${catSummaries.slice(0, -1).join(', ')}, and ${catSummaries[catSummaries.length - 1]}.`;
  }

  const claimCountText = claims.length === 1 ? '1 validated waste claim' : `${claims.length} validated waste claims`;

  return `This week your team logged $${totalWaste.toFixed(4)} in analyzed AI spend across ${sessionText}, yielding ${claimCountText}.${patternText}${routingText}`;
}

/**
 * Generates schema-grounded AI weekly digest for an organization.
 */
export async function generateWeeklyDigestForOrg(orgId) {
  const evidencePacket = await buildEvidencePacket(orgId, 5);
  const routingSummary = await fetchModelRoutingSummary(orgId, null, 7);

  if (!evidencePacket.sessions || evidencePacket.sessions.length === 0) {
    console.log(`[Weekly Digest] No wasted sessions found for org ${orgId}. Skipping digest generation.`);
    return null;
  }

  const totalWasteAnalyzed = evidencePacket.sessions.reduce(
    (sum, s) => sum + s.waste_signals.total_waste_detected_usd, 0
  );

  // Coupled Platform Key & Provider Derivation (§4.1 / §6.3)
  let apiKey = null;
  let provider = null;

  if (process.env.SAASCHECK_ANALYSIS_API_KEY && process.env.SAASCHECK_ANALYSIS_API_KEY !== 'sk-ds-mock-platform-key') {
    apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;
    provider = (process.env.ANALYSIS_PROVIDER || 'deepseek').toLowerCase();
  } else if (process.env.DEEPSEEK_API_KEY) {
    apiKey = process.env.DEEPSEEK_API_KEY;
    provider = 'deepseek';
  } else if (process.env.OPENAI_API_KEY) {
    apiKey = process.env.OPENAI_API_KEY;
    provider = 'openai';
    console.warn('[Weekly Digest AI] Warning: SAASCHECK_ANALYSIS_API_KEY (DeepSeek) not found. Falling back off-spec to OPENAI_API_KEY.');
  }

  let finalClaimsToSave = [];

  if (apiKey) {
    const maxAttempts = 3;
    let attemptErrors = [];

    const systemPrompt = `You are an AI Cost Digest generator. Output STRICT JSON with format: {"claims": [{"claim": "prose statement", "evidence_row_ids": ["session_id"], "category_enum": "DEBUG_LOOP|CACHE_MISS|DISCARDED_OUTPUT|OVER_PROMPTING", "confidence": 0.95}]}.
Available categories: DEBUG_LOOP, CACHE_MISS, DISCARDED_OUTPUT, OVER_PROMPTING. Do NOT use IRRELEVANT_FILE_INCLUSION.
Every claim MUST cite valid session_id strings and be strictly grounded in the prompt snippets provided.`;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt > 1) {
        console.log(`[Weekly Digest AI] Grounding retry attempt ${attempt}/${maxAttempts}...`);
      }

      try {
        const userPrompt = `Evidence Packet:\n${JSON.stringify(evidencePacket, null, 2)}\n\nGenerate grounded claims adhering strictly to output schema.`;
        const resText = await fetchWithRetry(apiKey, provider, systemPrompt, userPrompt);
        
        let parsed = null;
        try {
          parsed = JSON.parse(resText);
        } catch (e) {
          const match = resText.match(/\{[\s\S]*\}/);
          if (match) parsed = JSON.parse(match[0]);
        }

        if (parsed && (Array.isArray(parsed) || Array.isArray(parsed.claims))) {
          const claims = Array.isArray(parsed) ? parsed : parsed.claims;
          let allGrounded = true;
          let failReason = '';

          for (const c of claims) {
            const vRes = validateClaim(c, evidencePacket);
            if (!vRes.isValid) {
              allGrounded = false;
              failReason = vRes.reason;
              break;
            }
          }

          if (allGrounded) {
            finalClaimsToSave = claims;
            break;
          } else {
            attemptErrors.push(`Attempt ${attempt} grounding validation failed: ${failReason}`);
          }
        }
      } catch (err) {
        attemptErrors.push(`Attempt ${attempt} LLM call error: ${err.message}`);
      }
    }
  }

  // Fallback: If no API key or all attempts failed, generate mechanical grounded claims from evidence packet
  if (!finalClaimsToSave || finalClaimsToSave.length === 0) {
    console.warn('[Weekly Digest AI] Using mechanical fallback claims generation.');
    finalClaimsToSave = evidencePacket.sessions.map(s => {
      let topCategory = 'DEBUG_LOOP';
      let maxCatWaste = s.waste_signals.loop_waste_usd;

      if (s.waste_signals.missed_cache_savings_usd > maxCatWaste) {
        topCategory = 'CACHE_MISS';
        maxCatWaste = s.waste_signals.missed_cache_savings_usd;
      }
      if (s.waste_signals.discarded_output_usd > maxCatWaste) {
        topCategory = 'DISCARDED_OUTPUT';
        maxCatWaste = s.waste_signals.discarded_output_usd;
      }
      if (s.waste_signals.potential_optimization_usd > maxCatWaste) {
        topCategory = 'OVER_PROMPTING';
        maxCatWaste = s.waste_signals.potential_optimization_usd;
      }

      const snippet = s.prompt_snippets?.[0]?.sanitized_snippet || 'development interaction';
      return {
        claim: `Session ${s.evidence_row_id.slice(0, 8)} in project '${s.project_name}' accumulated $${s.waste_signals.total_waste_detected_usd.toFixed(4)} in detected waste originating from ${topCategory.toLowerCase().replace('_', ' ')} around snippet: "${snippet}".`,
        evidence_row_ids: [s.evidence_row_id],
        category_enum: topCategory,
        grounding_ratio: 1.0,
        confidence: 0.95
      };
    });
  }

  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.setDate(diff)).toISOString().split('T')[0];

  // Compose narrative summary deterministically from validated claims and routing summary
  const claimsList = Array.isArray(finalClaimsToSave) ? finalClaimsToSave : (finalClaimsToSave?.claims || []);
  const narrativeSummary = composeNarrativeSummary(claimsList, totalWasteAnalyzed, evidencePacket.sessions.length, routingSummary);

  const payloadToStore = Array.isArray(finalClaimsToSave)
    ? { narrative_summary: narrativeSummary, claims: finalClaimsToSave, model_routing_summary: routingSummary }
    : { narrative_summary: narrativeSummary, model_routing_summary: routingSummary, ...finalClaimsToSave };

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
    [orgId, monday, JSON.stringify(payloadToStore), totalWasteAnalyzed]
  );

  return getLatestWeeklyInsights(orgId);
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
  if (!dbRes.rows[0]) return null;

  const row = dbRes.rows[0];
  let claimsData = row.grounded_claims_json;
  let claimsList = [];
  let narrative = '';
  let routingSummary = null;

  if (Array.isArray(claimsData)) {
    // Legacy array format
    claimsList = claimsData;
    routingSummary = await fetchModelRoutingSummary(orgId, null, 7);
    narrative = composeNarrativeSummary(claimsList, parseFloat(row.total_waste_analyzed_usd || 0), 0, routingSummary);
  } else if (claimsData && typeof claimsData === 'object') {
    claimsList = claimsData.claims || claimsData.grounded_claims || [];
    routingSummary = claimsData.model_routing_summary || await fetchModelRoutingSummary(orgId, null, 7);
    narrative = claimsData.narrative_summary || composeNarrativeSummary(claimsList, parseFloat(row.total_waste_analyzed_usd || 0), 0, routingSummary);
  }

  return {
    id: row.id,
    org_id: row.org_id,
    week_start_date: row.week_start_date,
    narrative_summary: narrative,
    grounded_claims_json: claimsList,
    total_waste_analyzed_usd: parseFloat(row.total_waste_analyzed_usd || 0),
    model_routing_summary: routingSummary,
    created_at: row.created_at
  };
}

/**
 * Classifies task type from session prompt text and recommends a specific named skill file.
 * Priority order (highest to lowest): Debugging > Database Schema > API Integration > Data Analysis > PDF/Document > Frontend UI > Generic.
 * First match wins.
 */
/**
 * Generates schema-grounded AI weekly digest for an organization.
 */
export async function generateWeeklyDigestForOrg(orgId) {
  const evidencePacket = await buildEvidencePacket(orgId, 5);
  const routingSummary = await fetchModelRoutingSummary(orgId, null, 7);

  if (!evidencePacket.sessions || evidencePacket.sessions.length === 0) {
    console.log(`[Weekly Digest] No wasted sessions found for org ${orgId}. Skipping digest generation.`);
    return null;
  }

  const totalWasteAnalyzed = evidencePacket.sessions.reduce(
    (sum, s) => sum + s.waste_signals.total_waste_detected_usd, 0
  );

  // Coupled Platform Key & Provider Derivation (§4.1 / §6.3)
  let apiKey = null;
  let provider = null;

  if (process.env.SAASCHECK_ANALYSIS_API_KEY && process.env.SAASCHECK_ANALYSIS_API_KEY !== 'sk-ds-mock-platform-key') {
    apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;
    provider = (process.env.ANALYSIS_PROVIDER || 'deepseek').toLowerCase();
  } else if (process.env.DEEPSEEK_API_KEY) {
    apiKey = process.env.DEEPSEEK_API_KEY;
    provider = 'deepseek';
  } else if (process.env.OPENAI_API_KEY) {
    apiKey = process.env.OPENAI_API_KEY;
    provider = 'openai';
    console.warn('[Weekly Digest AI] Warning: SAASCHECK_ANALYSIS_API_KEY (DeepSeek) not found. Falling back off-spec to OPENAI_API_KEY.');
  }

  let finalClaimsToSave = [];

  if (apiKey) {
    const maxAttempts = 3;
    let attemptErrors = [];

    const systemPrompt = `You are an AI Cost Digest generator. Output STRICT JSON with format: {"claims": [{"claim": "prose statement", "evidence_row_ids": ["session_id"], "category_enum": "DEBUG_LOOP|CACHE_MISS|DISCARDED_OUTPUT|OVER_PROMPTING", "confidence": 0.95}]}.
Available categories: DEBUG_LOOP, CACHE_MISS, DISCARDED_OUTPUT, OVER_PROMPTING. Do NOT use IRRELEVANT_FILE_INCLUSION.
Every claim MUST cite valid session_id strings and be strictly grounded in the prompt snippets provided.`;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt > 1) {
        console.log(`[Weekly Digest AI] Grounding retry attempt ${attempt}/${maxAttempts}...`);
      }

      try {
        const userPrompt = `Evidence Packet:\n${JSON.stringify(evidencePacket, null, 2)}\n\nGenerate grounded claims adhering strictly to output schema.`;
        const resText = await fetchWithRetry(apiKey, provider, systemPrompt, userPrompt);
        
        let parsed = null;
        try {
          parsed = JSON.parse(resText);
        } catch (e) {
          const match = resText.match(/\{[\s\S]*\}/);
          if (match) parsed = JSON.parse(match[0]);
        }

        if (parsed && (Array.isArray(parsed) || Array.isArray(parsed.claims))) {
          const claims = Array.isArray(parsed) ? parsed : parsed.claims;
          let allGrounded = true;
          let failReason = '';

          for (const c of claims) {
            const vRes = validateClaim(c, evidencePacket);
            if (!vRes.isValid) {
              allGrounded = false;
              failReason = vRes.reason;
              break;
            }
          }

          if (allGrounded) {
            finalClaimsToSave = claims;
            break;
          } else {
            attemptErrors.push(`Attempt ${attempt} grounding validation failed: ${failReason}`);
          }
        }
      } catch (err) {
        attemptErrors.push(`Attempt ${attempt} LLM call error: ${err.message}`);
      }
    }
  }

  // Fallback: If no API key or all attempts failed, generate mechanical grounded claims from evidence packet
  if (!finalClaimsToSave || finalClaimsToSave.length === 0) {
    console.warn('[Weekly Digest AI] Using mechanical fallback claims generation.');
    finalClaimsToSave = evidencePacket.sessions.map(s => {
      let topCategory = 'DEBUG_LOOP';
      let maxCatWaste = s.waste_signals.loop_waste_usd;

      if (s.waste_signals.missed_cache_savings_usd > maxCatWaste) {
        topCategory = 'CACHE_MISS';
        maxCatWaste = s.waste_signals.missed_cache_savings_usd;
      }
      if (s.waste_signals.discarded_output_usd > maxCatWaste) {
        topCategory = 'DISCARDED_OUTPUT';
        maxCatWaste = s.waste_signals.discarded_output_usd;
      }
      if (s.waste_signals.potential_optimization_usd > maxCatWaste) {
        topCategory = 'OVER_PROMPTING';
        maxCatWaste = s.waste_signals.potential_optimization_usd;
      }

      const snippet = s.prompt_snippets?.[0]?.sanitized_snippet || 'development interaction';
      return {
        claim: `Session ${s.evidence_row_id.slice(0, 8)} in project '${s.project_name}' accumulated $${s.waste_signals.total_waste_detected_usd.toFixed(4)} in detected waste originating from ${topCategory.toLowerCase().replace('_', ' ')} around snippet: "${snippet}".`,
        evidence_row_ids: [s.evidence_row_id],
        category_enum: topCategory,
        grounding_ratio: 1.0,
        confidence: 0.95
      };
    });
  }

  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.setDate(diff)).toISOString().split('T')[0];

  // Compose narrative summary deterministically from validated claims and routing summary
  const claimsList = Array.isArray(finalClaimsToSave) ? finalClaimsToSave : (finalClaimsToSave?.claims || []);
  const narrativeSummary = composeNarrativeSummary(claimsList, totalWasteAnalyzed, evidencePacket.sessions.length, routingSummary);

  const payloadToStore = Array.isArray(finalClaimsToSave)
    ? { narrative_summary: narrativeSummary, claims: finalClaimsToSave, model_routing_summary: routingSummary }
    : { narrative_summary: narrativeSummary, model_routing_summary: routingSummary, ...finalClaimsToSave };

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
    [orgId, monday, JSON.stringify(payloadToStore), totalWasteAnalyzed]
  );

  return getLatestWeeklyInsights(orgId);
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
  if (!dbRes.rows[0]) return null;

  const row = dbRes.rows[0];
  let claimsData = row.grounded_claims_json;
  let claimsList = [];
  let narrative = '';
  let routingSummary = null;

  if (Array.isArray(claimsData)) {
    // Legacy array format
    claimsList = claimsData;
    routingSummary = await fetchModelRoutingSummary(orgId, null, 7);
    narrative = composeNarrativeSummary(claimsList, parseFloat(row.total_waste_analyzed_usd || 0), 0, routingSummary);
  } else if (claimsData && typeof claimsData === 'object') {
    claimsList = claimsData.claims || claimsData.grounded_claims || [];
    routingSummary = claimsData.model_routing_summary || await fetchModelRoutingSummary(orgId, null, 7);
    narrative = claimsData.narrative_summary || composeNarrativeSummary(claimsList, parseFloat(row.total_waste_analyzed_usd || 0), 0, routingSummary);
  }

  return {
    id: row.id,
    org_id: row.org_id,
    week_start_date: row.week_start_date,
    narrative_summary: narrative,
    grounded_claims_json: claimsList,
    total_waste_analyzed_usd: parseFloat(row.total_waste_analyzed_usd || 0),
    model_routing_summary: routingSummary,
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

    // Feature 2: Skill-File Coaching Tag (Attach suggestion note for unassisted high-turn or discarded-output sessions)
    const turnCount = logsRes.rows.length;
    const isHighTurn = turnCount >= 4;
    const isDiscardedOutput = parseFloat(row.discarded_output_usd || 0) > 0;
    const hasAttachedSkill = promptsSequence.some(p => /skill|rules|AGENTS\.md|SKILL\.md|\.agents/i.test(p));

    let coachingNote = null;
    if ((isHighTurn || isDiscardedOutput) && !hasAttachedSkill) {
      const fullText = promptsSequence.join(' ');
      coachingNote = classifyTaskAndRecommendSkill(fullText, turnCount);
    }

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
