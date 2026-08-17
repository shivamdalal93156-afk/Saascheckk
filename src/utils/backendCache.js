import crypto from 'crypto';

const instanceId = crypto.randomUUID();
console.log(`[Cache Boot] Instance ID: ${instanceId}`);

const cacheStore = {};
let simulateCacheFailure = false;

/**
 * Toggle cache failure simulation for testing fail-safe DB fallbacks (Test 6c).
 */
export function setSimulateCacheFailure(shouldFail) {
  simulateCacheFailure = Boolean(shouldFail);
  console.log(`[Cache Debug] setSimulateCacheFailure set to: ${simulateCacheFailure}`);
}

/**
 * Get cached database query data.
 * @param {string} key Unique key, e.g. "org_id:endpoint"
 * @param {number} ttlMs Time to live in milliseconds (default 15 seconds)
 */
export function getCachedData(key, ttlMs = 15000) {
  if (simulateCacheFailure) {
    throw new Error('SIMULATED_CACHE_UNREACHABLE_ERROR');
  }

  const cached = cacheStore[key];
  if (cached && (Date.now() - cached.timestamp < ttlMs)) {
    console.log(`[Cache Hit] Instance: ${instanceId}, Key: ${key}`);
    return cached.data;
  }
  console.log(`[Cache Miss] Instance: ${instanceId}, Key: ${key}`);
  return null;
}

/**
 * Set data to cache.
 * @param {string} key Unique key, e.g. "org_id:endpoint"
 * @param {any} data Data payload to store
 */
export function setCachedData(key, data) {
  console.log(`[Cache Set] Instance: ${instanceId}, Key: ${key}`);
  cacheStore[key] = {
    data,
    timestamp: Date.now()
  };
}

/**
 * Clear cached data for key.
 * @param {string} key
 */
export function clearCache(key) {
  if (key) {
    delete cacheStore[key];
  }
}

/**
 * Invalidate all cache entries matching an orgId.
 * @param {string} orgId 
 */
export function invalidateOrgCache(orgId) {
  if (!orgId) return;
  const prefix = `${orgId}:`;
  for (const key in cacheStore) {
    if (key.startsWith(prefix) || key.startsWith(`org_budget_blocked:${orgId}`)) {
      delete cacheStore[key];
    }
  }
}

// Developer Key Auth Cache Helpers (60s Default TTL)
export function getDevKeyAuthCached(virtualKey, ttlMs = 60000) {
  return getCachedData(`dev_key_auth:${virtualKey}`, ttlMs);
}

export function setDevKeyAuthCached(virtualKey, data) {
  setCachedData(`dev_key_auth:${virtualKey}`, data);
}

export function invalidateDevKeyCache(virtualKey) {
  if (virtualKey) {
    console.log(`[Cache Invalidate DevKey] Key: dev_key_auth:${virtualKey}`);
    delete cacheStore[`dev_key_auth:${virtualKey}`];
  }
}

// Org Budget Blocked Status Cache Helpers (30s Default TTL)
export function getOrgBudgetBlockedCached(orgId, ttlMs = 30000) {
  return getCachedData(`org_budget_blocked:${orgId}`, ttlMs);
}

export function setOrgBudgetBlockedCached(orgId, isBlocked) {
  setCachedData(`org_budget_blocked:${orgId}`, Boolean(isBlocked));
}

export function invalidateOrgBudgetCache(orgId) {
  if (orgId) {
    console.log(`[Cache Invalidate Budget] Key: org_budget_blocked:${orgId}`);
    delete cacheStore[`org_budget_blocked:${orgId}`];
  }
}

// Model Benchmark Scores Cache Helpers (60s Default TTL)
export function getBenchmarkScoresCached(ttlMs = 60000) {
  return getCachedData('model_benchmark_scores_all', ttlMs);
}

export function setBenchmarkScoresCached(data) {
  setCachedData('model_benchmark_scores_all', data);
}

export function invalidateBenchmarkScoresCache() {
  console.log('[Cache Invalidate Benchmark Scores] Key: model_benchmark_scores_all');
  delete cacheStore['model_benchmark_scores_all'];
}

// Session Usage Cache Helpers (30-min Default TTL)
export function getSessionUsageCached(sessionId, ttlMs = 1800000) {
  if (!sessionId) return null;
  return getCachedData(`session_usage:${sessionId}`, ttlMs);
}

export function setSessionUsageCached(sessionId, data) {
  if (!sessionId) return;
  setCachedData(`session_usage:${sessionId}`, data);
}

export function invalidateSessionUsageCache(sessionId) {
  if (sessionId) {
    console.log(`[Cache Invalidate Session Usage] Key: session_usage:${sessionId}`);
    delete cacheStore[`session_usage:${sessionId}`];
  }
}

/**
 * Two-tier Session Usage Resolver:
 * Tier 1: In-memory cache hit (< 0.1ms)
 * Tier 2: Bounded PostgreSQL fallback via idx_prompt_logs_session_created index (max timeoutMs, default 75ms)
 * Returns { status: 'HIT' | 'DB_FALLBACK' | 'BRAND_NEW_SESSION' | 'TIMEOUT' | 'ERROR', ...data }
 */
export async function getSessionUsageWithTimeout(sessionId, timeoutMs = 75) {
  if (!sessionId) {
    return { status: 'BRAND_NEW_SESSION', lastModel: null, lastInputTokens: 0, lastCacheReadTokens: 0, lastOutputTokens: 0 };
  }

  // Tier 1: Check in-memory cache first
  try {
    const cached = getSessionUsageCached(sessionId);
    if (cached) {
      return { status: 'HIT', ...cached };
    }
  } catch (err) {
    // In-memory cache failure, continue to Tier 2 DB fallback
  }

  // Tier 2: Bounded DB Query Fallback using idx_prompt_logs_session_created
  let timer = null;
  const timeoutPromise = new Promise(resolve => {
    timer = setTimeout(() => resolve({ status: 'TIMEOUT' }), timeoutMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });

  const queryPromise = (async () => {
    try {
      const { query } = await import('../config/db.js');
      const res = await query(
        `SELECT model, provider, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens
         FROM public.prompt_logs
         WHERE session_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [sessionId]
      );

      if (res && res.rows && res.rows.length > 0) {
        const row = res.rows[0];
        const data = {
          lastModel: row.model,
          lastProvider: row.provider,
          lastInputTokens: parseInt(row.input_tokens || 0, 10),
          lastCacheReadTokens: parseInt(row.cache_read_tokens || 0, 10),
          lastOutputTokens: parseInt(row.output_tokens || 0, 10),
          lastCacheCreationTokens: parseInt(row.cache_creation_tokens || 0, 10)
        };
        // Populate Tier 1 in-memory cache for future turns in this instance
        setSessionUsageCached(sessionId, data);
        return { status: 'DB_FALLBACK', ...data };
      }

      return {
        status: 'BRAND_NEW_SESSION',
        lastModel: null,
        lastInputTokens: 0,
        lastCacheReadTokens: 0,
        lastOutputTokens: 0
      };
    } catch (err) {
      return { status: 'ERROR', error: err.message };
    }
  })();

  const result = await Promise.race([queryPromise, timeoutPromise]);
  if (timer) clearTimeout(timer);
  return result;
}
