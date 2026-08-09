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
