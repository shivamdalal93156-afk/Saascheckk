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
 * Builds the compact evidence packet for the top-N wasted sessions of an org over the last 7 days.
 */
export async function buildEvidencePacket(orgId, topN = 5) {
  const ledgerRes = await query(
    `SELECT 
       session_id, project_name, loop_waste_usd, missed_cache_savings_usd,
       discarded_output_usd, structural_overhead_usd, potential_optimization_usd,
       unused_file_bloat_usd, session_termination_flagged,
       (COALESCE(loop_waste_usd,0) + COALESCE(missed_cache_savings_usd,0) + COALESCE(discarded_output_usd,0) + COALESCE(unused_file_bloat_usd,0)) as waste_detected_usd,
       last_computed_at
     FROM public.waste_ledger
     WHERE org_id = $1 AND last_computed_at >= NOW() - INTERVAL '7 days' 
       AND (COALESCE(loop_waste_usd,0) + COALESCE(missed_cache_savings_usd,0) + COALESCE(discarded_output_usd,0) + COALESCE(unused_file_bloat_usd,0)) > 0
     ORDER BY (COALESCE(loop_waste_usd,0) + COALESCE(missed_cache_savings_usd,0) + COALESCE(discarded_output_usd,0) + COALESCE(unused_file_bloat_usd,0)) DESC, last_computed_at DESC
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
export function composeNarrativeSummary(groundedClaims, totalWasteAnalyzed = 0, sessionCount = 0) {
  const claims = Array.isArray(groundedClaims) ? groundedClaims : (groundedClaims?.claims || []);
  const totalWaste = typeof totalWasteAnalyzed === 'number' ? totalWasteAnalyzed : parseFloat(totalWasteAnalyzed || 0);

  if (!claims || claims.length === 0) {
    const sLabel = sessionCount === 1 ? '1 active development session' : `${sessionCount || 'all'} active development sessions`;
    return `This week your organization logged $${totalWaste.toFixed(4)} across ${sLabel} with zero flagged AI waste patterns. All prompt interactions met efficiency standards.`;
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
    patternText = ` ${catSummaries[0]}.`;
  } else if (catSummaries.length > 1) {
    patternText = ` Specifically, ${catSummaries.slice(0, -1).join(', ')}, and ${catSummaries[catSummaries.length - 1]}.`;
  }

  const claimCountText = claims.length === 1 ? '1 validated waste claim' : `${claims.length} validated waste claims`;

  return `This week your team logged $${totalWaste.toFixed(4)} in analyzed AI spend across ${sessionText}, yielding ${claimCountText}.${patternText}`;
}

/**
 * Generates schema-grounded AI weekly digest for an organization.
 */
export async function generateWeeklyDigestForOrg(orgId) {
  const evidencePacket = await buildEvidencePacket(orgId, 5);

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
  let bestRefinedPrompt = '';

  if (apiKey) {
    const maxAttempts = 3;
    let attemptErrors = [];

    const systemPrompt = `You are an AI Cost Digest generator. Output STRICT JSON with format: {"claims": [{"claim": "prose statement", "evidence_row_ids": ["session_id"], "category_enum": "DEBUG_LOOP|CACHE_MISS|DISCARDED_OUTPUT|OVER_PROMPTING", "confidence": 0.95}]}.
Available categories: DEBUG_LOOP, CACHE_MISS, DISCARDED_OUTPUT, OVER_PROMPTING. Do NOT use IRRELEVANT_FILE_INCLUSION.
Every claim MUST cite valid session_id strings and be strictly grounded in the prompt snippets provided.`;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt > 1) {
        // Sleep 3 seconds between retries to prevent rate limits
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
      console.log(`[Weekly Digest] Generation attempt ${attempt}/${maxAttempts} for org ${orgId}...`);
      let userMessageText = JSON.stringify(evidencePacket);
      if (attemptErrors.length > 0) {
        userMessageText += `\n\n=== REFINEMENT FEEDBACK FROM PREVIOUS ATTEMPT ===\nYour previous response failed validation with the following errors:\n${attemptErrors.map(e => `- ${e}`).join('\n')}\nPlease correct these errors, refine the claims to be strictly grounded, and output the updated JSON.`;
      }

      bestRefinedPrompt = `SYSTEM:\n${systemPrompt}\n\nUSER:\n${userMessageText}`;

      let content = '';
      try {
        if (provider === 'gemini') {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
          const response = await fetchWithRetry(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: userMessageText }] }],
              systemInstruction: { parts: [{ text: systemPrompt }] },
              generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
            })
          });
          if (response.ok) {
            const json = await response.json();
            content = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
          } else {
            console.warn(`[Weekly Digest AI] Gemini API returned status ${response.status}: ${await response.text()}`);
          }
        } else if (provider === 'openai') {
          const response = await fetchWithRetry('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              model: 'gpt-4o-mini',
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userMessageText }
              ],
              response_format: { type: 'json_object' }
            })
          });
          if (response.ok) {
            const json = await response.json();
            content = json.choices?.[0]?.message?.content || '{}';
          } else {
            console.warn(`[Weekly Digest AI] OpenAI API returned status ${response.status}: ${await response.text()}`);
          }
        } else {
          // DeepSeek API
          const response = await fetchWithRetry('https://api.deepseek.com/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              model: 'deepseek-chat',
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userMessageText }
              ],
              response_format: { type: 'json_object' }
            })
          });

          if (response.ok) {
            const json = await response.json();
            content = json.choices?.[0]?.message?.content || '{}';
          } else {
            console.warn(`[Weekly Digest AI] DeepSeek API returned status ${response.status}: ${await response.text()}`);
          }
        }

        let rawClaims = [];
        if (content && content.trim()) {
          content = content.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
          const parsed = JSON.parse(content);
          rawClaims = parsed.claims || [];
        }

        const currentGroundedClaims = [];
        const currentErrors = [];

        for (const claimObj of rawClaims) {
          const val = validateClaim(claimObj, evidencePacket);
          if (val.isValid) {
            currentGroundedClaims.push({
              ...claimObj,
              grounding_ratio: val.ratio,
              validated_at: new Date().toISOString()
            });
          } else {
            currentErrors.push(`Claim "${claimObj.claim}" failed validation. Reason: ${val.reason}`);
          }
        }

        if (currentErrors.length === 0 && currentGroundedClaims.length > 0) {
          console.log(`[Weekly Digest] Success: All ${currentGroundedClaims.length} generated claims passed validation on attempt ${attempt}.`);
          finalClaimsToSave = currentGroundedClaims;
          break;
        } else {
          if (currentGroundedClaims.length === 0 && currentErrors.length === 0) {
            currentErrors.push('No claims were generated by the LLM.');
          }
          console.warn(`[Weekly Digest Refinement] Attempt ${attempt} failed with ${currentErrors.length} errors. Retrying...`);
          attemptErrors = currentErrors;

          // For the final attempt, accept partial claims if some are valid
          if (attempt === maxAttempts) {
            if (currentGroundedClaims.length > 0) {
              console.log(`[Weekly Digest] Attempt 3 partial success: Saving ${currentGroundedClaims.length} valid claims, dropping ${currentErrors.length} invalid claims.`);
              finalClaimsToSave = currentGroundedClaims;
            } else {
              console.error(`[Weekly Digest Fallback Triggered] Attempt 3 failed with 0 valid claims. Falling back to copyable prompt.`);
              finalClaimsToSave = {
                fallback_prompt: bestRefinedPrompt,
                attempts_run: maxAttempts,
                failed_due_to_hallucination: true
              };
            }
          }
        }
      } catch (err) {
        console.warn(`[Weekly Digest Attempt Error] Attempt ${attempt} failed:`, err.message);
        attemptErrors = [`LLM invocation or parsing error: ${err.message}`];
        if (attempt === maxAttempts) {
          finalClaimsToSave = {
            fallback_prompt: bestRefinedPrompt,
            attempts_run: maxAttempts,
            failed_due_to_hallucination: true,
            error_message: err.message
          };
        }
      }
    }
  }

  // Determine week_start_date (Monday of current week)
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.setDate(diff)).toISOString().split('T')[0];

  // Compose narrative summary deterministically from validated claims
  const claimsList = Array.isArray(finalClaimsToSave) ? finalClaimsToSave : (finalClaimsToSave?.claims || []);
  const narrativeSummary = composeNarrativeSummary(claimsList, totalWasteAnalyzed, evidencePacket.sessions.length);

  const payloadToStore = Array.isArray(finalClaimsToSave)
    ? { narrative_summary: narrativeSummary, claims: finalClaimsToSave }
    : { narrative_summary: narrativeSummary, ...finalClaimsToSave };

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

  if (Array.isArray(claimsData)) {
    // Legacy array format
    claimsList = claimsData;
    narrative = composeNarrativeSummary(claimsList, parseFloat(row.total_waste_analyzed_usd || 0));
  } else if (claimsData && typeof claimsData === 'object') {
    claimsList = claimsData.claims || claimsData.grounded_claims || [];
    narrative = claimsData.narrative_summary || composeNarrativeSummary(claimsList, parseFloat(row.total_waste_analyzed_usd || 0));
  }

  return {
    id: row.id,
    org_id: row.org_id,
    week_start_date: row.week_start_date,
    narrative_summary: narrative,
    grounded_claims_json: claimsList,
    total_waste_analyzed_usd: parseFloat(row.total_waste_analyzed_usd || 0),
    created_at: row.created_at
  };
}

/**
 * Classifies task type from session prompt text and recommends a specific named skill file.
 * Priority order (highest to lowest): Debugging > Database Schema > API Integration > Data Analysis > PDF/Document > Frontend UI > Generic.
 * First match wins.
 */
export function classifyTaskAndRecommendSkill(fullText, turnCount) {
  const text = (fullText || '').toLowerCase();
  const tLabel = `${turnCount} turn${turnCount === 1 ? '' : 's'}`;

  // 1. Debugging & Troubleshooting (Highest Priority — active bug context dominates)
  if (/\b(error|exception|traceback|stacktrace|bug|fix|failed|typeerror|referenceerror|crash|uncaught)\b/i.test(text)) {
    return `This session took ${tLabel} to resolve. This looks like a debugging workflow — attaching a debug-investigation skill (log extraction patterns, step-by-step diagnostic workflow) typically resolves issues in fewer turns. Consider adding one if this pattern repeats.`;
  }

  // 2. Database Schema & Queries
  if (/\b(sql|postgres|postgresql|mongodb|schema|migration|foreign key|orm|prisma|knex|db index|create index|add index|sql index|db table|database table|create table|alter table)\b/i.test(text)) {
    return `This session took ${tLabel} to resolve. This looks like database schema work — using a db-schema-migrations skill with your table conventions and constraints typically leads to immediate resolution. Consider adding one if this pattern repeats.`;
  }

  // 3. API Integration / Backend Endpoints
  if (/\b(api|endpoint|express|route|controller|axios|fetch|rest|webhook|payload|http status)\b/i.test(text)) {
    return `This session took ${tLabel} to resolve. This looks like API integration work — attaching an api-contract-spec skill defining your routes and payload contracts typically prevents multi-turn retries. Consider adding one if this pattern repeats.`;
  }

  // 4. Data Analysis / Data Processing
  if (/\b(pandas|dataframe|chart|recharts|data processing|dataset|csv|json parse|transform data|aggregate)\b/i.test(text)) {
    return `This session took ${tLabel} to resolve. This looks like data analysis work — attaching a data-analysis-rules skill with expected schemas and transformations typically speeds up resolution. Consider adding one if this pattern repeats.`;
  }

  // 5. PDF / Document / Report Generation
  if (/\b(pdf|doc|docx|pptx|excel|report|export pdf|jspdf|html2canvas|generate pdf)\b/i.test(text)) {
    return `This session took ${tLabel} to resolve. This looks like recurring document generation — using a pdf-document-formatting skill for your report structure and styling rules typically reduces back-and-forth iterations. Consider adding one if this pattern repeats.`;
  }

  // 6. Frontend / UI Design (Lowest priority — UI keywords commonly appear as incidental context)
  if (/\b(component|css|jsx|tsx|react|ui|tailwind|flexbox|button|layout|styling|design|dark mode|glassmorphism)\b/i.test(text)) {
    return `This session took ${tLabel} to resolve. This looks like frontend design work — using a frontend-design skill (design tokens, styling conventions, component patterns) typically produces more consistent output on the first pass. Consider adding one if this pattern repeats.`;
  }

  // 7. Generic / Unclassified Fallback
  return `This session took ${tLabel} to resolve — sessions with an attached skill or rules file typically resolve faster. Consider adding a dedicated skill file for this workflow if this pattern repeats.`;
}

/**
 * Generates the Daily Before/After Prompt-Comparison Digest Report for Founders and Developers.
 *
 * @param {string} orgId - Organization UUID.
 * @param {string|null} [userId=null] - If provided, scopes incidents to this developer only.
 */
export async function generateDailyComparisonReport(orgId, userId = null) {
  let devKeyClause = '';
  const params = [orgId];

  if (userId) {
    const keyRes = await query(`SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2`, [userId, orgId]);
    const devKeyIds = keyRes.rows.map(r => r.id);
    if (devKeyIds.length === 0) {
      return { report_type: 'daily_comparison', date: new Date().toISOString().split('T')[0], incidents: [], total_daily_waste_usd: 0 };
    }
    params.push(devKeyIds);
    devKeyClause = ` AND wl.developer_key_id = ANY($2::uuid[])`;
  }

  const incidentsRes = await query(
    `SELECT 
       wl.session_id, wl.project_name, wl.loop_waste_usd, wl.discarded_output_usd, 
       wl.missed_cache_savings_usd, wl.unused_file_bloat_usd, wl.last_computed_at,
       (COALESCE(wl.loop_waste_usd,0) + COALESCE(wl.discarded_output_usd,0) + COALESCE(wl.missed_cache_savings_usd,0)) as total_incident_waste_usd,
       lr.resolved_prompt as breakout_prompt, lr.failed_reason,
       dk.key_label as developer_name
     FROM public.waste_ledger wl
     LEFT JOIN public.loop_resolutions lr ON wl.session_id = lr.session_id
     LEFT JOIN public.developer_keys dk ON wl.developer_key_id = dk.id
     WHERE wl.org_id = $1 ${devKeyClause}
       AND (COALESCE(wl.loop_waste_usd,0) + COALESCE(wl.discarded_output_usd,0) + COALESCE(wl.missed_cache_savings_usd,0)) > 0
     ORDER BY wl.last_computed_at DESC
     LIMIT 10`,
    params
  );

  const incidents = [];
  let totalDailyWaste = 0;

  for (const row of incidentsRes.rows) {
    const wasteCost = parseFloat(row.total_incident_waste_usd || 0);
    totalDailyWaste += wasteCost;

    // Fetch sequence of prompts for this session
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
    incidents
  };
}
