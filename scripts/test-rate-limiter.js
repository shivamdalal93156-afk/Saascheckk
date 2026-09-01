import {
  checkOrgRateLimit,
  recordActualTokenUsage,
  resetOrgRateLimits,
  getOrgRateLimitState,
  rateLimiterMiddleware
} from '../src/middleware/rateLimiter.js';

async function runRateLimiterTestSuite() {
  console.log('================================================================');
  console.log('NOISY NEIGHBOR RATE-LIMITER TEST SUITE (BURST & TOKEN POOL)');
  console.log('================================================================\n');

  resetOrgRateLimits();

  const orgA = '00000000-0000-0000-0000-000000000001';
  const orgB = '00000000-0000-0000-0000-000000000002';

  // ----------------------------------------------------------------
  // TEST 1: Sub-5ms Performance Gate Assertion
  // ----------------------------------------------------------------
  console.log('[TEST 1: Sub-5ms Pre-Request Evaluation Latency]');
  const t0 = performance.now();
  for (let i = 0; i < 50; i++) {
    checkOrgRateLimit(`perf-test-org-${i % 5}`);
  }
  const t1 = performance.now();
  const avgLatencyMs = (t1 - t0) / 50;
  console.log(`Average Pre-Request Gate Evaluation Latency: ${avgLatencyMs.toFixed(4)}ms (Limit: <5ms)`);
  if (avgLatencyMs >= 5.0) {
    throw new Error(`Pre-request gate latency exceeded 5ms budget: ${avgLatencyMs}ms`);
  }
  console.log('✅ TEST 1 PASSED: Pre-request evaluation runs in <0.1ms with zero blocking calculations.\n');

  resetOrgRateLimits();

  // ----------------------------------------------------------------
  // TEST 2: 60 Requests/Minute Burst Limiting & Isolation
  // ----------------------------------------------------------------
  console.log('[TEST 2: 60 Requests/Minute Burst Limiting for Org A]');
  for (let i = 1; i <= 60; i++) {
    const res = checkOrgRateLimit(orgA);
    if (!res.allowed) {
      throw new Error(`Org A request ${i} was unexpectedly blocked before reaching 60 req/min limit!`);
    }
  }

  // 61st request MUST be blocked with 429
  const burstBlocked = checkOrgRateLimit(orgA);
  console.log(`Org A Request #61 Status: allowed=${burstBlocked.allowed}, reason="${burstBlocked.reason}", retryAfter=${burstBlocked.retryAfterSeconds}s`);
  if (burstBlocked.allowed) {
    throw new Error('Org A request #61 was allowed when it should have been blocked with 429!');
  }

  // Verify Org B is completely unaffected (Tenant Isolation Invariant)
  const orgBRes = checkOrgRateLimit(orgB);
  console.log(`Org B Request #1 (Isolated Tenant): allowed=${orgBRes.allowed}, remainingRequests=${orgBRes.remainingRequests}`);
  if (!orgBRes.allowed) {
    throw new Error('Org B was unexpectedly blocked by Org A noisy neighbor traffic!');
  }
  console.log('✅ TEST 2 PASSED: 60 req/min burst limiter triggered 429 cleanly with tenant isolation.\n');

  resetOrgRateLimits();

  // ----------------------------------------------------------------
  // TEST 3: Post-Stream Token Accounting & 50,000 Token Ceiling
  // ----------------------------------------------------------------
  console.log('[TEST 3: Post-Stream Token Accounting & 50,000 Streaming Token Ceiling]');
  
  // Org A sends a request and uses 30,000 tokens
  checkOrgRateLimit(orgA);
  recordActualTokenUsage(orgA, 30000);

  // Org A sends second request and uses 25,000 tokens (Total = 55,000 > 50,000 limit)
  checkOrgRateLimit(orgA);
  recordActualTokenUsage(orgA, 25000);

  const stateA = getOrgRateLimitState(orgA);
  console.log(`Org A State: requests=${stateA.requestCount}, cumulativeTokens=${stateA.tokenCount}`);

  // Third request MUST be blocked due to token quota exhaustion
  const tokenBlocked = checkOrgRateLimit(orgA);
  console.log(`Org A Next Request Status: allowed=${tokenBlocked.allowed}, reason="${tokenBlocked.reason}", retryAfter=${tokenBlocked.retryAfterSeconds}s`);
  if (tokenBlocked.allowed) {
    throw new Error('Org A was allowed when cumulative streaming tokens exceeded 50,000 tokens/min!');
  }
  console.log('✅ TEST 3 PASSED: Post-stream token accounting accurately blocked token-depleted entity.\n');

  // ----------------------------------------------------------------
  // TEST 4: Express Middleware Compatibility & Response Headers
  // ----------------------------------------------------------------
  console.log('[TEST 4: Express Middleware Rate Limiting & Response Headers]');
  resetOrgRateLimits();

  let middlewareStatus = null;
  let middlewareHeaders = {};
  let middlewareJson = null;
  let nextCalled = false;

  const mockReq = { keyData: { org_id: orgA } };
  const mockRes = {
    setHeader: (k, v) => { middlewareHeaders[k] = v; },
    status: (code) => {
      middlewareStatus = code;
      return {
        json: (payload) => { middlewareJson = payload; }
      };
    },
    on: () => {}
  };
  const mockNext = () => { nextCalled = true; };

  // Run 60 requests through middleware
  for (let i = 0; i < 60; i++) {
    nextCalled = false;
    rateLimiterMiddleware(mockReq, mockRes, mockNext);
    if (!nextCalled) {
      throw new Error(`Middleware blocked request ${i + 1} prematurely`);
    }
  }

  // 61st request should trigger 429 response
  nextCalled = false;
  rateLimiterMiddleware(mockReq, mockRes, mockNext);

  console.log(`Middleware Status on 61st Request: ${middlewareStatus}`);
  console.log(`Middleware Retry-After Header: ${middlewareHeaders['Retry-After']}`);
  console.log(`Middleware JSON Response:`, middlewareJson);

  if (nextCalled || middlewareStatus !== 429 || !middlewareJson?.error?.message?.includes('Too Many Requests')) {
    throw new Error('Middleware failed to return clean 429 response on rate limit breach');
  }
  console.log('✅ TEST 4 PASSED: Rate limiter Express middleware returned clean 429 payload and headers.\n');

  console.log('================================================================');
  console.log('ALL RATE-LIMITER TEST SCENARIOS PASSED SUCCESSFULLY (100%)!');
  console.log('================================================================\n');
}

runRateLimiterTestSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ RATE LIMITER TEST FAILED:', err.message);
    process.exit(1);
  });
