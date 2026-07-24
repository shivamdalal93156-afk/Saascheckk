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
    // 0. Resolve developer key and project name from prompt logs
    const metaRes = await query(
      `SELECT developer_key_id, project_name 
       FROM public.prompt_logs 
       WHERE org_id = $1 AND session_id = $2 
       LIMIT 1`,
      [orgId, sessionId]
    );

    if (metaRes.rows.length === 0) {
      console.warn(`[Waste Ledger] Warn: No prompt logs found for org ${orgId}, session ${sessionId}. Skipping.`);
      return null;
    }

    const { developer_key_id: developerKeyId, project_name: projectName } = metaRes.rows[0];

    // 1. SIGNAL 1: Loop Waste
    const loopRes = await query(
      `SELECT COALESCE(estimated_tokens_saved, 0) as loop_tokens, 
              COALESCE(estimated_cost_saved, 0.0) as loop_cost,
              loop_details,
              status
       FROM public.loop_resolutions 
       WHERE org_id = $1 AND session_id = $2`,
      [orgId, sessionId]
    );
    const loopWasteTokens = loopRes.rows[0] ? parseInt(loopRes.rows[0].loop_tokens, 10) : 0;
    const loopWasteUsd = loopRes.rows[0] ? parseFloat(loopRes.rows[0].loop_cost) : 0.0;

    // 2. SIGNAL 2: Missed Cache Savings
    // Fetch all logs in the session ordered by time
    const logsRes = await query(
      `SELECT id, provider, model, prompt_text, input_tokens, output_tokens, created_at,
              COALESCE(cache_read_tokens, 0)::bigint as cache_read_tokens, 
              COALESCE(cache_creation_tokens, 0)::bigint as cache_creation_tokens
       FROM public.prompt_logs 
       WHERE org_id = $1 AND session_id = $2 
       ORDER BY created_at ASC`,
      [orgId, sessionId]
    );

    const logs = logsRes.rows;
    let missedCacheSavingsTokens = 0;
    let missedCacheSavingsUsd = 0.0;

    // NOTE (Historical Cache Data Limitation):
    // Rows logged before migration 022 will default cache_read_tokens and cache_creation_tokens
    // to 0, which means historical missed-cache-savings calculations will be 0 or understated.

    // Cutoff: Caching only pays off if the session has at least 3 turns
    if (logs.length >= 3) {
      let isPrefixActive = false;

      for (let i = 1; i < logs.length; i++) {
        const prevPrompt = logs[i - 1].prompt_text || '';
        const currPrompt = logs[i].prompt_text || '';
        const provider = (logs[i].provider || '').toLowerCase();
        const model = logs[i].model;

        // Longest Common Prefix check (exact-match character level starting at index 0)
        let lcpLen = 0;
        const minLen = Math.min(prevPrompt.length, currPrompt.length);
        while (lcpLen < minLen && prevPrompt[lcpLen] === currPrompt[lcpLen]) {
          lcpLen++;
        }

        const currPromptLen = currPrompt.length;
        const prefixRatio = currPromptLen > 0 ? (lcpLen / currPromptLen) : 0;
        const currInputTokens = parseInt(logs[i].input_tokens || 0, 10);
        const prefixTokens = Math.round(currInputTokens * prefixRatio);

        const cacheReadTokens = parseInt(logs[i].cache_read_tokens || 0, 10);

        // Check threshold qualifications (1024 for Anthropic, 2048 for OpenAI)
        const isAnthropic = provider === 'anthropic';
        const threshold = isAnthropic ? 1024 : 2048;

        if (prefixTokens >= threshold) {
          const rates = getModelRates(model, provider);
          
          // Calculate missed cache tokens for this turn
          const missedTokens = Math.max(0, prefixTokens - cacheReadTokens);

          if (missedTokens > 0) {
            missedCacheSavingsTokens += missedTokens;
            missedCacheSavingsUsd += missedTokens * (rates.inputRate - rates.cacheReadRate);
          }

          // Anthropic cache write premium calculation:
          // If this is the start of a repeated prefix block (i.e. prefix was not active previously),
          // subtract the 1.25x cache creation premium cost for the 1st turn write.
          if (isAnthropic && !isPrefixActive) {
            const writePremium = prefixTokens * (rates.cacheCreateRate - rates.inputRate);
            missedCacheSavingsUsd = Math.max(0.0, missedCacheSavingsUsd - writePremium);
            isPrefixActive = true;
          }
        } else {
          isPrefixActive = false;
        }
      }
    }

    // 3. SIGNAL 3: Discarded Output Waste
    // Extract loop prompt IDs to enforce mutual exclusion (Signal 1 claims loop waste exclusively)
    const loopPromptIds = new Set();
    if (loopRes.rows.length > 0 && loopRes.rows[0].loop_details?.prompt_ids) {
      const pIds = loopRes.rows[0].loop_details.prompt_ids;
      if (Array.isArray(pIds)) {
        pIds.forEach(id => loopPromptIds.add(id));
      }
    }

    let discardedOutputTokens = 0;
    let discardedOutputUsd = 0.0;

    const { getEmbedding, calculateCosineSimilarity } = await import('./loopDetector.js');

    for (let i = 1; i < logs.length; i++) {
      const priorLog = logs[i - 1];
      const currLog = logs[i];

      // MUTUAL EXCLUSION RULE: Skip if either prompt in the pair is already claimed by Signal 1 (Loop Waste)
      if (loopPromptIds.has(priorLog.id) || loopPromptIds.has(currLog.id)) {
        continue;
      }

      const textA = extractLatestUserMessage(priorLog.prompt_text);
      const textB = extractLatestUserMessage(currLog.prompt_text);

      // Floor rule: Only evaluate substantive user prompts (>50 chars), ignoring short control words like "ok" / "yes"
      if (textA.length > 50 && textB.length > 50) {
        try {
          const vecA = await getEmbedding(textA, orgId);
          const vecB = await getEmbedding(textB, orgId);
          const cosine = calculateCosineSimilarity(vecA, vecB);

          if (cosine > 0.90) {
            const rates = getModelRates(priorLog.model, priorLog.provider);
            const priorOutput = parseInt(priorLog.output_tokens || 0, 10);
            
            discardedOutputTokens += priorOutput;
            discardedOutputUsd += priorOutput * rates.outputRate;
          }
        } catch (err) {
          console.warn(`[Waste Ledger Signal 3 Error] Cosine embeddings check failed:`, err.message);
        }
      }
    }

    const unusedFileBloatTokens = 0;
    const unusedFileBloatUsd = 0.0;

    const structuralOverheadTokens = 0;
    const structuralOverheadUsd = 0.0;

    const potentialOptimizationTokens = 0;
    const potentialOptimizationUsd = 0.0;

    // 5. SIGNAL 5: Session Termination Pattern (Abandonment detection)
    // Check if session has an unresolved loop record (status = 'pending' or 'failed_to_resolve')
    const hasUnresolvedLoop = loopRes.rows.length > 0 && 
      ['pending', 'failed_to_resolve'].includes(loopRes.rows[0].status);

    // Check if the last log in the session is >30 minutes old
    let isInactiveFor30Min = false;
    if (logs.length > 0) {
      const rawTime = logs[logs.length - 1].created_at;
      const lastLogTime = new Date(rawTime).getTime();
      const now = Date.now();
      isInactiveFor30Min = (now - lastLogTime) >= (30 * 60 * 1000);
    }

    // Flagged true ONLY if unresolved loop exists AND last message is >30 min old
    const sessionTerminationFlagged = hasUnresolvedLoop && isInactiveFor30Min;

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
        session_termination_flagged
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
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
        sessionTerminationFlagged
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
function getModelRates(model, provider) {
  const m = (model || '').toLowerCase();
  const prov = (provider || '').toLowerCase();

  let inputRate = 5 / 1000000;
  let outputRate = 15 / 1000000;
  let cacheReadRate = inputRate * 0.5; // OpenAI default 50% discount
  let cacheCreateRate = inputRate * 1.25; // Anthropic default 1.25x premium

  if (m.includes('haiku')) {
    inputRate = 1 / 1000000;
    outputRate = 5 / 1000000;
    cacheReadRate = 0.10 / 1000000;
    cacheCreateRate = 1.25 / 1000000;
  } else if (m.includes('sonnet')) {
    inputRate = 3 / 1000000;
    outputRate = 15 / 1000000;
    cacheReadRate = 0.30 / 1000000;
    cacheCreateRate = 3.75 / 1000000;
  } else if (m.includes('opus')) {
    inputRate = 15 / 1000000;
    outputRate = 75 / 1000000;
    cacheReadRate = 1.50 / 1000000;
    cacheCreateRate = 18.75 / 1000000;
  } else if (m.includes('gpt-4o-mini')) {
    inputRate = 0.15 / 1000000;
    outputRate = 0.60 / 1000000;
    cacheReadRate = inputRate * 0.5;
    cacheCreateRate = inputRate * 1.0;
  } else if (m.includes('gpt-4o')) {
    inputRate = 2.50 / 1000000;
    outputRate = 10.00 / 1000000;
    cacheReadRate = inputRate * 0.5;
    cacheCreateRate = inputRate * 1.0;
  } else if (m.includes('o1-')) {
    inputRate = 15 / 1000000;
    outputRate = 60 / 1000000;
    cacheReadRate = inputRate * 0.5;
    cacheCreateRate = inputRate * 1.0;
  }

  return { inputRate, cacheReadRate, cacheCreateRate, outputRate };
}

/**
 * Extracts only the raw content of the latest user message from a prompt_text string or JSON array.
 * Excludes system prompts, assistant history, and prior turn context to prevent score inflation.
 */
function extractLatestUserMessage(promptText) {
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
