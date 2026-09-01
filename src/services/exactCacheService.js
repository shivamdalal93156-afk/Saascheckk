import crypto from 'crypto';
import { query } from '../config/db.js';
import { generateEmbedding, recordSemanticCacheFailure } from './embeddingService.js';
import { shouldExcludeFromCacheDueToPersonalization } from './cacheEligibilityService.js';

/**
 * Audit of Non-Deterministic Fields Excluded from Cache Hash:
 * 1. session_id / sessionId: Per-request session tracking ID passed by proxy/clients.
 * 2. request_id / requestId: Unique per-request UUID.
 * 3. trace_id / traceId / parent_run_id / parentRunId: Telemetry & observability trace identifiers.
 * 4. user / user_id / userId: Per-user / client tracking identifier (does not affect model completion text).
 * 5. timestamp / created_at / client_timestamp: Client-side or proxy request timestamp.
 * 6. metadata: Client-side metadata object containing session/trace/user tags.
 * 7. stream: Transport mechanism (SSE stream vs sync JSON). Output text completion content is invariant.
 * 8. cache_control / cacheControl: Dynamic prompt-caching breakpoints attached by proxy.
 */
export const NON_DETERMINISTIC_FIELDS = new Set([
  'session_id', 'sessionId',
  'request_id', 'requestId',
  'trace_id', 'traceId',
  'parent_run_id', 'parentRunId',
  'user_id', 'userId', 'user',
  'timestamp', 'created_at', 'client_timestamp',
  'metadata',
  'stream',
  'cache_control', 'cacheControl'
]);

/**
 * Recursively normalizes an object/array by sorting keys deterministically.
 */
export function canonicalizeJson(obj) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(canonicalizeJson);
  }
  const sortedObj = {};
  const keys = Object.keys(obj).sort();
  for (const key of keys) {
    sortedObj[key] = canonicalizeJson(obj[key]);
  }
  return sortedObj;
}

/**
 * Extracts system prompt from request payload (Anthropic 'system' field or OpenAI 'system' role message).
 */
export function extractSystemPrompt(requestBody) {
  if (!requestBody || typeof requestBody !== 'object') return '';

  if (typeof requestBody.system === 'string') {
    return requestBody.system.trim();
  }
  if (Array.isArray(requestBody.system)) {
    return requestBody.system.map(s => (typeof s === 'string' ? s : s.text || '')).join('\n').trim();
  }

  if (Array.isArray(requestBody.messages)) {
    const sysMsg = requestBody.messages.find(m => m.role === 'system');
    if (sysMsg) {
      if (typeof sysMsg.content === 'string') return sysMsg.content.trim();
      if (Array.isArray(sysMsg.content)) {
        return sysMsg.content.map(c => (typeof c === 'string' ? c : c.text || '')).join('\n').trim();
      }
    }
  }

  return '';
}

/**
 * Extracts latest user query text from request payload for embedding generation.
 */
export function extractUserQueryText(requestBody) {
  if (!requestBody || typeof requestBody !== 'object') return '';

  if (Array.isArray(requestBody.messages)) {
    const userMsgs = requestBody.messages.filter(m => m && (m.role === 'user' || !m.role));
    if (userMsgs.length > 0) {
      const lastUserMsg = userMsgs[userMsgs.length - 1];
      if (typeof lastUserMsg.content === 'string') {
        return lastUserMsg.content.trim();
      }
      if (Array.isArray(lastUserMsg.content)) {
        return lastUserMsg.content
          .map(c => (typeof c === 'string' ? c : c.text || ''))
          .join('\n')
          .trim();
      }
    }
  }

  if (typeof requestBody.prompt === 'string') {
    return requestBody.prompt.trim();
  }

  return JSON.stringify(requestBody);
}

/**
 * Normalizes request body and produces deterministic SHA-256 hashes.
 */
export function normalizeRequestForCache(requestBody) {
  if (!requestBody || typeof requestBody !== 'object') {
    return {
      normalizedObject: {},
      canonicalString: '{}',
      requestHash: crypto.createHash('sha256').update('{}').digest('hex'),
      systemPromptHash: crypto.createHash('sha256').update('').digest('hex'),
      provider: 'unknown',
      model: 'unknown'
    };
  }

  const clone = JSON.parse(JSON.stringify(requestBody));

  for (const field of NON_DETERMINISTIC_FIELDS) {
    delete clone[field];
  }

  if (Array.isArray(clone.messages)) {
    clone.messages = clone.messages.map(msg => {
      if (!msg || typeof msg !== 'object') return msg;
      const msgClone = { ...msg };
      delete msgClone.cache_control;
      delete msgClone.cacheControl;
      delete msgClone.timestamp;
      delete msgClone.id;
      return msgClone;
    });
  }

  const systemPrompt = extractSystemPrompt(clone);
  const systemPromptHash = crypto.createHash('sha256').update(systemPrompt).digest('hex');

  const canonicalObj = canonicalizeJson(clone);
  const canonicalString = JSON.stringify(canonicalObj);
  const requestHash = crypto.createHash('sha256').update(canonicalString).digest('hex');

  const rawModel = (clone.model || 'unknown').toLowerCase();
  let provider = 'openai';
  if (rawModel.includes('claude') || rawModel.includes('anthropic')) {
    provider = 'anthropic';
  } else if (rawModel.includes('gemini') || rawModel.includes('google')) {
    provider = 'google';
  } else if (rawModel.includes('deepseek')) {
    provider = 'deepseek';
  } else if (rawModel.includes('kimi') || rawModel.includes('moonshot')) {
    provider = 'moonshot';
  }

  return {
    normalizedObject: canonicalObj,
    canonicalString,
    requestHash,
    systemPromptHash,
    provider,
    model: clone.model || 'unknown'
  };
}

/**
 * Checks exact match cache for a request (Tier 1 layer).
 * Non-blocking fire-and-forget hit updates.
 *
 * @param {string} workspaceId
 * @param {Object} requestBody
 * @returns {Promise<Object|null>} cachedRow or null
 */
export async function checkExactCache(workspaceId, requestBody) {
  if (!workspaceId || !requestBody) return null;

  const { requestHash } = normalizeRequestForCache(requestBody);

  try {
    const res = await query(
      `SELECT id, workspace_id, request_hash, system_prompt_hash, provider, model, response_body, token_count_saved, created_at, last_hit_at, hit_count, expires_at
       FROM public.response_cache
       WHERE workspace_id = $1 AND request_hash = $2 AND expires_at > NOW()
       LIMIT 1`,
      [workspaceId, requestHash]
    );

    if (res.rows.length === 0) {
      return null;
    }

    const row = res.rows[0];

    // Asynchronously update hit_count and last_hit_at (fire-and-forget, non-blocking)
    query(
      `UPDATE public.response_cache
       SET hit_count = hit_count + 1, last_hit_at = NOW()
       WHERE id = $1`,
      [row.id]
    ).catch(err => {
      console.warn(`[Exact Cache Hit Update Fail-Open] Row ${row.id}: ${err.message}`);
    });

    return row;
  } catch (err) {
    console.warn(`[Exact Cache Check Fail-Open] ${err.message}`);
    return null;
  }
}

/**
 * Writes exact match completion response to cache.
 * Idempotent: ON CONFLICT (workspace_id, request_hash) DO NOTHING.
 * Sets TTL expires_at to 24 hours from creation time.
 *
 * @param {string} workspaceId
 * @param {Object} requestBody
 * @param {Object} responseBody
 * @param {number} tokenCountSaved
 * @returns {Promise<Object|null>} insertedRow or null
 */
export async function writeExactCache(workspaceId, requestBody, responseBody, tokenCountSaved = 0) {
  if (!workspaceId || !requestBody || !responseBody) return null;

  const responseText = responseBody.choices?.[0]?.message?.content ||
                       responseBody.choices?.[0]?.text ||
                       (typeof responseBody === 'string' ? responseBody : '');
  const pCheck = shouldExcludeFromCacheDueToPersonalization(responseText);
  if (pCheck.excluded) {
    console.log(`[Exact Cache Write Excluded: Personalization] Workspace ${workspaceId}: ${pCheck.reason}`);
    return null;
  }

  const { requestHash, systemPromptHash, provider, model } = normalizeRequestForCache(requestBody);

  try {
    const res = await query(
      `INSERT INTO public.response_cache (
         workspace_id, request_hash, system_prompt_hash, provider, model, response_body, token_count_saved, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW() + INTERVAL '24 hours')
       ON CONFLICT (workspace_id, request_hash) DO NOTHING
       RETURNING id, workspace_id, request_hash, system_prompt_hash, provider, model, response_body, token_count_saved, created_at, expires_at`,
      [workspaceId, requestHash, systemPromptHash, provider, model, responseBody, tokenCountSaved]
    );

    return res.rows[0] || null;
  } catch (err) {
    console.warn(`[Exact Cache Write Fail-Open] ${err.message}`);
    return null;
  }
}

/**
 * Fast sidecar LLM Judge for borderline semantic cache verification (0.75 <= similarity < 0.90).
 * Reuses SaaSCheck's existing platform analysis / sidecar LLM key pattern.
 * 
 * @param {string} cachedQueryText
 * @param {string} cachedResponseText 
 * @param {string} newQueryText 
 * @param {Object} [options] 
 * @returns {Promise<{ isHit: boolean, latencyMs: number, reason: string }>}
 */
export async function verifyBorderlineCacheHit(cachedQueryText, cachedResponseText, newQueryText, options = {}) {
  const startTime = Date.now();
  const timeoutMs = options.timeoutMs || 12000;

  const poolKeys = (process.env.SAASCHECK_ANALYSIS_API_KEY_POOL || '')
    .split(',')
    .map(k => k.trim())
    .filter(Boolean);

  const keysToTry = options.apiKey
    ? [options.apiKey]
    : poolKeys.length > 0
      ? poolKeys
      : [process.env.SAASCHECK_ANALYSIS_API_KEY || process.env.GEMINI_API_KEY || process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY];

  if (keysToTry.length === 0 || !keysToTry[0]) {
    return { isHit: false, latencyMs: Date.now() - startTime, reason: 'No sidecar LLM key available' };
  }

  const systemInstruction = `You are a Strict Semantic Cache Verification Judge.
You are given:
1. CACHED USER QUERY (the question previously asked)
2. CACHED ASSISTANT RESPONSE (the answer previously returned)
3. NEW USER QUERY (the new incoming question)

Answer ONLY in valid JSON: {"is_cache_hit": true|false, "reason": "short explanation"}.
Set is_cache_hit: true ONLY IF the cached assistant response correctly, accurately, and fully answers the new user query without missing key requirements or answering a different question.
If the new query asks something different (even in the same domain or topic), set is_cache_hit: false.`;

  const userPrompt = `Cached User Query:\n"""\n${(cachedQueryText || '').slice(0, 1000)}\n"""\n\nCached Assistant Response:\n"""\n${(cachedResponseText || '').slice(0, 1500)}\n"""\n\nNew User Query:\n"""\n${(newQueryText || '').slice(0, 1000)}\n"""`;

  for (const apiKey of keysToTry) {
    if (!apiKey) continue;

    const isGemini = apiKey.startsWith('AIzaSy') || Boolean(process.env.SAASCHECK_ANALYSIS_API_KEY) || Boolean(process.env.GEMINI_API_KEY);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let res;
      if (isGemini) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${apiKey}`;
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemInstruction }] },
            contents: [{ parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.0,
              maxOutputTokens: 500,
              responseMimeType: 'application/json'
            }
          }),
          signal: controller.signal
        });
      } else {
        const isDeepSeek = Boolean(process.env.DEEPSEEK_API_KEY);
        const endpoint = isDeepSeek ? 'https://api.deepseek.com/chat/completions' : 'https://api.openai.com/v1/chat/completions';
        res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: isDeepSeek ? 'deepseek-v4-flash' : 'gpt-4o-mini',
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: userPrompt }
            ],
            response_format: { type: 'json_object' },
            max_tokens: 100,
            temperature: 0.0
          }),
          signal: controller.signal
        });
      }

      clearTimeout(timer);

      if (res.status === 429) {
        continue; // Key rate limited, try next key in pool
      }

      if (res.ok) {
        const data = await res.json();
        let rawText = '';
        if (isGemini) {
          rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        } else {
          rawText = data.choices?.[0]?.message?.content || '';
        }

        const firstBrace = rawText.indexOf('{');
        const lastBrace = rawText.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace !== -1) {
          const parsed = JSON.parse(rawText.slice(firstBrace, lastBrace + 1));
          const isHit = Boolean(parsed.is_cache_hit);
          return {
            isHit,
            latencyMs: Date.now() - startTime,
            reason: parsed.reason || 'Parsed successfully'
          };
        }
      }
    } catch (err) {
      clearTimeout(timer);
    }
  }

  // Fail closed on error/timeout (return false = miss)
  return {
    isHit: false,
    latencyMs: Date.now() - startTime,
    reason: 'Timeout or LLM call failure (fail-closed)'
  };
}

/**
 * Checks semantic vector cache for a request (Tier 2 layer — ONLY run after checkExactCache returns a miss).
 * Three-Band Logic:
 * - Band 1: similarity < 0.75 -> return null (MISS, 0 LLM calls)
 * - Band 2: 0.75 <= similarity < 0.90 -> Borderline hit, verify with fast sidecar LLM judge
 * - Band 3: similarity >= 0.90 -> Direct hit, no judge call required
 * 
 * @param {string} workspaceId
 * @param {string} systemPromptHash
 * @param {string} userQueryText
 * @param {number|Object} [optionsOrThreshold] Numeric threshold for raw legacy mode, or options object
 * @returns {Promise<{ row: Object, similarityScore: number, isBorderline?: boolean, verifiedByJudge?: boolean, judgeLatencyMs?: number }|null>}
 */
export async function checkSemanticCache(workspaceId, systemPromptHash, userQueryText, optionsOrThreshold) {
  if (!workspaceId || !systemPromptHash || !userQueryText) return null;

  const isLegacyNumeric = typeof optionsOrThreshold === 'number';
  const options = isLegacyNumeric ? { numericThreshold: optionsOrThreshold, disableJudge: true } : (optionsOrThreshold || {});
  const startTime = Date.now();

  try {
    // Generate 768-dim query embedding with strict 200ms Promise.race timeout ceiling
    const queryVector = await generateEmbedding(userQueryText, { timeoutMs: 200 });
    const vectorString = `[${queryVector.join(',')}]`;

    // Cosine Similarity = 1 - (embedding <=> query_vector)
    const res = await query(
      `SELECT id, workspace_id, request_hash, system_prompt_hash, provider, model, response_body, token_count_saved, created_at, last_hit_at, hit_count, expires_at,
              (1 - (embedding <=> $1::vector)) AS similarity_score
       FROM public.response_cache
       WHERE workspace_id = $2
         AND system_prompt_hash = $3
         AND embedding IS NOT NULL
         AND expires_at > NOW()
       ORDER BY embedding <=> $1::vector
       LIMIT 1`,
      [vectorString, workspaceId, systemPromptHash]
    );

    if (res.rows.length === 0) {
      return null;
    }

    const row = res.rows[0];
    const similarityScore = parseFloat(row.similarity_score);

    if (isNaN(similarityScore)) {
      return null;
    }

    // 1. Static Numeric Threshold Mode (0.83 Static Threshold — Judge Bypassed)
    if (isLegacyNumeric && options.disableJudge) {
      if (similarityScore < options.numericThreshold) {
        return null;
      }

      query(
        `UPDATE public.response_cache
         SET hit_count = hit_count + 1, last_hit_at = NOW()
         WHERE id = $1`,
        [row.id]
      ).catch(err => {
        console.warn(`[Semantic Cache Hit Update Fail-Open] Row ${row.id}: ${err.message}`);
      });

      return { row, similarityScore, isBorderline: false, verifiedByJudge: false, judgeLatencyMs: 0 };
    }

    // 2. Three-Band Production Logic (Default)
    // Band 1: similarity < 0.75 -> Direct MISS (no LLM call)
    if (similarityScore < 0.75) {
      return null;
    }

    // Band 3: similarity >= 0.90 -> Direct HIT (no LLM judge call)
    if (similarityScore >= 0.90) {
      query(
        `UPDATE public.response_cache
         SET hit_count = hit_count + 1, last_hit_at = NOW()
         WHERE id = $1`,
        [row.id]
      ).catch(err => {
        console.warn(`[Semantic Cache Hit Update Fail-Open] Row ${row.id}: ${err.message}`);
      });

      return {
        row,
        similarityScore,
        isBorderline: false,
        verifiedByJudge: false,
        judgeLatencyMs: 0
      };
    }

    // Band 2: 0.75 <= similarity < 0.90 -> Borderline HIT, verify with sidecar LLM judge
    const cachedResponseText = row.response_body?.choices?.[0]?.message?.content ||
      row.response_body?.candidates?.[0]?.content?.parts?.[0]?.text ||
      row.response_body?.content?.[0]?.text ||
      JSON.stringify(row.response_body);

    const cachedQueryText = row.user_query_text ||
      row.response_body?._user_query ||
      '';

    const judgeResult = await verifyBorderlineCacheHit(cachedQueryText, cachedResponseText, userQueryText, options);

    if (!judgeResult.isHit) {
      // Judge determined response does NOT answer new query -> MISS
      return null;
    }

    // Judge confirmed YES -> HIT
    query(
      `UPDATE public.response_cache
       SET hit_count = hit_count + 1, last_hit_at = NOW()
       WHERE id = $1`,
      [row.id]
    ).catch(err => {
      console.warn(`[Semantic Cache Hit Update Fail-Open] Row ${row.id}: ${err.message}`);
    });

    return {
      row,
      similarityScore,
      isBorderline: true,
      verifiedByJudge: true,
      judgeLatencyMs: judgeResult.latencyMs
    };
  } catch (err) {
    const latencyMs = Date.now() - startTime;
    const isTimeout = /timeout|aborted|exceeded/i.test(err.message || '');
    const is429 = /429|quota/i.test(err.message || '');
    const errorType = isTimeout ? 'TIMEOUT' : (is429 ? 'RATE_LIMIT_429' : 'EMBEDDING_API_ERROR');

    recordSemanticCacheFailure({
      orgId: workspaceId,
      errorType,
      latencyMs,
      reason: err.message
    });

    console.warn(`[Semantic Cache Check Fail-Open] ${err.message}`);
    return null;
  }
}

/**
 * Writes completion response and its 768-dim vector embedding to cache.
 * Idempotent write: ON CONFLICT (workspace_id, request_hash) DO UPDATE SET embedding = EXCLUDED.embedding, expires_at = 24 hours.
 * Sets TTL expires_at to 24 hours from creation/update time.
 * 
 * @param {string} workspaceId
 * @param {Object} requestBody
 * @param {Object} responseBody
 * @param {number} tokenCountSaved
 * @returns {Promise<Object|null>} insertedRow or updatedRow
 */
export async function writeSemanticCache(workspaceId, requestBody, responseBody, tokenCountSaved = 0) {
  if (!workspaceId || !requestBody || !responseBody) return null;

  const responseText = responseBody.choices?.[0]?.message?.content ||
                       responseBody.choices?.[0]?.text ||
                       (typeof responseBody === 'string' ? responseBody : '');
  const pCheck = shouldExcludeFromCacheDueToPersonalization(responseText);
  if (pCheck.excluded) {
    console.log(`[Semantic Cache Write Excluded: Personalization] Workspace ${workspaceId}: ${pCheck.reason}`);
    return null;
  }

  const { requestHash, systemPromptHash, provider, model } = normalizeRequestForCache(requestBody);
  const userQueryText = extractUserQueryText(requestBody);

  try {
    const embeddingVector = await generateEmbedding(userQueryText);
    const vectorString = `[${embeddingVector.join(',')}]`;

    const res = await query(
      `INSERT INTO public.response_cache (
         workspace_id, request_hash, system_prompt_hash, provider, model, response_body, token_count_saved, embedding, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector, NOW() + INTERVAL '24 hours')
       ON CONFLICT (workspace_id, request_hash) DO UPDATE
       SET embedding = EXCLUDED.embedding, expires_at = NOW() + INTERVAL '24 hours', last_hit_at = NOW()
       RETURNING id, workspace_id, request_hash, system_prompt_hash, provider, model, response_body, token_count_saved, created_at, expires_at`,
      [workspaceId, requestHash, systemPromptHash, provider, model, responseBody, tokenCountSaved, vectorString]
    );

    return res.rows[0] || null;
  } catch (err) {
    console.warn(`[Semantic Cache Write Fail-Open] ${err.message}`);
    return null;
  }
}

/**
 * Admin-callable helper: Purges all cached response entries for a specific workspace_id.
 * Allows manual invalidation when workspace pricing, policies, or product details update.
 * 
 * @param {string} workspaceId
 * @returns {Promise<{ deletedCount: number }>}
 */
export async function purgeWorkspaceCache(workspaceId) {
  if (!workspaceId) return { deletedCount: 0 };
  try {
    const res = await query(
      `DELETE FROM public.response_cache WHERE workspace_id = $1`,
      [workspaceId]
    );
    const deletedCount = res.rowCount || 0;
    console.log(`[Response Cache Purged] Workspace ${workspaceId}: Deleted ${deletedCount} rows.`);
    return { deletedCount };
  } catch (err) {
    console.error(`[Response Cache Purge Error] Workspace ${workspaceId}: ${err.message}`);
    throw err;
  }
}
