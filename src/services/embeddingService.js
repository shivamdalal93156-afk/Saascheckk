import dotenv from 'dotenv';

dotenv.config();

let poolIndex = 0;

/**
 * Resolves platform Gemini API key following SaaSCheck's existing auth/config pattern with round-robin rotation.
 */
function getPlatformGeminiApiKey() {
  const pool = (process.env.SAASCHECK_ANALYSIS_API_KEY_POOL || '')
    .split(',')
    .map(k => k.trim())
    .filter(Boolean);

  if (pool.length > 0) {
    const key = pool[poolIndex % pool.length];
    poolIndex = (poolIndex + 1) % pool.length;
    return key;
  }

  if (process.env.SAASCHECK_ANALYSIS_API_KEY) {
    return process.env.SAASCHECK_ANALYSIS_API_KEY;
  }

  if (process.env.GEMINI_API_KEY) {
    return process.env.GEMINI_API_KEY;
  }

  return null;
}

// Bounded in-memory telemetry array for semantic cache failures (max 1000 items)
export const semanticCacheFailureMetrics = [];

/**
 * Records semantic cache failure telemetry into in-memory bounded array.
 * 
 * @param {Object} entry { orgId, errorType, latencyMs, reason }
 */
export function recordSemanticCacheFailure({ orgId = 'unknown', errorType = 'UNKNOWN_ERROR', latencyMs = 0, reason = '' } = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    errorType,
    latencyMs: Math.round(latencyMs),
    orgId: String(orgId),
    reason: String(reason)
  };

  semanticCacheFailureMetrics.push(entry);
  if (semanticCacheFailureMetrics.length > 1000) {
    semanticCacheFailureMetrics.shift();
  }
  return entry;
}

/**
 * Generates a 768-dimensional embedding vector using Google Gemini API (gemini-embedding-001).
 * Zero marginal cost: uses platform Gemini analysis tier key.
 * Hard timeout bounded to 200ms maximum ceiling to prevent pre-forward latency degradation.
 * Uses Promise.race to guarantee immediate fail-open.
 * 
 * @param {string} text
 * @param {Object} [options] { timeoutMs: number }
 * @returns {Promise<Array<number>>} 768-dim float array
 */
export async function generateEmbedding(text, options = {}) {
  if (!text || typeof text !== 'string' || text.trim() === '') {
    throw new Error('Text is required to generate embedding.');
  }

  const timeoutMs = options.timeoutMs || 200;

  const pool = (process.env.SAASCHECK_ANALYSIS_API_KEY_POOL || '')
    .split(',')
    .map(k => k.trim())
    .filter(Boolean);

  const keysToTry = pool.length > 0 ? pool : [getPlatformGeminiApiKey()];

  const modelName = 'gemini-embedding-001';
  let lastError = null;

  for (const apiKey of keysToTry) {
    if (!apiKey) continue;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:embedContent?key=${apiKey}`;

    const controller = new AbortController();
    let timer = null;

    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort(new Error(`Gemini Embedding API timeout (${timeoutMs}ms exceeded)`));
        reject(new Error(`Gemini Embedding API timeout (${timeoutMs}ms exceeded)`));
      }, timeoutMs);
    });

    const fetchPromise = (async () => {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: `models/${modelName}`,
            content: { parts: [{ text: text.trim() }] },
            outputDimensionality: 768
          })
        });

        if (response.status === 429) {
          throw new Error(`Gemini Embedding API HTTP 429 Quota Exceeded for key ${apiKey.slice(0, 8)}...`);
        }

        if (!response.ok) {
          const errText = await response.text();
          throw new Error(`Gemini Embedding API HTTP ${response.status}: ${errText}`);
        }

        const data = await response.json();
        const values = data.embedding?.values;

        if (!Array.isArray(values) || values.length === 0) {
          throw new Error('Gemini Embedding API returned empty vector.');
        }

        return values;
      } catch (err) {
        if (err.name === 'AbortError' || controller.signal.aborted) {
          throw new Error(`Gemini Embedding API call timed out after ${timeoutMs}ms`);
        }
        throw err;
      }
    })();

    try {
      const result = await Promise.race([fetchPromise, timeoutPromise]);
      if (timer) clearTimeout(timer);
      return result;
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastError = err;
      if (err.message && err.message.includes('HTTP 429')) {
        continue; // Rotate to next key in pool
      }
      throw lastError;
    }
  }

  throw lastError || new Error('All platform Gemini API keys exhausted or rate-limited.');
}
