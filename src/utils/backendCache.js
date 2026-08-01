import crypto from 'crypto';

const instanceId = crypto.randomUUID();
console.log(`[Cache Boot] Instance ID: ${instanceId}`);

const cacheStore = {};

/**
 * Get cached database query data.
 * @param {string} key Unique key, e.g. "org_id:endpoint"
 * @param {number} ttlMs Time to live in milliseconds (default 15 seconds)
 */
export function getCachedData(key, ttlMs = 15000) {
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
    if (key.startsWith(prefix)) {
      delete cacheStore[key];
    }
  }
}
