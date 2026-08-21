import { query } from '../config/db.js';

/**
 * Cron Job Task: Scans active sessions (created or updated in the last 7 days)
 * and calls recomputeWasteLedgerForOrgSession() for each unique (org_id, session_id) pair.
 */
export async function processWasteLedgerBatch() {
  try {
    const activeSessionsRes = await query(
      `SELECT DISTINCT org_id, session_id 
       FROM public.prompt_logs 
       WHERE created_at >= NOW() - INTERVAL '7 days'`
    );

    let recomputedCount = 0;
    for (const row of activeSessionsRes.rows) {
      await recomputeWasteLedgerForOrgSession(row.org_id, row.session_id);
      recomputedCount++;
    }

    return { processedSessions: recomputedCount };
  } catch (err) {
    console.error('[Waste Ledger Batch Error]:', err.message);
    throw err;
  }
}

/**
 * Recomputes the entire waste ledger for a specific session of an organization.
 * OVERWRITE STRATEGY: Fully re-evaluates all records for this session and overwrites 
 * the corresponding row in waste_ledger to prevent double-counting.
 *
 * @param {string} orgId - Organization UUID.
 * @param {string} sessionId - Session identifier.
 */
export async function recomputeWasteLedgerForOrgSession(orgId, sessionId) {
  try {
    // 0. Resolve developer key, project name, and initial session creation timestamp from prompt logs
    const metaRes = await query(
      `SELECT developer_key_id, project_name, MIN(created_at) as session_created_at 
       FROM public.prompt_logs 
       WHERE org_id = $1 AND session_id = $2 
       GROUP BY developer_key_id, project_name
       LIMIT 1`,
      [orgId, sessionId]
    );

    if (metaRes.rows.length === 0) {
      console.warn(`[Waste Ledger] Warn: No prompt logs found for org ${orgId}, session ${sessionId}. Skipping.`);
      return null;
    }

    const { developer_key_id: developerKeyId, project_name: projectName, session_created_at: sessionCreatedAt } = metaRes.rows[0];

    // 1. SIGNAL 1: Loop Waste (Deterministic: sum real logged tokens/cost of every repeated turn in the loop)
    const loopRes = await query(
      `SELECT loop_details, status
       FROM public.loop_resolutions 
       WHERE org_id = $1 AND session_id = $2`,
      [orgId, sessionId]
    );

    let loopWasteTokens = 0;
    let loopWasteUsd = 0.0;
    const loopPromptIds = new Set();

    if (loopRes.rows.length > 0 && Array.isArray(loopRes.rows[0].loop_details?.prompt_ids)) {
      const pIds = loopRes.rows[0].loop_details.prompt_ids;
      pIds.forEach(id => loopPromptIds.add(id)); // full loop still excluded from other signals

      if (pIds.length > 1) {
        const repeatedIds = pIds.slice(1); // first attempt is not waste, everything after is
        const repeatedLogsRes = await query(
          `SELECT COALESCE(SUM(input_tokens + output_tokens), 0)::bigint as tokens,
                  COALESCE(SUM(cost_usd), 0.0)::numeric as cost
           FROM public.prompt_logs
           WHERE id = ANY($1::uuid[])`,
          [repeatedIds]
        );
        loopWasteTokens = parseInt(repeatedLogsRes.rows[0].tokens, 10);
        loopWasteUsd = parseFloat(repeatedLogsRes.rows[0].cost);
      }
    }

    // 2. SIGNAL 2 & BUCKET 3: Missed Cache Savings (Bucket 1) & Structural Overhead (Bucket 3)
    // Fetch all logs in the session ordered by time
    const logsRes = await query(
      `SELECT id, provider, model, prompt_text, completion_text, input_tokens, output_tokens, cost_usd, created_at,
              attached_files_meta,
              COALESCE(llmlingua_savings_tokens, 0)::bigint as llmlingua_savings_tokens,
              COALESCE(cache_read_tokens, 0)::bigint as cache_read_tokens, 
              COALESCE(cache_creation_tokens, 0)::bigint as cache_creation_tokens
       FROM public.prompt_logs 
       WHERE org_id = $1 AND session_id = $2 
       ORDER BY created_at ASC`,
      [orgId, sessionId]
    );

    const logs = logsRes.rows;
    // Maps to track calculated waste/overhead metrics per log row to prevent double-counting and verify invariants
    const turnMissedCacheUsd = new Map();
    const turnMissedCacheTokens = new Map();

    const turnStructuralUsd = new Map();
    const turnStructuralTokens = new Map();

    const turnDiscardedUsd = new Map();
    const turnDiscardedTokens = new Map();

    const turnBloatUsd = new Map();
    const turnBloatTokens = new Map();

    const claimedInputTokensMap = new Map();
    let isPrefixActive = false;

    for (let i = 1; i < logs.length; i++) {
      const currLog = logs[i];

      // EXCLUSION RULE: Skip if prompt is already claimed by Signal 1 (Loop Waste)
      if (loopPromptIds.has(currLog.id)) {
        continue;
      }

      const prevPrompt = logs[i - 1].prompt_text || '';
      const currPrompt = currLog.prompt_text || '';
      const provider = (currLog.provider || '').toLowerCase();
      const model = currLog.model;

      const prevClean = getUnescapedPromptText(prevPrompt);
      const currClean = getUnescapedPromptText(currPrompt);
      const overlapRatio = calculateLineBasedOverlap(prevClean, currClean);

      const currInputTokens = parseInt(currLog.input_tokens || 0, 10);
      const prefixTokens = Math.round(currInputTokens * overlapRatio);
      claimedInputTokensMap.set(currLog.id, prefixTokens);

      const cacheReadTokens = parseInt(currLog.cache_read_tokens || 0, 10);
      const uncachedPrefixTokens = Math.max(0, prefixTokens - cacheReadTokens);
      const isAnthropic = provider === 'anthropic';
      const threshold = isAnthropic ? 1024 : 2048;
      const rates = getModelRates(model, provider);

      if (prefixTokens > 0) {
        // ROUTING RULE:
        // If prefix >= threshold AND session has >= 3 turns =>
        //   - Uncached prefix portion incurs Missed Cache Savings (Bucket 1): uncachedPrefixTokens * (inputRate - cacheReadRate)
        //   - Base cost of carrying context prefix across turns incurs Structural Overhead (Bucket 3): prefixTokens * cacheReadRate
        // Else =>
        //   - Entire prefix is sub-threshold or short session Structural Overhead (Bucket 3)
        if (prefixTokens >= threshold && logs.length >= 3) {
          if (uncachedPrefixTokens > 0) {
            let wasteUsd = uncachedPrefixTokens * (rates.inputRate - rates.cacheReadRate);
            if (isAnthropic && !isPrefixActive) {
              const writePremium = prefixTokens * (rates.cacheCreateRate - rates.inputRate);
              wasteUsd = Math.max(0.0, wasteUsd - writePremium);
              isPrefixActive = true;
            }
            turnMissedCacheTokens.set(currLog.id, uncachedPrefixTokens);
            turnMissedCacheUsd.set(currLog.id, wasteUsd);
          } else {
            isPrefixActive = true;
          }

          // Structural Overhead: unavoidable base cost of carrying context prefix turn-after-turn
          const structuralTokens = prefixTokens;
          const structuralCost = (cacheReadTokens * rates.cacheReadRate) + (uncachedPrefixTokens * rates.cacheReadRate);
          turnStructuralTokens.set(currLog.id, structuralTokens);
          turnStructuralUsd.set(currLog.id, structuralCost);
        } else {
          // Sub-threshold prefix or short session (<3 turns): prefix cost is structural overhead
          const structuralTokens = prefixTokens;
          const structuralCost = (cacheReadTokens * rates.cacheReadRate) + (uncachedPrefixTokens * rates.inputRate);
          turnStructuralTokens.set(currLog.id, structuralTokens);
          turnStructuralUsd.set(currLog.id, structuralCost);
          isPrefixActive = false;
        }
      } else {
        isPrefixActive = false;
      }
    }

    // 3. SIGNAL 3: Discarded Output Waste
    const { getEmbedding, calculateCosineSimilarity } = await import('./loopDetector.js');
    const DISCARD_INTENT_REGEX = /(forget (that|all that|the code|the script)|scrap (that|the code|the script|all that)|discard (that|the output|the code)|throw away (that|the code)|start over from scratch)/i;

    for (let i = 1; i < logs.length; i++) {
      const priorLog = logs[i - 1];
      const currLog = logs[i];

      // MUTUAL EXCLUSION RULE: Skip if either prompt in the pair is already claimed by Signal 1 (Loop Waste)
      if (loopPromptIds.has(priorLog.id) || loopPromptIds.has(currLog.id)) {
        continue;
      }

      const textA = extractLatestUserMessage(priorLog.prompt_text);
      const textB = extractLatestUserMessage(currLog.prompt_text);

      const isExplicitDiscard = DISCARD_INTENT_REGEX.test(textB);

      // Floor rule: Only evaluate substantive user prompts (>50 chars), or explicit discard phrasing
      if ((textA.length > 30 && textB.length > 30) || isExplicitDiscard) {
        try {
          let isDiscarded = isExplicitDiscard;
          if (!isDiscarded && textA.length > 50 && textB.length > 50) {
            const vecA = await getEmbedding(textA, orgId);
            const vecB = await getEmbedding(textB, orgId);
            const cosine = calculateCosineSimilarity(vecA, vecB);
            if (cosine > 0.90) {
              isDiscarded = true;
            }
          }

          if (isDiscarded) {
            const rates = getModelRates(priorLog.model, priorLog.provider);
            const priorOutput = parseInt(priorLog.output_tokens || 0, 10);
            
            turnDiscardedTokens.set(priorLog.id, priorOutput);
            turnDiscardedUsd.set(priorLog.id, priorOutput * rates.outputRate);
          }
        } catch (err) {
          console.warn(`[Waste Ledger Signal 3 Error] Discarded output check failed:`, err.message);
        }
      }
    }

    // 4. BUCKET 2: Potential Optimization (LLMLingua-2 Compression)
    let potentialOptimizationTokens = 0;
    let potentialOptimizationUsd = 0.0;
    for (const log of logs) {
      if (loopPromptIds.has(log.id)) continue;
      const savingsTokens = parseInt(log.llmlingua_savings_tokens || 0, 10);
      if (savingsTokens > 0) {
        const rates = getModelRates(log.model, log.provider);
        potentialOptimizationTokens += savingsTokens;
        potentialOptimizationUsd += savingsTokens * rates.inputRate;
      }
    }

    // 4. SIGNAL 4: Unused File Bloat
    for (let t = 0; t < logs.length; t++) {
      const currLog = logs[t];

      // MUTUAL EXCLUSION RULE: Skip if prompt is already claimed by Signal 1 (Loop Waste)
      if (loopPromptIds.has(currLog.id)) {
        continue;
      }

      const filesMeta = typeof currLog.attached_files_meta === 'string'
        ? JSON.parse(currLog.attached_files_meta)
        : (currLog.attached_files_meta || null);

      if (!Array.isArray(filesMeta) || filesMeta.length === 0) {
        continue;
      }

      // Include high-confidence files and actual file attachments parsed via XML/comments
      const relevantFiles = filesMeta.filter(
        f => f.confidence === 'high' || f.type === 'file_reference_xml' || f.type === 'file_reference_comment'
      );
      if (relevantFiles.length === 0) {
        continue;
      }

      const rates = getModelRates(currLog.model, currLog.provider);

      for (const file of relevantFiles) {
        const baseName = getBaseName(file.name);
        const fileContentStr = getFileContent(currLog.prompt_text, file.name);
        const identifiers = extractFileIdentifiers(fileContentStr);
        let isUsed = false;

        // Check turn t (assistant response) and subsequent turns t+1 and t+2 (both user prompts and assistant responses)
        for (let k = t; k <= Math.min(t + 2, logs.length - 1); k++) {
          const textToCheck = (logs[k].completion_text || '') + ' ' + (k > t ? (logs[k].prompt_text || '') : '');
          const lowerText = textToCheck.toLowerCase();

          // Check literal path or basename
          if (lowerText.includes(file.name.toLowerCase()) || (baseName && lowerText.includes(baseName.toLowerCase()))) {
            isUsed = true;
            break;
          }

          // Check content declarations/identifiers (helps avoid false positives when filename isn't typed out)
          let matchedId = false;
          for (const id of identifiers) {
            if (lowerText.includes(id)) {
              matchedId = true;
              break;
            }
          }
          if (matchedId) {
            isUsed = true;
            break;
          }
        }

        const contentLength = fileContentStr.length;
        const estimatedTokens = contentLength > 0 ? Math.round(contentLength / 4) : 0;

        if (!isUsed) {
          if (estimatedTokens > 0) {
            // Safeguard: subtract already claimed prefix tokens from capacity to prevent double-counting input tokens
            const prefixTokens = claimedInputTokensMap.get(currLog.id) || 0;
            const remainingInputTokens = Math.max(0, parseInt(currLog.input_tokens || 0, 10) - prefixTokens);
            const capped = Math.min(estimatedTokens, remainingInputTokens);
            if (capped > 0) {
              turnBloatTokens.set(currLog.id, (turnBloatTokens.get(currLog.id) || 0) + capped);
              turnBloatUsd.set(currLog.id, (turnBloatUsd.get(currLog.id) || 0) + (capped * rates.inputRate));
            }
          }
        }
      }
    }

    // 5. Invariant safety cap check (Verify no turn calculated waste USD exceeds actual log cost_usd)
    let missedCacheSavingsTokens = 0;
    let missedCacheSavingsUsd = 0.0;
    let structuralOverheadTokens = 0;
    let structuralOverheadUsd = 0.0;
    let discardedOutputTokens = 0;
    let discardedOutputUsd = 0.0;
    let unusedFileBloatTokens = 0;
    let unusedFileBloatUsd = 0.0;

    for (const log of logs) {
      if (loopPromptIds.has(log.id)) {
        continue;
      }

      const maxCost = parseFloat(log.cost_usd || 0);

      const mCacheUsd = turnMissedCacheUsd.get(log.id) || 0;
      const structUsd = turnStructuralUsd.get(log.id) || 0;
      const discUsd = turnDiscardedUsd.get(log.id) || 0;
      const bloatUsd = turnBloatUsd.get(log.id) || 0;

      const calculatedTotal = mCacheUsd + structUsd + discUsd + bloatUsd;

      let scale = 1.0;
      if (calculatedTotal > maxCost && calculatedTotal > 0) {
        scale = maxCost / calculatedTotal;
        console.warn(`[Waste Ledger Invariant Warning]: Calculated total waste $${calculatedTotal.toFixed(6)} for turn ${log.id} exceeds actual cost $${maxCost.toFixed(6)}. Applying scale factor: ${scale.toFixed(4)}`);
      }

      missedCacheSavingsTokens += turnMissedCacheTokens.get(log.id) || 0;
      missedCacheSavingsUsd += mCacheUsd * scale;

      structuralOverheadTokens += turnStructuralTokens.get(log.id) || 0;
      structuralOverheadUsd += structUsd * scale;

      discardedOutputTokens += turnDiscardedTokens.get(log.id) || 0;
      discardedOutputUsd += discUsd * scale;

      unusedFileBloatTokens += turnBloatTokens.get(log.id) || 0;
      unusedFileBloatUsd += bloatUsd * scale;
    }

    // 6. SIGNAL 5: Session Termination Pattern (Abandonment detection)
    const hasUnresolvedLoop = loopRes.rows.length > 0 && 
      ['pending', 'failed_to_resolve'].includes(loopRes.rows[0].status);

    let isInactiveFor30Min = false;
    if (logs.length > 0) {
      const rawTime = logs[logs.length - 1].created_at;
      const lastLogTime = new Date(rawTime).getTime();
      const now = Date.now();
      isInactiveFor30Min = (now - lastLogTime) >= (30 * 60 * 1000);
    }

    const sessionTerminationFlagged = hasUnresolvedLoop && isInactiveFor30Min;

    // 7. SIGNAL 6: Reasoning / Thinking Mode Overhead (Detection & Warning only)
    let thinkingModeOverheadTokens = 0;
    let thinkingModeOverheadUsd = 0.0;
    let hasThinkingModeWarning = false;

    for (const log of logs) {
      const promptUserMsg = extractLatestUserMessage(log.prompt_text || '');
      const wordCount = promptUserMsg.split(/\s+/).filter(Boolean).length;
      const hasCode = promptUserMsg.includes('```') || /function|const |class |import |def |return /i.test(promptUserMsg);
      const hasErrorTrace = /Error:|Exception|traceback|at line|npm ERR!/i.test(promptUserMsg);

      if (wordCount < 50 && !hasCode && !hasErrorTrace) {
        const outTokens = parseInt(log.output_tokens || 0, 10);
        const rates = getModelRates(log.model, log.provider);
        if (outTokens > 0) {
          thinkingModeOverheadTokens += outTokens;
          thinkingModeOverheadUsd += outTokens * rates.outputRate;
          hasThinkingModeWarning = true;
        }
      }
    }

    // 2. Upsert into waste_ledger (Overwrite existing values)
    const upsertRes = await query(
      `INSERT INTO public.waste_ledger (
        org_id, session_id, developer_key_id, project_name,
        loop_waste_tokens, loop_waste_usd,
        missed_cache_savings_tokens, missed_cache_savings_usd,
        discarded_output_tokens, discarded_output_usd,
        unused_file_bloat_tokens, unused_file_bloat_usd,
        structural_overhead_tokens, structural_overhead_usd,
        potential_optimization_tokens, potential_optimization_usd,
        session_termination_flagged,
        thinking_mode_overhead_tokens, thinking_mode_overhead_usd, has_thinking_mode_warning,
        session_created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
      ON CONFLICT (org_id, session_id) DO UPDATE SET
        developer_key_id = EXCLUDED.developer_key_id,
        project_name = EXCLUDED.project_name,
        loop_waste_tokens = EXCLUDED.loop_waste_tokens,
        loop_waste_usd = EXCLUDED.loop_waste_usd,
        missed_cache_savings_tokens = EXCLUDED.missed_cache_savings_tokens,
        missed_cache_savings_usd = EXCLUDED.missed_cache_savings_usd,
        discarded_output_tokens = EXCLUDED.discarded_output_tokens,
        discarded_output_usd = EXCLUDED.discarded_output_usd,
        unused_file_bloat_tokens = EXCLUDED.unused_file_bloat_tokens,
        unused_file_bloat_usd = EXCLUDED.unused_file_bloat_usd,
        structural_overhead_tokens = EXCLUDED.structural_overhead_tokens,
        structural_overhead_usd = EXCLUDED.structural_overhead_usd,
        potential_optimization_tokens = EXCLUDED.potential_optimization_tokens,
        potential_optimization_usd = EXCLUDED.potential_optimization_usd,
        session_termination_flagged = EXCLUDED.session_termination_flagged,
        thinking_mode_overhead_tokens = EXCLUDED.thinking_mode_overhead_tokens,
        thinking_mode_overhead_usd = EXCLUDED.thinking_mode_overhead_usd,
        has_thinking_mode_warning = EXCLUDED.has_thinking_mode_warning,
        session_created_at = COALESCE(EXCLUDED.session_created_at, waste_ledger.session_created_at),
        last_computed_at = NOW()
      RETURNING *`,
      [
        orgId, sessionId, developerKeyId, projectName,
        loopWasteTokens, loopWasteUsd,
        missedCacheSavingsTokens, missedCacheSavingsUsd,
        discardedOutputTokens, discardedOutputUsd,
        unusedFileBloatTokens, unusedFileBloatUsd,
        structuralOverheadTokens, structuralOverheadUsd,
        potentialOptimizationTokens, potentialOptimizationUsd,
        sessionTerminationFlagged,
        thinkingModeOverheadTokens, Number(thinkingModeOverheadUsd.toFixed(6)), hasThinkingModeWarning,
        sessionCreatedAt
      ]
    );

    return upsertRes.rows[0];
  } catch (err) {
    console.error(`[Waste Ledger Error] Failed to recompute for session ${sessionId}:`, err.message);
    throw err;
  }
}

/**
 * Resolves standard pricing rates per 1,000,000 tokens for calculation.
 */
export function getModelRates(model, provider) {
  const m = (model || '').toLowerCase();
  const prov = (provider || '').toLowerCase();

  let inputRate = 5 / 1000000;   // $5 per MTok default
  let outputRate = 15 / 1000000; // $15 per MTok default
  let cacheReadRate = inputRate * 0.5; // OpenAI default 50% discount
  let cacheCreateRate = inputRate * 1.25; // Anthropic prompt cache creation rate (125%)

  if (m.includes('ultra')) {
    // Official Google Vertex AI Pricing: Gemini 1.0 Ultra ($7.00/1M input, $21.00/1M output)
    inputRate = 7.0 / 1000000;
    outputRate = 21.0 / 1000000;
    cacheReadRate = 1.75 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('pro') || m.includes('gemini-1.5-pro') || m.includes('gemini-2.0-pro') || m.includes('gemini-3.0-pro')) {
    // Official Google AI Studio / Vertex AI Pricing: Gemini Pro Tier 1.5/2.0/3.0 ($1.25/1M input, $5.00/1M output <= 128k prompt)
    inputRate = 1.25 / 1000000;
    outputRate = 5.00 / 1000000;
    cacheReadRate = 0.3125 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('flash-8b') || m.includes('flash-lite')) {
    // Official Google AI Studio / Vertex AI Pricing: Gemini 1.5 Flash-8B / 2.0 Flash-Lite ($0.0375/1M input, $0.15/1M output <= 128k prompt)
    inputRate = 0.0375 / 1000000;
    outputRate = 0.15 / 1000000;
    cacheReadRate = 0.009375 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('gemini') || m.includes('flash')) {
    // Official Google AI Studio / Vertex AI Pricing: Gemini Flash Tier 1.5/2.0/2.5/3.6 ($0.075/1M input, $0.30/1M output <= 128k prompt)
    inputRate = 0.075 / 1000000;
    outputRate = 0.30 / 1000000;
    cacheReadRate = 0.01875 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('glm') || m.includes('z-ai')) {
    // Official Zhipu AI / Z.ai first-party pay-per-token API pricing: $1.40/1M input, $4.40/1M output
    inputRate = 1.40 / 1000000;
    outputRate = 4.40 / 1000000;
    cacheReadRate = 0.70 / 1000000;   // Zhipu 50% prompt cache read discount ($0.70/MTok)
    cacheCreateRate = inputRate;
  } else if (m.includes('haiku')) {
    inputRate = 1 / 1000000;
    outputRate = 5 / 1000000;
    cacheReadRate = 0.10 / 1000000;   // Anthropic Haiku 10% cache read ($0.10/MTok)
    cacheCreateRate = 1.25 / 1000000; // Anthropic Haiku 125% cache creation
  } else if (m.includes('sonnet-5') || m.includes('sonnet5')) {
    // Official Anthropic Sonnet 5 Pricing ($2.00/1M input, $10.00/1M output - Permanent Aug 10, 2026)
    inputRate = 2 / 1000000;
    outputRate = 10 / 1000000;
    cacheReadRate = 0.20 / 1000000;   // Anthropic Sonnet 5 10% prompt cache read ($0.20/MTok)
    cacheCreateRate = 2.50 / 1000000; // Anthropic Sonnet 5 125% prompt cache creation ($2.50/MTok)
  } else if (m.includes('sonnet')) {
    // Standard Anthropic Sonnet 3.5 / 3.7 Pricing ($3.00/1M input, $15.00/1M output)
    inputRate = 3 / 1000000;
    outputRate = 15 / 1000000;
    cacheReadRate = 0.30 / 1000000;   // Anthropic Sonnet 10% cache read ($0.30/MTok)
    cacheCreateRate = 3.75 / 1000000; // Anthropic Sonnet 125% cache creation ($3.75/MTok)
  } else if (m.includes('opus-5') || m.includes('opus5')) {
    // Official Anthropic Opus 5 Pricing ($5.00/1M input, $25.00/1M output)
    inputRate = 5 / 1000000;
    outputRate = 25 / 1000000;
    cacheReadRate = 0.50 / 1000000;   // Anthropic Opus 5 10% prompt cache read ($0.50/MTok)
    cacheCreateRate = 6.25 / 1000000; // Anthropic Opus 5 125% prompt cache creation ($6.25/MTok)
  } else if (m.includes('opus')) {
    // Legacy Anthropic Opus 3/3.5/4 Pricing ($15.00/1M input, $75.00/1M output)
    inputRate = 15 / 1000000;
    outputRate = 75 / 1000000;
    cacheReadRate = 1.50 / 1000000;   // Anthropic Opus 10% cache read ($1.50/MTok)
    cacheCreateRate = 18.75 / 1000000;
  } else if (m.includes('gpt-4o-mini')) {
    inputRate = 0.15 / 1000000;
    outputRate = 0.6 / 1000000;
    cacheReadRate = 0.075 / 1000000;  // OpenAI gpt-4o-mini 50% cache read ($0.075/MTok)
    cacheCreateRate = inputRate;
  } else if (m.includes('gpt-4o')) {
    inputRate = 2.50 / 1000000;
    outputRate = 10.0 / 1000000;
    cacheReadRate = 1.25 / 1000000;   // OpenAI gpt-4o 50% cache read ($1.25/MTok)
    cacheCreateRate = inputRate;
  } else if (m.includes('gpt-5.6-luna') || m.includes('luna')) {
    // Official OpenAI Pricing: GPT-5.6 Luna ($0.50/1M input, $2.00/1M output)
    inputRate = 0.50 / 1000000;
    outputRate = 2.00 / 1000000;
    cacheReadRate = 0.25 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('gpt-5.6-terra') || m.includes('terra')) {
    // Official OpenAI Pricing: GPT-5.6 Terra ($3.00/1M input, $15.00/1M output)
    inputRate = 3.00 / 1000000;
    outputRate = 15.00 / 1000000;
    cacheReadRate = 1.50 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('gpt-5.6') || m.includes('sol')) {
    // Official OpenAI Pricing: GPT-5.6 Sol ($5.00/1M input, $30.00/1M output)
    inputRate = 5.0 / 1000000;
    outputRate = 30.0 / 1000000;
    cacheReadRate = 2.50 / 1000000;   // OpenAI 50% prompt cache discount ($2.50/MTok)
    cacheCreateRate = inputRate;
  } else if (m.includes('gemini-3.7-flash')) {
    // Official Google Pricing: Gemini 3.7 Flash ($0.15/1M input, $0.60/1M output)
    inputRate = 0.15 / 1000000;
    outputRate = 0.60 / 1000000;
    cacheReadRate = 0.0375 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('gemini-3.6-flash')) {
    // Official Google Pricing: Gemini 3.6 Flash ($1.50/1M input, $7.50/1M output)
    inputRate = 1.50 / 1000000;
    outputRate = 7.50 / 1000000;
    cacheReadRate = 0.375 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('gemini-3.1-pro') || m.includes('gemini-3.1-pro-preview')) {
    // Official Google Pricing: Gemini 3.1 Pro Preview ($2.00/1M input, $12.00/1M output)
    inputRate = 2.00 / 1000000;
    outputRate = 12.00 / 1000000;
    cacheReadRate = 0.50 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('o1') || m.includes('o3')) {
    inputRate = 15 / 1000000;
    outputRate = 60 / 1000000;
    cacheReadRate = 7.50 / 1000000;   // OpenAI o1 50% cache read ($7.50/MTok)
    cacheCreateRate = inputRate;
  } else if (m.includes('deepseek-v4-pro')) {
    inputRate = 0.435 / 1000000;
    outputRate = 0.87 / 1000000;
    cacheReadRate = 0.0435 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('deepseek')) {
    inputRate = 0.14 / 1000000;
    outputRate = 0.28 / 1000000;
    cacheReadRate = 0.014 / 1000000;  // DeepSeek cache hit discount
    cacheCreateRate = inputRate;
  } else if (m.includes('kimi-k2.7') || m.includes('kimi-k2.7-code')) {
    // Official Moonshot Pricing: Kimi k2.7-code ($1.00/1M input, $3.00/1M output)
    inputRate = 1.00 / 1000000;
    outputRate = 3.00 / 1000000;
    cacheReadRate = 0.10 / 1000000;
    cacheCreateRate = inputRate;
  } else if (m.includes('kimi-k2.6')) {
    // Official Moonshot Pricing: Kimi k2.6 ($0.60/1M input, $1.80/1M output)
    inputRate = 0.60 / 1000000;
    outputRate = 1.80 / 1000000;
    cacheReadRate = 0.06 / 1000000;
    cacheCreateRate = inputRate;
  } else if (prov === 'modal' || m.includes('modal') || (m.includes('kimi') && (m.includes('modal') || m.includes('moonshotai/')))) {
    inputRate = 5.0 / 1000000;         // Modal Kimi-K3 endpoint base input $5.00 per MTok
    outputRate = 15.0 / 1000000;       // Modal Kimi-K3 endpoint base output $15.00 per MTok
    cacheReadRate = 1.75 / 1000000;    // Modal Kimi-K3 cached prompt rate ($1.75 per MTok)
    cacheCreateRate = inputRate;
  } else if (m.includes('kimi') || m.includes('moonshot') || m.includes('k3')) {
    inputRate = 3.0 / 1000000;         // Standard Moonshot Kimi-K3 input $3.00 per MTok
    outputRate = 15.0 / 1000000;       // Standard Moonshot Kimi-K3 output $15.00 per MTok
    cacheReadRate = 0.30 / 1000000;    // Standard Kimi-K3 90% prompt cache discount ($0.30 per MTok)
    cacheCreateRate = inputRate;
  }

  return { inputRate, cacheReadRate, cacheCreateRate, outputRate };
}

/**
 * Extracts only the raw content of the latest user message from a prompt_text string or JSON array.
 * Excludes system prompts, assistant history, and prior turn context to prevent score inflation.
 */
export function extractLatestUserMessage(promptText) {
  if (!promptText) return '';
  try {
    const messages = typeof promptText === 'string' ? JSON.parse(promptText) : promptText;
    if (Array.isArray(messages)) {
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user') {
          const content = messages[i].content;
          if (typeof content === 'string') return content.trim();
          if (Array.isArray(content)) {
            return content.filter(c => c.type === 'text').map(c => c.text).join(' ').trim();
          }
        }
      }
    }
  } catch (e) {
    return promptText.trim();
  }
  return promptText.trim();
}

/**
 * Computes aggregated founder-facing waste summary across 3 distinct un-blended buckets.
 *
 * @param {string} orgId - Organization UUID.
 * @param {string} [timeframe='all'] - Optional timeframe filter ('7d', '30d', 'all').
 */
export async function getFounderWasteSummary(orgId, timeframe = 'all') {
  try {
    let timeframeClause = '';
    let rawTimeframeClause = '';
    if (timeframe === 'today' || timeframe === '1d') {
      timeframeClause = " AND COALESCE(session_created_at, last_computed_at) >= NOW() - INTERVAL '1 day'";
      rawTimeframeClause = " AND created_at >= NOW() - INTERVAL '1 day'";
    } else if (timeframe === 'week' || timeframe === '7d') {
      timeframeClause = " AND COALESCE(session_created_at, last_computed_at) >= NOW() - INTERVAL '7 days'";
      rawTimeframeClause = " AND created_at >= NOW() - INTERVAL '7 days'";
    } else if (timeframe === 'month' || timeframe === '30d') {
      timeframeClause = " AND COALESCE(session_created_at, last_computed_at) >= NOW() - INTERVAL '30 days'";
      rawTimeframeClause = " AND created_at >= NOW() - INTERVAL '30 days'";
    }

    const res = await query(
      `SELECT 
        COALESCE(SUM(loop_waste_usd), 0.0) as loop_waste_usd,
        COALESCE(SUM(loop_waste_tokens), 0) as loop_waste_tokens,
        COALESCE(SUM(missed_cache_savings_usd), 0.0) as missed_cache_savings_usd,
        COALESCE(SUM(missed_cache_savings_tokens), 0) as missed_cache_savings_tokens,
        COALESCE(SUM(discarded_output_usd), 0.0) as discarded_output_usd,
        COALESCE(SUM(discarded_output_tokens), 0) as discarded_output_tokens,
        COALESCE(SUM(unused_file_bloat_usd), 0.0) as unused_file_bloat_usd,
        COALESCE(SUM(unused_file_bloat_tokens), 0) as unused_file_bloat_tokens,
        COALESCE(SUM(structural_overhead_usd), 0.0) as structural_overhead_usd,
        COALESCE(SUM(structural_overhead_tokens), 0) as structural_overhead_tokens,
        COALESCE(SUM(potential_optimization_usd), 0.0) as potential_optimization_usd,
        COALESCE(SUM(potential_optimization_tokens), 0) as potential_optimization_tokens,
        COALESCE(SUM(thinking_mode_overhead_usd), 0.0) as thinking_mode_overhead_usd,
        COALESCE(SUM(thinking_mode_overhead_tokens), 0) as thinking_mode_overhead_tokens
       FROM public.waste_ledger
       WHERE org_id = $1 ${timeframeClause}`,
      [orgId]
    );

    const r = res.rows[0] || {};
    const loopWasteUsd = Number(parseFloat(r.loop_waste_usd || 0).toFixed(4));
    const missedCacheUsd = Number(parseFloat(r.missed_cache_savings_usd || 0).toFixed(4));
    const discardedOutputUsd = Number(parseFloat(r.discarded_output_usd || 0).toFixed(4));
    const unusedFileUsd = Number(parseFloat(r.unused_file_bloat_usd || 0).toFixed(4));

    const wasteDetectedUsd = Number((loopWasteUsd + missedCacheUsd + discardedOutputUsd + unusedFileUsd).toFixed(4));
    const structuralOverheadUsd = Number(parseFloat(r.structural_overhead_usd || 0).toFixed(4));
    const potentialOptimizationUsd = Number(parseFloat(r.potential_optimization_usd || 0).toFixed(4));
    const reasoningModeOverheadUsd = Number(parseFloat(r.thinking_mode_overhead_usd || 0).toFixed(4));
    const reasoningModeOverheadTokens = parseInt(r.thinking_mode_overhead_tokens || 0, 10);

    // REAL TOTAL SAVED CALCULATION (Per-workspace actual computed savings from 4 real sources)
    // 1. Auto-Routing Savings
    const routingRes = await query(
      `SELECT COALESCE(SUM(estimated_savings_usd), 0.0) AS auto_routing_saved_usd,
              COUNT(*) as auto_routed_count
       FROM public.routing_suggestions_log
       WHERE org_id = $1 AND was_auto_routed = true ${rawTimeframeClause}`,
      [orgId]
    );

    // 2. Cache-Breakpoint Savings
    const cacheRes = await query(
      `SELECT COALESCE(SUM(cost_saved_usd), 0.0) AS cache_breakpoint_saved_usd,
              COUNT(*) as cache_breakpoint_count
       FROM public.cache_breakpoint_telemetry
       WHERE org_id = $1 ${rawTimeframeClause}`,
      [orgId]
    );

    // 3. Diff-Context Savings (Tokens saved * effective per-token rate, default $3.00/1M = $0.000003)
    const diffRes = await query(
      `SELECT COALESCE(SUM(tokens_saved), 0) AS diff_context_tokens_saved,
              COUNT(*) as diff_count
       FROM public.diff_context_telemetry
       WHERE org_id = $1 ${rawTimeframeClause}`,
      [orgId]
    );

    // 4. Context Compaction Savings (Tokens saved * effective per-token rate, default $3.00/1M = $0.000003)
    const compactionRes = await query(
      `SELECT COALESCE(SUM(tokens_saved), 0) AS context_compaction_tokens_saved,
              COUNT(*) as compaction_count
       FROM public.context_compaction_telemetry
       WHERE org_id = $1 ${rawTimeframeClause}`,
      [orgId]
    );

    // 5. Actual Total Spend for timeframe
    const spendRes = await query(
      `SELECT COALESCE(SUM(cost_usd), 0.0) AS actual_total_spend_usd,
              COUNT(*) as request_count
       FROM public.prompt_logs
       WHERE org_id = $1 ${rawTimeframeClause}`,
      [orgId]
    );

    const autoRoutingSavedUsd = Number(parseFloat(routingRes.rows[0]?.auto_routing_saved_usd || 0).toFixed(4));
    const cacheBreakpointSavedUsd = Number(parseFloat(cacheRes.rows[0]?.cache_breakpoint_saved_usd || 0).toFixed(4));
    const diffTokensSaved = parseInt(diffRes.rows[0]?.diff_context_tokens_saved || 0, 10);
    const compactionTokensSaved = parseInt(compactionRes.rows[0]?.context_compaction_tokens_saved || 0, 10);

    const diffContextSavedUsd = Number((diffTokensSaved * 0.000003).toFixed(4));
    const contextCompactionSavedUsd = Number((compactionTokensSaved * 0.000003).toFixed(4));

    const totalSavedUsd = Number((autoRoutingSavedUsd + cacheBreakpointSavedUsd + diffContextSavedUsd + contextCompactionSavedUsd).toFixed(4));
    const actualSpendUsd = Number(parseFloat(spendRes.rows[0]?.actual_total_spend_usd || 0).toFixed(4));
    const baselineSpendUsd = Number((actualSpendUsd + totalSavedUsd).toFixed(4));
    const totalSavedPct = baselineSpendUsd > 0 ? Number(((totalSavedUsd / baselineSpendUsd) * 100).toFixed(2)) : 0.0;
    const requestCount = parseInt(spendRes.rows[0]?.request_count || 0, 10);

    return {
      waste_detected_usd: wasteDetectedUsd,
      structural_overhead_usd: structuralOverheadUsd,
      potential_optimization_usd: potentialOptimizationUsd,
      reasoning_mode_overhead_usd: reasoningModeOverheadUsd,
      reasoning_mode_overhead_tokens: reasoningModeOverheadTokens,
      total_saved: {
        total_saved_usd: totalSavedUsd,
        total_saved_pct: totalSavedPct,
        actual_spend_usd: actualSpendUsd,
        baseline_spend_usd: baselineSpendUsd,
        request_count: requestCount,
        breakdown: {
          auto_routing_usd: autoRoutingSavedUsd,
          cache_breakpoint_usd: cacheBreakpointSavedUsd,
          diff_context_usd: diffContextSavedUsd,
          context_compaction_usd: contextCompactionSavedUsd
        },
        tokens: {
          diff_context_tokens_saved: diffTokensSaved,
          context_compaction_tokens_saved: compactionTokensSaved
        }
      },
      waste_breakdown: {
        loop_waste_usd: loopWasteUsd,
        missed_cache_savings_usd: missedCacheUsd,
        discarded_output_usd: discardedOutputUsd,
        unused_file_bloat_usd: unusedFileUsd,
        reasoning_mode_overhead_usd: reasoningModeOverheadUsd
      },
      tokens_summary: {
        loop_waste_tokens: parseInt(r.loop_waste_tokens || 0, 10),
        missed_cache_savings_tokens: parseInt(r.missed_cache_savings_tokens || 0, 10),
        discarded_output_tokens: parseInt(r.discarded_output_tokens || 0, 10),
        unused_file_bloat_tokens: parseInt(r.unused_file_bloat_tokens || 0, 10),
        structural_overhead_tokens: parseInt(r.structural_overhead_tokens || 0, 10),
        potential_optimization_tokens: parseInt(r.potential_optimization_tokens || 0, 10),
        reasoning_mode_overhead_tokens: reasoningModeOverheadTokens
      }
    };
  } catch (err) {
    console.error(`[Waste Summary Error] Failed for org ${orgId}:`, err.message);
    throw err;
  }
}

// Helpers for Signal 4 (Unused-File-Bloat)

function getBaseName(path) {
  if (!path) return '';
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return idx === -1 ? path : path.substring(idx + 1);
}

function getUnescapedPromptText(promptText) {
  if (!promptText) return '';
  try {
    const messages = typeof promptText === 'string' ? JSON.parse(promptText) : promptText;
    if (Array.isArray(messages)) {
      let fullText = '';
      for (const msg of messages) {
        if (typeof msg.content === 'string') {
          fullText += '\n' + msg.content;
        } else if (Array.isArray(msg.content)) {
          for (const block of msg.content) {
            if (block.type === 'text' && typeof block.text === 'string') {
              fullText += '\n' + block.text;
            }
          }
        }
      }
      return fullText;
    }
  } catch (e) {
    // fallback to raw
  }
  return promptText;
}

function getFileContent(promptText, fileName) {
  if (!promptText || !fileName) return '';
  const plainText = getUnescapedPromptText(promptText);
  const esc = fileName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
  const regexes = [
    new RegExp(`<file(?:_content)?\\s+(?:path|name)="${esc}">([\\s\\S]*?)<\\/file(?:_content)?>`, 'i'),
    new RegExp(`<file(?:_content)?\\s+(?:path|name)='${esc}'>([\\s\\S]*?)<\\/file(?:_content)?>`, 'i')
  ];

  for (const regex of regexes) {
    const match = regex.exec(plainText);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return '';
}

function getFileContentLength(promptText, fileName) {
  return getFileContent(promptText, fileName).length;
}

function extractFileIdentifiers(content) {
  if (!content) return [];
  const ids = new Set();
  
  // Match declarations: function, const, let, var, class, def, interface, type
  const declRegex = /(?:function|const|let|var|class|def|interface|type)\s+([a-zA-Z0-9_$]+)/g;
  let match;
  while ((match = declRegex.exec(content)) !== null) {
    if (match[1] && match[1].length >= 3) {
      ids.add(match[1].toLowerCase());
    }
  }
  
  // Match function calls or invocations
  const funcRegex = /([a-zA-Z0-9_$]+)\s*\(/g;
  while ((match = funcRegex.exec(content)) !== null) {
    if (match[1] && match[1].length >= 3) {
      ids.add(match[1].toLowerCase());
    }
  }
  
  return Array.from(ids);
}

/**
 * Computes the fraction of lines in currText that are identical to lines in prevText.
 * Ignores empty/short/boilerplate lines.
 */
export function calculateLineBasedOverlap(prevText, currText) {
  if (!prevText || !currText) return 0;
  
  const prevLines = prevText.split('\n');
  const currLines = currText.split('\n');
  
  const filterLine = (line) => {
    const trimmed = line.trim();
    if (trimmed.length < 20) return null;
    // Skip common boilerplate lines (e.g. only containing curly braces, brackets, or punctuation)
    if (/^[{}()\[\]\s.,;:_+\-*\/%&|=!<>?#"`'@~^]+$/.test(trimmed)) return null;
    return trimmed;
  };

  const prevSet = new Set();
  for (const line of prevLines) {
    const cl = filterLine(line);
    if (cl) prevSet.add(cl);
  }

  let matchedChars = 0;
  let totalChars = 0;

  for (const line of currLines) {
    const cl = filterLine(line);
    if (cl) {
      totalChars += cl.length;
      if (prevSet.has(cl)) {
        matchedChars += cl.length;
      }
    }
  }

  return totalChars > 0 ? (matchedChars / totalChars) : 0;
}
