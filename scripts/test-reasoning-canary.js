import express from 'express';
import http from 'http';
import { query } from '../src/config/db.js';
import { encrypt } from '../src/config/encrypt.js';
import app from '../src/app.js';
import {
  isCanaryReasoningEligible,
  registerCanaryEvent,
  checkCanaryQualityFeedback,
  resetCanaryTracker,
  getCanaryTrackerSize
} from '../src/services/reasoningEffortOptimizer.js';

async function runCanaryTestSuite() {
  console.log('================================================================');
  console.log('REASONING-EFFORT OPTIMIZER 5% CANARY & 120S FEEDBACK TEST SUITE');
  console.log('================================================================\n');

  resetCanaryTracker();

  // ----------------------------------------------------------------
  // TEST 1: 5% Statistical & Category Partitioning Validation
  // ----------------------------------------------------------------
  console.log('[TEST 1: Category Gate & 5% Statistical Canary Partitioning]');
  
  // Coding tasks must NEVER be canary-routed (0% selection)
  let codingCanaryCount = 0;
  for (let i = 0; i < 200; i++) {
    if (isCanaryReasoningEligible({ taskCategory: 'coding', sessionId: `session-coding-${i}` })) {
      codingCanaryCount++;
    }
  }
  console.log(`Coding Category Canary Count (200 trials): ${codingCanaryCount} (Expected: 0)`);
  if (codingCanaryCount !== 0) {
    throw new Error('Coding task category was erroneously selected for canary routing!');
  }

  // General tasks must produce exactly ~5% selection
  let generalCanaryCount = 0;
  const totalTrials = 1000;
  for (let i = 0; i < totalTrials; i++) {
    if (isCanaryReasoningEligible({ taskCategory: 'general', sessionId: `session-general-${i}` })) {
      generalCanaryCount++;
    }
  }
  const canaryRatio = generalCanaryCount / totalTrials;
  console.log(`General Category Canary Count (${totalTrials} trials): ${generalCanaryCount} (${(canaryRatio * 100).toFixed(1)}%) (Expected: ~5.0%)`);
  if (canaryRatio < 0.03 || canaryRatio > 0.08) {
    throw new Error(`Canary ratio outside expected 5% range (3%-8%): ${canaryRatio}`);
  }
  console.log('✅ TEST 1 PASSED: Category exclusion and 5% statistical distribution verified.\n');

  // ----------------------------------------------------------------
  // TEST 2: Composite Key Isolation (org_id + developer_key_id + client_ip)
  // ----------------------------------------------------------------
  console.log('[TEST 2: Composite Signature Isolation Invariant]');
  resetCanaryTracker();

  const orgA = '11111111-1111-1111-1111-111111111111';
  const orgB = '22222222-2222-2222-2222-222222222222';
  const keyA = 'key-aaaa-1111';
  const keyB = 'key-bbbb-2222';
  const ipA = '192.168.1.50';
  const ipB = '192.168.1.51';

  registerCanaryEvent({
    orgId: orgA,
    developerKeyId: keyA,
    clientIp: ipA,
    promptText: 'Explain the difference between SQL and NoSQL in simple terms.',
    decision: { reasonCode: 'trivial_complexity_downgraded' },
    sessionId: 'session-isolation-test-1'
  });

  console.log(`Active Canary Trackers: ${getCanaryTrackerSize()}`);

  // Test Org B with identical prompt -> Must NOT trigger degradation on Org A
  const orgBCheck = checkCanaryQualityFeedback({
    orgId: orgB,
    developerKeyId: keyB,
    clientIp: ipB,
    promptText: 'Explain the difference between SQL and NoSQL in simple terms.'
  });
  console.log('Cross-tenant Org B feedback check:', orgBCheck);
  if (orgBCheck !== null) {
    throw new Error('Tenant isolation violated! Org B triggered degradation on Org A tracking event.');
  }

  // Test Org A with matching prompt retry -> Must detect rapid retry degradation
  const orgACheck = checkCanaryQualityFeedback({
    orgId: orgA,
    developerKeyId: keyA,
    clientIp: ipA,
    promptText: 'Explain the difference between SQL and NoSQL in simple terms.'
  });
  console.log('Org A rapid retry feedback check:', orgACheck);
  if (!orgACheck || !orgACheck.isDegradation || orgACheck.failureReason !== 'rapid_context_retry_loop') {
    throw new Error('Failed to detect rapid context retry degradation on matching composite signature!');
  }
  console.log('✅ TEST 2 PASSED: Composite signature isolation prevented cross-tenant leakage and detected rapid retry.\n');

  // ----------------------------------------------------------------
  // TEST 3: End-to-End Proxy Canary Route & Verification Header
  // ----------------------------------------------------------------
  console.log('[TEST 3: End-to-End Canary Proxy Route & Verification Header]');
  let server;
  let port;
  let testDevKey = `sk-sc-dev-canary-${Date.now()}`;
  let testOrgId;
  let testRouteId;
  let testDevKeyId;

  await query(`DELETE FROM public.shadow_reasoning_effort_log WHERE developer_key_id IN (SELECT id FROM public.developer_keys WHERE api_key LIKE 'sk-sc-dev-canary-%' OR api_key = 'sk-sc-dev-canary-test-key-55555')`);
  await query(`DELETE FROM public.prompt_logs WHERE developer_key_id IN (SELECT id FROM public.developer_keys WHERE api_key LIKE 'sk-sc-dev-canary-%' OR api_key = 'sk-sc-dev-canary-test-key-55555')`);
  await query(`DELETE FROM public.developer_keys WHERE api_key LIKE 'sk-sc-dev-canary-%' OR api_key = 'sk-sc-dev-canary-test-key-55555'`);

  const originalGlobalFetch = global.fetch;
  let capturedUpstreamBody = null;

  global.fetch = async (url, options) => {
    const urlStr = String(url);
    if (urlStr.includes('api.openai.com')) {
      if (options.body) {
        capturedUpstreamBody = JSON.parse(options.body);
      }
      return new Response(JSON.stringify({
        id: 'chatcmpl-canary-test-123',
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: 'gpt-4o',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Here is an overview of relational databases.' },
          finish_reason: 'stop'
        }],
        usage: { prompt_tokens: 15, completion_tokens: 20, total_tokens: 35 }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return originalGlobalFetch(url, options);
  };

  try {
    server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;

    const orgRes = await query(`SELECT id FROM public.organizations LIMIT 1`);
    testOrgId = orgRes.rows[0].id;

    const encKey = encrypt('sk-test-mock-upstream-key');
    const routeRes = await query(
      `INSERT INTO public.proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [testOrgId, 'Canary Integration Route', 'https://api.openai.com/v1', encKey, 'openai-compatible']
    );
    testRouteId = routeRes.rows[0].id;

    const devKeyRes = await query(
      `INSERT INTO public.developer_keys (org_id, proxy_route_id, api_key, key_label, status)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [testOrgId, testRouteId, testDevKey, 'Canary Test Key', 'active']
    );
    testDevKeyId = devKeyRes.rows[0].id;

    // Send request with high reasoning effort on simple prompt, forcing canary mode via header
    const canaryPayload = {
      model: 'gpt-4o',
      reasoning_effort: 'high',
      messages: [
        { role: 'user', content: 'What is the capital of France?' }
      ]
    };

    const res = await fetch(`http://127.0.0.1:${port}/api/proxy/openai-compatible/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${testDevKey}`,
        'x-saascheck-canary-force': 'true'
      },
      body: JSON.stringify(canaryPayload)
    });

    const responseBody = await res.json();
    const canaryHeader = res.headers.get('x-saascheck-optimized-reasoning');

    console.log(`HTTP Status: ${res.status}`);
    console.log(`X-SaaSCheck-Optimized-Reasoning Header: ${canaryHeader} (Expected: 'true')`);
    console.log(`Upstream Captured reasoning_effort: ${capturedUpstreamBody?.reasoning_effort} (Expected: 'low')`);

    if (res.status !== 200) {
      throw new Error(`Canary proxy request failed with status ${res.status}`);
    }
    if (canaryHeader !== 'true') {
      throw new Error("Missing or invalid 'X-SaaSCheck-Optimized-Reasoning' server verification header!");
    }
    if (capturedUpstreamBody?.reasoning_effort !== 'low') {
      throw new Error(`Upstream reasoning_effort was not downgraded! Got: ${capturedUpstreamBody?.reasoning_effort}`);
    }
    console.log('✅ TEST 3 PASSED: Canary correctly downgraded live payload and injected verification header.\n');

  } finally {
    global.fetch = originalGlobalFetch;
    if (testDevKeyId) {
      await query(`DELETE FROM public.shadow_reasoning_effort_log WHERE developer_key_id = $1`, [testDevKeyId]);
      await query(`DELETE FROM public.prompt_logs WHERE developer_key_id = $1`, [testDevKeyId]);
      await query(`DELETE FROM public.developer_keys WHERE id = $1`, [testDevKeyId]);
    }
    if (testRouteId) {
      await query(`DELETE FROM public.proxy_routes WHERE id = $1`, [testRouteId]);
    }
    if (server) server.close();
  }

  console.log('================================================================');
  console.log('ALL CANARY & QUALITY FEEDBACK TESTS PASSED (100%)!');
  console.log('================================================================\n');
}

runCanaryTestSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ CANARY TEST FAILED:', err.message);
    process.exit(1);
  });
