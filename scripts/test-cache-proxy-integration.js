import { randomBytes as randomTestBytes } from 'node:crypto';
process.env.NODE_ENV = 'test';

import http from 'http';

// Load modules dynamically after setting NODE_ENV
const { pool, query } = await import('../src/config/db.js');
const { encrypt } = await import('../src/config/encrypt.js');
const { default: app } = await import('../src/app.js');

const originalFetch = globalThis.fetch;

let upstreamFetchCallCount = 0;
const mockUpstreamResponse = {
  id: 'chatcmpl-test-integration-123',
  object: 'chat.completion',
  created: Math.floor(Date.now() / 1000),
  model: 'gpt-4o',
  choices: [
    {
      index: 0,
      message: {
        role: 'assistant',
        content: 'SaaSCheck proxy caching stores completion responses in Supabase pgvector database for instant low-latency replay.'
      },
      finish_reason: 'stop'
    }
  ],
  usage: {
    prompt_tokens: 25,
    completion_tokens: 30,
    total_tokens: 55
  }
};

// Global fetch wrapper to intercept ONLY upstream completion calls while allowing embedding generation
globalThis.fetch = async (url, options) => {
  const urlStr = String(url);
  
  if (urlStr.includes('api.openai.com') || (urlStr.includes('generativelanguage.googleapis.com') && !urlStr.includes(':embedContent'))) {
    upstreamFetchCallCount++;
    console.log(`[Mock Upstream] Call #${upstreamFetchCallCount} to: ${urlStr.slice(0, 60)}...`);
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => JSON.stringify(mockUpstreamResponse),
      json: async () => mockUpstreamResponse
    };
  }
  
  return originalFetch(url, options);
};

async function runIntegrationTest() {
  console.log('================================================================');
  console.log('STARTING PROXY RESPONSE CACHE INTEGRATION TEST (PIECE 6)');
  console.log('================================================================\n');

  // 1. Start HTTP Server
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  console.log(`[Test Setup] Live test server listening on port ${port}`);

  let orgId = '';
  let developerKeyId = '';
  let proxyRouteId = '';
  let createdWorkspaceRow = false;
  const testDevKey = 'sk-sc-dev-' + randomTestBytes(16).toString('hex');

  try {
    // 2. Resolve Target Organization Workspace
    const orgRes = await query(`SELECT id FROM public.organizations WHERE cache_eligible = true LIMIT 1`);
    if (orgRes.rows.length === 0) {
      throw new Error('No cache-eligible organization found in database');
    }
    orgId = orgRes.rows[0].id;
    console.log(`[Test Setup] Target Organization ${orgId} is cache_eligible = true`);

    // 3. Create Test Proxy Route & Developer Key
    const encKey = encrypt('sk-test-mock-upstream-key');
    const routeRes = await query(
      `INSERT INTO public.proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [orgId, 'Cache Integration Route', 'https://api.openai.com/v1', encKey, 'openai-compatible']
    );
    proxyRouteId = routeRes.rows[0].id;

    // Get a valid user ID for developer_keys
    const userRes = await query(`SELECT id FROM auth.users LIMIT 1`);
    const userId = userRes.rows[0]?.id || orgId;

    const devKeyRes = await query(
      `INSERT INTO public.developer_keys (org_id, user_id, proxy_route_id, api_key, key_label, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [orgId, userId, proxyRouteId, testDevKey, 'Cache Integration Key', 'active']
    );
    developerKeyId = devKeyRes.rows[0].id;
    console.log(`[Test Setup] Created developer key ${developerKeyId}`);

    // Clear pre-existing cache entries for this workspace
    await query(`DELETE FROM public.response_cache WHERE workspace_id = $1`, [orgId]);

    const reqPayload = {
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: 'You are SaaSCheck technical support assistant.' },
        { role: 'user', content: 'What is the exact process for generating a billing report export?' }
      ],
      temperature: 0.7
    };

    // ----------------------------------------------------------------
    // TEST 1: FIRST CALL (Cache Miss -> Upstream Fetch -> Cache Write)
    // ----------------------------------------------------------------
    console.log('\n--- CALL 1: First Proxy Request (Expect Upstream Call) ---');
    upstreamFetchCallCount = 0;

    const res1 = await fetch(`http://127.0.0.1:${port}/api/proxy/openai-compatible/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${testDevKey}`
      },
      body: JSON.stringify(reqPayload)
    });

    const status1 = res1.status;
    const text1 = await res1.text();
    let body1 = {};
    try { body1 = JSON.parse(text1); } catch (e) { body1 = { rawHtml: text1 }; }

    const cacheHitHeader1 = res1.headers.get('x-saascheck-cache-hit');

    console.log(`Call 1 Status: ${status1}`);
    console.log(`Call 1 Cache Hit Header: ${cacheHitHeader1 || 'none (miss)'}`);
    console.log(`Call 1 Upstream Calls Made: ${upstreamFetchCallCount}`);

    if (status1 !== 200) {
      console.error('Call 1 Response Body:', text1);
      throw new Error(`Call 1 failed with status ${status1}: ${text1.slice(0, 200)}`);
    }
    if (upstreamFetchCallCount !== 1) {
      throw new Error(`Expected exactly 1 upstream call on Call 1, but got ${upstreamFetchCallCount}`);
    }

    // Wait 2500ms for async response cache write (including embedding generation) to complete
    await new Promise((r) => setTimeout(r, 2500));

    // Verify row was written to response_cache
    const cacheRows = await query(`SELECT id, request_hash, hit_count FROM public.response_cache WHERE workspace_id = $1`, [orgId]);
    console.log(`[Cache DB Check] response_cache entries for workspace: ${cacheRows.rows.length}`);
    if (cacheRows.rows.length === 0) {
      throw new Error('Failed to write response_cache row after Call 1');
    }

    // ----------------------------------------------------------------
    // TEST 2: SECOND CALL (Cache Hit -> 0 Upstream Calls -> Served from Cache)
    // ----------------------------------------------------------------
    console.log('\n--- CALL 2: Second Proxy Request (Identical Payload -> Expect Cache Hit) ---');
    const upstreamCallsBefore2 = upstreamFetchCallCount;

    const res2 = await fetch(`http://127.0.0.1:${port}/api/proxy/openai-compatible/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${testDevKey}`
      },
      body: JSON.stringify(reqPayload)
    });

    const status2 = res2.status;
    const body2 = await res2.json();
    const cacheHitHeader2 = res2.headers.get('x-saascheck-cache-hit');
    const newUpstreamCalls2 = upstreamFetchCallCount - upstreamCallsBefore2;

    console.log(`Call 2 Status: ${status2}`);
    console.log(`Call 2 Cache Hit Header: ${cacheHitHeader2}`);
    console.log(`Call 2 Upstream Calls Made: ${newUpstreamCalls2} (Total Upstream: ${upstreamFetchCallCount})`);
    console.log(`Call 2 Content: "${body2.choices?.[0]?.message?.content?.slice(0, 60)}..."`);

    if (status2 !== 200) {
      throw new Error(`Call 2 failed with status ${status2}`);
    }
    if (cacheHitHeader2 !== 'exact') {
      throw new Error(`Expected x-saascheck-cache-hit header 'exact', got '${cacheHitHeader2}'`);
    }
    if (newUpstreamCalls2 !== 0) {
      throw new Error(`CRITICAL FAIL: Call 2 made ${newUpstreamCalls2} upstream calls! Expected 0 upstream calls.`);
    }

    // Compare content equality between Call 1 and Call 2
    const content1 = body1.choices[0].message.content;
    const content2 = body2.choices[0].message.content;
    if (content1 !== content2) {
      throw new Error(`Content mismatch! Call 1: "${content1}" vs Call 2: "${content2}"`);
    }
    console.log('✅ Content verification passed: Call 1 and Call 2 returned identical content.');

    // ----------------------------------------------------------------
    // TEST 3: THIRD CALL (Streaming Cache Hit -> SSE output from cache)
    // ----------------------------------------------------------------
    console.log('\n--- CALL 3: Third Proxy Request (Stream: true -> Expect Streaming Cache Hit) ---');
    const streamPayload = { ...reqPayload, stream: true };
    const upstreamCallsBefore3 = upstreamFetchCallCount;

    const res3 = await fetch(`http://127.0.0.1:${port}/api/proxy/openai-compatible/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${testDevKey}`
      },
      body: JSON.stringify(streamPayload)
    });

    const status3 = res3.status;
    const sseText3 = await res3.text();
    const cacheHitHeader3 = res3.headers.get('x-saascheck-cache-hit');
    const newUpstreamCalls3 = upstreamFetchCallCount - upstreamCallsBefore3;

    console.log(`Call 3 Status: ${status3}`);
    console.log(`Call 3 Cache Hit Header: ${cacheHitHeader3}`);
    console.log(`Call 3 Upstream Calls Made: ${newUpstreamCalls3}`);
    console.log(`Call 3 SSE Text Preview:\n${sseText3.slice(0, 200)}...`);

    if (status3 !== 200) {
      throw new Error(`Call 3 failed with status ${status3}`);
    }
    if (cacheHitHeader3 !== 'exact') {
      throw new Error(`Expected x-saascheck-cache-hit header 'exact', got '${cacheHitHeader3}'`);
    }
    if (newUpstreamCalls3 !== 0) {
      throw new Error(`CRITICAL FAIL: Call 3 made ${newUpstreamCalls3} upstream calls! Expected 0.`);
    }
    if (!sseText3.includes('data: ') || !sseText3.includes('[DONE]')) {
      throw new Error('Call 3 failed to return valid SSE stream format.');
    }
    console.log('✅ Streaming verification passed: Cache hit delivered valid SSE stream with 0 upstream calls.');

    // ----------------------------------------------------------------
    // TEST 4: FOURTH CALL (Paraphrased Request -> Expect Semantic Cache Hit)
    // ----------------------------------------------------------------
    console.log('\n--- CALL 4: Fourth Proxy Request (Paraphrased Query -> Expect Semantic Cache Hit) ---');
    const paraphrasedPayload = {
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: 'You are SaaSCheck technical support assistant.' },
        { role: 'user', content: 'How can I generate and export a billing report for our account?' }
      ],
      temperature: 0.7
    };

    const upstreamCallsBefore4 = upstreamFetchCallCount;

    const res4 = await fetch(`http://127.0.0.1:${port}/api/proxy/openai-compatible/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${testDevKey}`
      },
      body: JSON.stringify(paraphrasedPayload)
    });

    const status4 = res4.status;
    const body4 = await res4.json();
    const cacheHitHeader4 = res4.headers.get('x-saascheck-cache-hit');
    const simScore4 = res4.headers.get('x-saascheck-cache-similarity');
    const newUpstreamCalls4 = upstreamFetchCallCount - upstreamCallsBefore4;

    console.log(`Call 4 Status: ${status4}`);
    console.log(`Call 4 Cache Hit Header: ${cacheHitHeader4}`);
    console.log(`Call 4 Similarity Score Header: ${simScore4 || 'n/a'}`);
    console.log(`Call 4 Upstream Calls Made: ${newUpstreamCalls4} (Total Upstream: ${upstreamFetchCallCount})`);
    console.log(`Call 4 Content: "${body4.choices?.[0]?.message?.content?.slice(0, 60)}..."`);

    if (status4 !== 200) {
      throw new Error(`Call 4 failed with status ${status4}`);
    }
    if (cacheHitHeader4 !== 'semantic') {
      throw new Error(`Expected x-saascheck-cache-hit header 'semantic', got '${cacheHitHeader4}'`);
    }
    if (newUpstreamCalls4 !== 0) {
      throw new Error(`CRITICAL FAIL: Call 4 made ${newUpstreamCalls4} upstream calls! Expected 0.`);
    }

    const content4 = body4.choices[0].message.content;
    if (content4 !== content1) {
      throw new Error(`Content mismatch on Call 4! Call 1: "${content1}" vs Call 4: "${content4}"`);
    }
    console.log(`✅ Semantic Cache Hit verification passed! Similarity: ${simScore4}, 0 upstream calls made.`);

    console.log('\n================================================================');
    console.log('PROXIED CACHE INTEGRATION TEST PASSED SUCCESSFULLY!');
    console.log('================================================================\n');

  } finally {
    // Teardown / Cleanup
    console.log('[Test Teardown] Cleaning up test records and restoring workspace flags...');
    if (developerKeyId) {
      await query(`DELETE FROM public.developer_keys WHERE id = $1`, [developerKeyId]);
    }
    if (proxyRouteId) {
      await query(`DELETE FROM public.proxy_routes WHERE id = $1`, [proxyRouteId]);
    }
    if (orgId) {
      await query(`DELETE FROM public.response_cache WHERE workspace_id = $1`, [orgId]);
      console.log(`[Test Teardown] Cleaned up test response_cache entries for org ${orgId}.`);
    }
    server.close();
  }
}

runIntegrationTest()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\n❌ INTEGRATION TEST FAILED:', err.message);
    console.error(err.stack);
    process.exit(1);
  });
