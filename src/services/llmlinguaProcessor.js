import { query } from '../config/db.js';

export function isCodeHeavy(text) {
  if (!text || text.length < 200) return false;
  
  const bracesCount = (text.match(/[{}]/g) || []).length;
  const semicolonsCount = (text.match(/;/g) || []).length;
  
  const keywords = ['const', 'let', 'var', 'function', 'import', 'export', 'return', 'class', 'def', 'public', 'private'];
  let keywordCount = 0;
  for (const kw of keywords) {
    const regex = new RegExp(`\\b${kw}\\b`, 'g');
    keywordCount += (text.match(regex) || []).length;
  }

  const score = bracesCount * 5 + semicolonsCount * 5 + keywordCount * 10;
  const density = score / text.length;

  // We consider it "majorly code" if code density is high (e.g. > 0.08)
  return density > 0.08;
}

/**
 * Sends a prompt to the LLMLingua-2 Python microservice for compressibility scoring.
 * FAIL-OPEN: Returns null if microservice is down, unreachable, or returns an error.
 */
export async function compressPrompt(promptText, rate = 0.6) {
  if (!promptText || typeof promptText !== 'string' || promptText.trim() === '') {
    return {
      compressed_prompt: '',
      original_tokens: 0,
      compressed_tokens: 0,
      savings_pct: 0.0
    };
  }

  // Code-heavy skip heuristic (code is not safely compressible)
  if (isCodeHeavy(promptText)) {
    return {
      compressed_prompt: promptText,
      original_tokens: 0,
      compressed_tokens: 0,
      savings_pct: 0.0
    };
  }

  const baseUrl = process.env.LLMLINGUA_SERVICE_URL || 'http://localhost:5001';
  const timeoutMs = parseInt(process.env.LLMLINGUA_TIMEOUT_MS || '60000', 10);

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs); // Bounded background timeout

    const res = await fetch(`${baseUrl}/compress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: promptText, rate }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      console.warn(`[LLMLingua Processor] Warning: Service returned HTTP ${res.status}. Failing open.`);
      return null;
    }

    const data = await res.json();
    return data;
  } catch (err) {
    // FAIL-OPEN: Log silent warning, do not throw
    console.warn(`[LLMLingua Processor] Fail-open: Service unavailable at ${baseUrl} (${err.message}).`);
    return null;
  }
}

/**
 * Offline/batch background runner to score unprocessed prompt logs.
 */
export async function processUnscoredLogsBatch(batchSize = 20) {
  try {
    // TODO(§3 dependency): This currently scores ALL unscored rows, not sampled/flagged sessions per spec §5.
    // Once the waste-ledger/flagging logic from §3 is implemented, this query must be narrowed to target only 
    // flagged/sampled sessions to avoid unnecessary computation in production.
    // Also, the background loop interval (LLMLINGUA_JOB_INTERVAL_MS) defaults to 5 minutes (300000ms) for dev/testing, 
    // but should be configured to run nightly (e.g. 24h interval) in production.
    const unScoredRes = await query(
      `SELECT id, org_id, input_tokens, prompt_text 
       FROM public.prompt_logs 
       WHERE llmlingua_processed = FALSE 
       LIMIT $1`,
      [batchSize]
    );

    if (unScoredRes.rows.length === 0) {
      return { processedCount: 0, skippedCount: 0 };
    }

    let processedCount = 0;
    let skippedCount = 0;

    for (const row of unScoredRes.rows) {
      const promptText = row.prompt_text || '';
      const result = await compressPrompt(promptText);

      if (result) {
        const inputTokens = parseInt(row.input_tokens || 0, 10);
        const savingsPct = parseFloat(result.savings_pct || 0);
        const estimatedSavedTokens = Math.round((inputTokens * savingsPct) / 100);

        await query(
          `UPDATE public.prompt_logs 
           SET compressibility_score = $1, 
               llmlingua_savings_tokens = $2, 
               llmlingua_processed = TRUE 
           WHERE id = $3`,
          [savingsPct, estimatedSavedTokens, row.id]
        );
        processedCount++;
      } else {
        // Microservice down/unreachable — leave llmlingua_processed = FALSE so it retries later
        skippedCount++;
      }
    }

    return { processedCount, skippedCount };
  } catch (err) {
    console.warn(`[LLMLingua Batch Processor] Fail-open batch error: ${err.message}`);
    return { processedCount: 0, skippedCount: 0 };
  }
}
