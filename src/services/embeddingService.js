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

/**
 * Generates a 768-dimensional embedding vector using Google Gemini API (gemini-embedding-001).
 * Zero marginal cost: uses platform Gemini analysis tier key.
 * Hard timeout bounded to 2500ms to prevent pre-forward latency spikes under API degradation.
 * 
 * @param {string} text
 * @param {Object} [options] { timeoutMs: number }
 * @returns {Promise<Array<number>>} 768-dim float array
 */
export async function generateEmbedding(text, options = {}) {
  if (!text || typeof text !== 'string' || text.trim() === '') {
    throw new Error('Text is required to generate embedding.');
  }

  const timeoutMs = options.timeoutMs || 2500;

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
    const timer = setTimeout(() => {
      controller.abort(new Error(`Gemini Embedding API timeout (${timeoutMs}ms exceeded)`));
    }, timeoutMs);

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

      clearTimeout(timer);

      if (response.status === 429) {
        lastError = new Error(`Gemini Embedding API HTTP 429 Quota Exceeded for key ${apiKey.slice(0, 8)}...`);
        continue; // Rotate to next key in pool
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
      clearTimeout(timer);
      if (err.name === 'AbortError' || controller.signal.aborted) {
        lastError = new Error(`Gemini Embedding API call timed out after ${timeoutMs}ms`);
      } else {
        lastError = err;
      }
      if (err.message && err.message.includes('HTTP 429')) continue;
      throw lastError;
    }
  }

  throw lastError || new Error('All platform Gemini API keys exhausted or rate-limited.');
}
