import express from 'express';
import http from 'http';
import { query } from '../src/config/db.js';
import { encrypt } from '../src/config/encrypt.js';
import app from '../src/app.js';

async function runFailOpenTest() {
  console.log('================================================================');
  console.log('EMBEDDING FAILURE & TIMEOUT FAIL-OPEN TEST SUITE');
  console.log('================================================================\n');

  let server;
  let port;
  let orgId;
  let proxyRouteId;
  let developerKeyId;
  let testDevKey = 'REDACTED';

  let mockGeminiBehavior = 'normal'; // 'normal' | '429' | 'hang'

  const originalGlobalFetch = global.fetch;

  global.fetch = async (url, options) => {
    const urlStr = String(url);

    // Mock upstream LLM call
    if (urlStr.includes('api.openai.com')) {
      return new Response(JSON.stringify({
        id: 'chatcmpl-failopen-test-123',
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: 'gpt-4o',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Upstream completion fallback succeeded.' },
          finish_reason: 'stop'
        }],
        usage: { prompt_tokens: 20, completion_tokens: 15, total_tokens: 35 }
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Intercept Gemini Embedding API calls
    if (urlStr.includes('generativelanguage.googleapis.com')) {
      if (mockGeminiBehavior === '429') {
        return new Response(JSON.stringify({
          error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).' }
        }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      if (mockGeminiBehavior === 'hang') {
        // Deliberately delay longer than the 2500ms embedding timeout cap
        await new Promise((r) => setTimeout(r, 4000));
        return new Response(JSON.stringify({
          error: { code: 504, message: 'Gateway Timeout' }
        }), { status: 504 });
      }
    }

    return originalGlobalFetch(url, options);
  };

  try {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;

    const orgRes = await query(`SELECT id FROM public.organizations LIMIT 1`);
    orgId = orgRes.rows[0].id;

    // Setup Test Workspace (cache_eligible = true)
    await query(`UPDATE public.organizations SET cache_eligible = true WHERE id = $1`, [orgId]);

    // Create Test Proxy Route & Developer Key
    const encKey = encrypt('sk-test-mock-upstream-key');
    const routeRes = await query(
      `INSERT INTO public.proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [orgId, 'Fail-Open Integration Route', 'https://api.openai.com/v1', encKey, 'openai-compatible']
    );
    proxyRouteId = routeRes.rows[0].id;

    const userRes = await query(`SELECT id FROM auth.users LIMIT 1`);
    const userId = userRes.rows[0]?.id || orgId;

    const devKeyRes = await query(
      `INSERT INTO public.developer_keys (org_id, user_id, proxy_route_id, api_key, key_label, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [orgId, userId, proxyRouteId, testDevKey, 'Fail-Open Integration Key', 'active']
    );
    developerKeyId = devKeyRes.rows[0].id;

    const requestPayload = {
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: 'You are SaaSCheck customer support assistant.' },
        { role: 'user', content: 'What is the refund policy for annual enterprise plans?' }
      ]
    };

    // ----------------------------------------------------------------
    // SCENARIO 1: Gemini Embedding API returns HTTP 429 (Rate Limit Exceeded)
    // ----------------------------------------------------------------
    console.log('--- SCENARIO 1: Embedding API Returns HTTP 429 Rate-Limit Error ---');
    mockGeminiBehavior = '429';

    const start1 = Date.now();
    const res1 = await fetch(`http://127.0.0.1:${port}/api/proxy/openai-compatible/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${testDevKey}`
      },
      body: JSON.stringify(requestPayload)
    });

    const duration1 = Date.now() - start1;
    const body1 = await res1.json();
    const cacheHitHeader1 = res1.headers.get('x-saascheck-cache-hit');

    console.log(`HTTP Status: ${res1.status} (Expected: 200)`);
    console.log(`Cache Hit Header: ${cacheHitHeader1 || 'none'} (Expected: null or none)`);
    console.log(`Response Content: "${body1.choices?.[0]?.message?.content}"`);
    console.log(`Measured Latency: ${duration1}ms`);

    if (res1.status !== 200) {
      throw new Error(`Scenario 1 failed with status ${res1.status}`);
    }
    if (body1.choices?.[0]?.message?.content !== 'Upstream completion fallback succeeded.') {
      throw new Error('Scenario 1 failed to deliver upstream response fallback.');
    }
    console.log('✅ Scenario 1 Passed: 429 rate-limit error failed open cleanly to upstream completion.\n');

    // ----------------------------------------------------------------
    // SCENARIO 2: Gemini Embedding API hangs (Times out after 2500ms hard cap)
    // ----------------------------------------------------------------
    console.log('--- SCENARIO 2: Embedding API Call Hangs (2500ms Hard Cap Timeout) ---');
    mockGeminiBehavior = 'hang';

    const start2 = Date.now();
    const res2 = await fetch(`http://127.0.0.1:${port}/api/proxy/openai-compatible/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${testDevKey}`
      },
      body: JSON.stringify(requestPayload)
    });

    const duration2 = Date.now() - start2;
    const body2 = await res2.json();
    const cacheHitHeader2 = res2.headers.get('x-saascheck-cache-hit');

    console.log(`HTTP Status: ${res2.status} (Expected: 200)`);
    console.log(`Cache Hit Header: ${cacheHitHeader2 || 'none'} (Expected: null or none)`);
    console.log(`Response Content: "${body2.choices?.[0]?.message?.content}"`);
    console.log(`Measured Latency: ${duration2}ms (Bounded by 2500ms timeout cap)`);

    if (res2.status !== 200) {
      throw new Error(`Scenario 2 failed with status ${res2.status}`);
    }
    if (body2.choices?.[0]?.message?.content !== 'Upstream completion fallback succeeded.') {
      throw new Error('Scenario 2 failed to deliver upstream response fallback.');
    }
    if (duration2 > 3500) {
      throw new Error(`Scenario 2 exceeded latency bound! Took ${duration2}ms`);
    }
    console.log('✅ Scenario 2 Passed: Hanging embedding call timed out within cap and failed open to upstream completion.\n');

    console.log('================================================================');
    console.log('ALL EMBEDDING FAIL-OPEN TEST SCENARIOS PASSED SUCCESSFULLY!');
    console.log('================================================================\n');

  } finally {
    global.fetch = originalGlobalFetch;

    if (developerKeyId) {
      await query(`DELETE FROM public.developer_keys WHERE id = $1`, [developerKeyId]);
    }
    if (proxyRouteId) {
      await query(`DELETE FROM public.proxy_routes WHERE id = $1`, [proxyRouteId]);
    }
    if (orgId) {
      await query(`DELETE FROM public.response_cache WHERE workspace_id = $1`, [orgId]);
    }
    if (server) server.close();
  }
}

runFailOpenTest()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ TEST FAILED:', err.message);
    process.exit(1);
  });
