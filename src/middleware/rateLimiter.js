/**
 * High-Performance "Noisy Neighbor" Sliding-Window Rate Limiter
 * 
 * Invariants:
 * 1. Pre-Request Gate: Fast in-memory evaluation (<1ms overhead) based on req.keyData.org_id.
 * 2. Strict Thresholds: 60 requests/minute and 50,000 streaming tokens/minute sliding window.
 * 3. Zero synchronous token estimation in pre-gate (no tiktoken/token-counting in critical path).
 * 4. Post-Stream Accounting: Deducts actual native provider token metadata asynchronously after response finishes.
 * 5. Memory-Safe: Self-cleaning LRU / expiration eviction prevents memory inflation.
 */

const MAX_REQUESTS_PER_MINUTE = 60;
const MAX_TOKENS_PER_MINUTE = 50000;
const SLIDING_WINDOW_MS = 60 * 1000; // 60 seconds
const MAX_TRACKED_ORGS = 10000; // Eviction threshold
const CLEANUP_INTERVAL_MS = 60 * 1000; // Periodic cleanup every 1 minute

// In-memory store: Map<orgId, { requestTimestamps: number[], tokenRecords: { ts: number, tokens: number }[], lastActive: number }>
const rateLimitStore = new Map();

/**
 * Periodically evicts stale org records older than the sliding window.
 */
function cleanStaleEntries() {
  const cutoff = Date.now() - SLIDING_WINDOW_MS;
  for (const [orgId, data] of rateLimitStore.entries()) {
    data.requestTimestamps = data.requestTimestamps.filter(ts => ts > cutoff);
    data.tokenRecords = data.tokenRecords.filter(rec => rec.ts > cutoff);
    if (data.requestTimestamps.length === 0 && data.tokenRecords.length === 0 && data.lastActive < cutoff) {
      rateLimitStore.delete(orgId);
    }
  }

  // LRU fallback eviction if store exceeds capacity
  if (rateLimitStore.size > MAX_TRACKED_ORGS) {
    const entries = Array.from(rateLimitStore.entries())
      .sort((a, b) => a[1].lastActive - b[1].lastActive);
    const toRemove = entries.slice(0, entries.length - MAX_TRACKED_ORGS);
    for (const [orgId] of toRemove) {
      rateLimitStore.delete(orgId);
    }
  }
}

// Background cleanup timer
const cleanupTimer = setInterval(cleanStaleEntries, CLEANUP_INTERVAL_MS);
if (cleanupTimer.unref) cleanupTimer.unref();

/**
 * Gets or initializes bucket for an org.
 */
function getOrgBucket(orgId) {
  let bucket = rateLimitStore.get(orgId);
  if (!bucket) {
    bucket = {
      requestTimestamps: [],
      tokenRecords: [],
      lastActive: Date.now()
    };
    rateLimitStore.set(orgId, bucket);
  }
  bucket.lastActive = Date.now();
  return bucket;
}

/**
 * Evaluates whether an organization is within its sliding-window rate limits.
 * Pre-request gate runs in <1ms without token calculation.
 * 
 * @param {string} orgId Organization UUID
 * @param {Object} [options] Custom overrides for testing
 * @returns {{ allowed: boolean, remainingRequests: number, remainingTokens: number, retryAfterSeconds: number, reason?: string }}
 */
export function checkOrgRateLimit(orgId, options = {}) {
  if (!orgId) {
    return { allowed: true, remainingRequests: MAX_REQUESTS_PER_MINUTE, remainingTokens: MAX_TOKENS_PER_MINUTE, retryAfterSeconds: 0 };
  }

  const now = Date.now();
  const cutoff = now - SLIDING_WINDOW_MS;
  const maxRequests = options.maxRequests || MAX_REQUESTS_PER_MINUTE;
  const maxTokens = options.maxTokens || MAX_TOKENS_PER_MINUTE;

  const bucket = getOrgBucket(orgId);

  // Filter timestamps in sliding window
  bucket.requestTimestamps = bucket.requestTimestamps.filter(ts => ts > cutoff);
  bucket.tokenRecords = bucket.tokenRecords.filter(rec => rec.ts > cutoff);

  const requestCount = bucket.requestTimestamps.length;
  const currentTokens = bucket.tokenRecords.reduce((sum, rec) => sum + rec.tokens, 0);

  // 1. Request burst limit check (60 req/min)
  if (requestCount >= maxRequests) {
    const oldestReq = bucket.requestTimestamps[0] || now;
    const retryAfter = Math.max(1, Math.ceil((oldestReq + SLIDING_WINDOW_MS - now) / 1000));
    return {
      allowed: false,
      remainingRequests: 0,
      remainingTokens: Math.max(0, maxTokens - currentTokens),
      retryAfterSeconds: retryAfter,
      reason: `Organization exceeded request burst limit (${requestCount}/${maxRequests} requests per minute)`
    };
  }

  // 2. Token consumption rate limit check (50,000 tokens/min)
  if (currentTokens >= maxTokens) {
    const oldestToken = bucket.tokenRecords[0]?.ts || now;
    const retryAfter = Math.max(1, Math.ceil((oldestToken + SLIDING_WINDOW_MS - now) / 1000));
    return {
      allowed: false,
      remainingRequests: maxRequests - requestCount,
      remainingTokens: 0,
      retryAfterSeconds: retryAfter,
      reason: `Organization exceeded streaming token limit (${currentTokens}/${maxTokens} tokens per minute)`
    };
  }

  // Record this request timestamp into the bucket
  bucket.requestTimestamps.push(now);

  return {
    allowed: true,
    remainingRequests: maxRequests - requestCount - 1,
    remainingTokens: Math.max(0, maxTokens - currentTokens),
    retryAfterSeconds: 0
  };
}

/**
 * Post-Stream Accounting: Records actual provider-returned native token usage metadata.
 * Called asynchronously when response stream or completion finishes.
 * 
 * @param {string} orgId
 * @param {number} totalTokens Native token count returned by provider
 */
export function recordActualTokenUsage(orgId, totalTokens) {
  if (!orgId || typeof totalTokens !== 'number' || totalTokens <= 0) return;

  const bucket = getOrgBucket(orgId);
  const now = Date.now();
  const cutoff = now - SLIDING_WINDOW_MS;

  bucket.tokenRecords = bucket.tokenRecords.filter(rec => rec.ts > cutoff);
  bucket.tokenRecords.push({ ts: now, tokens: Math.round(totalTokens) });
}

/**
 * Express middleware for pre-request noisy neighbor isolation.
 * Runs in <5ms. Uses req.keyData.org_id for tenant identification.
 */
export function rateLimiterMiddleware(req, res, next) {
  const orgId = req.keyData?.org_id;
  if (!orgId) {
    return next();
  }

  const result = checkOrgRateLimit(orgId);

  res.setHeader('X-RateLimit-Limit-Requests', String(MAX_REQUESTS_PER_MINUTE));
  res.setHeader('X-RateLimit-Remaining-Requests', String(result.remainingRequests));
  res.setHeader('X-RateLimit-Limit-Tokens', String(MAX_TOKENS_PER_MINUTE));
  res.setHeader('X-RateLimit-Remaining-Tokens', String(result.remainingTokens));

  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
    return res.status(429).json({
      error: {
        message: `Too Many Requests: ${result.reason}. Please back off and retry.`,
        type: 'rate_limit_exceeded',
        code: 429,
        retry_after_seconds: result.retryAfterSeconds
      }
    });
  }

  // Hook into response finish to record tokens if available on res.locals
  res.on('finish', () => {
    if (res.locals?.actualTokenUsage && typeof res.locals.actualTokenUsage === 'number') {
      recordActualTokenUsage(orgId, res.locals.actualTokenUsage);
    }
  });

  next();
}

/**
 * Resets all in-memory rate limits (primarily for unit test suites).
 */
export function resetOrgRateLimits() {
  rateLimitStore.clear();
}

/**
 * Returns current snapshot of rate limit bucket for an org (for testing & diagnostics).
 */
export function getOrgRateLimitState(orgId) {
  const bucket = rateLimitStore.get(orgId);
  if (!bucket) return null;
  const now = Date.now();
  const cutoff = now - SLIDING_WINDOW_MS;
  const validRequests = bucket.requestTimestamps.filter(ts => ts > cutoff);
  const validTokens = bucket.tokenRecords.filter(rec => rec.ts > cutoff);
  return {
    requestCount: validRequests.length,
    tokenCount: validTokens.reduce((sum, rec) => sum + rec.tokens, 0),
    lastActive: bucket.lastActive
  };
}
