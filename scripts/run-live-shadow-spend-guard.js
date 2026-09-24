import http from 'http';
import { query } from '../src/config/db.js';
import app from '../src/app.js';
import { loadModelPricing } from '../src/services/modelPricingService.js';

async function main() {
  console.log('===========================================================================');
  console.log('🛡️  RUNAWAY SPEND GUARD (PHASE 2) - LIVE PROXY SHADOW VERIFICATION');
  console.log('===========================================================================\n');

  await loadModelPricing();

  const realOrgId = '710ee5ef-745b-41b4-a177-80dcae7386e9'; // shivamdalal93156's Organisation

  // Fetch real developer key for this org
  const devKeyRes = await query(
    `SELECT dk.api_key, dk.id as dev_key_id, o.name as org_name
     FROM public.developer_keys dk
     JOIN public.organizations o ON o.id = dk.org_id
     WHERE dk.org_id = $1 AND dk.status = 'active'
     LIMIT 1`,
    [realOrgId]
  );

  if (devKeyRes.rows.length === 0) {
    throw new Error('No active developer key found for active org.');
  }

  const apiKey = devKeyRes.rows[0].api_key;
  const orgName = devKeyRes.rows[0].org_name;
  console.log(`Active Org: ${orgName} (${realOrgId})`);
  console.log(`Developer Key: ${apiKey.slice(0, 10)}... (ID: ${devKeyRes.rows[0].dev_key_id})\n`);

  // Mock upstream OpenAI provider fetch
  const originalFetch = global.fetch;
  let mockTokenCount = 50;

  global.fetch = async (url, options) => {
    const urlStr = String(url);
    if (!urlStr.includes('127.0.0.1') && (urlStr.includes('chat/completions') || urlStr.includes('responses') || urlStr.includes('messages') || urlStr.includes('openai.com'))) {
      const body = options?.body ? JSON.parse(options.body) : {};
      const isStream = Boolean(body.stream);

      if (isStream) {
        // Mock SSE streaming response
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            const chunk1 = `data: ${JSON.stringify({
              id: 'chatcmpl-live-mock-1',
              object: 'chat.completion.chunk',
              choices: [{ delta: { content: 'Hello! ' } }]
            })}\n\n`;
            const chunk2 = `data: ${JSON.stringify({
              id: 'chatcmpl-live-mock-1',
              object: 'chat.completion.chunk',
              choices: [{ delta: { content: 'Processing your request successfully.' } }]
            })}\n\n`;
            const chunk3 = `data: ${JSON.stringify({
              id: 'chatcmpl-live-mock-1',
              object: 'chat.completion.chunk',
              choices: [{ delta: {} }],
              usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 }
            })}\n\n`;
            const chunkEnd = 'data: [DONE]\n\n';

            controller.enqueue(encoder.encode(chunk1));
            controller.enqueue(encoder.encode(chunk2));
            controller.enqueue(encoder.encode(chunk3));
            controller.enqueue(encoder.encode(chunkEnd));
            controller.close();
          }
        });

        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' }
        });
      }

      // Non-streaming mock response
      return new Response(JSON.stringify({
        id: 'chatcmpl-live-mock-nonstream',
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: body.model || 'gpt-4o',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Here is the response to your request.' },
          finish_reason: 'stop'
        }],
        usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 }
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    return originalFetch(url, options);
  };

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const proxyBaseUrl = `http://127.0.0.1:${port}`;

  try {
    const runTag = Date.now();

    // -----------------------------------------------------------------------
    // SCENARIO 1: Live First Turn (Fallback Path, No X-Task-ID)
    // -----------------------------------------------------------------------
    console.log('--- SCENARIO 1: First Request (Primary Fallback Path, Streaming) ---');
    const sess1 = `sess_live_${runTag}`;
    const payload1 = {
      model: 'gpt-4o',
      stream: true,
      messages: [
        { role: 'user', content: `Build a production Dockerfile for this Node.js app [Run ${runTag}]` }
      ]
    };

    const res1 = await fetch(`${proxyBaseUrl}/api/proxy/openai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'x-session-id': sess1
      },
      body: JSON.stringify(payload1)
    });

    const taskId1 = res1.headers.get('x-saascheck-shadow-task-id');
    const text1 = await res1.text();
    console.log(`  HTTP Status: ${res1.status}`);
    console.log(`  Header 'X-SaaSCheck-Shadow-Task-ID': ${taskId1}`);
    console.log(`  Stream Chunks Received: ${text1.includes('[DONE]') ? 'Yes (Stream Complete)' : 'No'}\n`);

    // Give asynchronous logRequestAsync a brief moment to commit settlement
    await new Promise(r => setTimeout(r, 600));

    // -----------------------------------------------------------------------
    // SCENARIO 2: Live Second Turn (Prefix Continuation on Same Task)
    // -----------------------------------------------------------------------
    console.log('--- SCENARIO 2: Follow-up Request (Prefix Continuation Across Turns) ---');
    const payload2 = {
      model: 'gpt-4o',
      stream: true,
      messages: [
        { role: 'user', content: `Build a production Dockerfile for this Node.js app [Run ${runTag}]` },
        { role: 'assistant', content: 'Here is your multi-stage Dockerfile...' },
        { role: 'user', content: 'Add non-root user security hardening to the runner stage' }
      ]
    };

    const res2 = await fetch(`${proxyBaseUrl}/api/proxy/openai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'x-session-id': sess1
      },
      body: JSON.stringify(payload2)
    });

    const taskId2 = res2.headers.get('x-saascheck-shadow-task-id');
    await res2.text();
    console.log(`  HTTP Status: ${res2.status}`);
    console.log(`  Header 'X-SaaSCheck-Shadow-Task-ID': ${taskId2}`);
    console.log(`  Correctly Reassembled onto Same Task: ${taskId1 === taskId2 ? 'YES' : 'NO'}\n`);

    await new Promise(r => setTimeout(r, 600));

    // -----------------------------------------------------------------------
    // SCENARIO 3: Live Request with Explicit X-Task-ID Header
    // -----------------------------------------------------------------------
    console.log('--- SCENARIO 3: Explicit X-Task-ID Header (Short-Circuit) ---');
    const explicitTaskKey = `deploy_pipeline_task_${runTag}`;
    const payload3 = {
      model: 'gpt-4o',
      stream: false,
      messages: [
        { role: 'user', content: `Run automated smoke tests before deployment [Run ${runTag}]` }
      ]
    };

    const res3 = await fetch(`${proxyBaseUrl}/api/proxy/openai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'x-session-id': `sess_explicit_${runTag}`,
        'x-task-id': explicitTaskKey
      },
      body: JSON.stringify(payload3)
    });

    const taskId3 = res3.headers.get('x-saascheck-shadow-task-id');
    await res3.json();
    console.log(`  HTTP Status: ${res3.status}`);
    console.log(`  Header 'X-SaaSCheck-Shadow-Task-ID': ${taskId3}`);
    console.log(`  Matches Explicit Header: ${taskId3 === explicitTaskKey ? 'YES' : 'NO'}\n`);

    await new Promise(r => setTimeout(r, 800));

    // -----------------------------------------------------------------------
    // AUDIT DATABASE: TASK_SPEND_LEDGER & SHADOW_SPEND_GUARD_LOG
    // -----------------------------------------------------------------------
    console.log('===========================================================================');
    console.log('REAL DATABASE OBSERVABILITY: ACCUMULATED LEDGER & SHADOW LOG RECORDS');
    console.log('===========================================================================');

    const ledgerRes = await query(
      `SELECT task_id, session_ids, reserved_cost_usd, settled_cost_usd, request_count, updated_at
       FROM public.task_spend_ledger
       WHERE org_id = $1 AND task_id IN ($2, $3)
       ORDER BY created_at ASC`,
      [realOrgId, taskId1, explicitTaskKey]
    );

    console.log('\n1. REAL `task_spend_ledger` RECORDS:');
    console.table(ledgerRes.rows.map(r => ({
      taskId: r.task_id,
      requestCount: r.request_count,
      reservedUsd: `$${Number(r.reserved_cost_usd).toFixed(6)}`,
      settledUsd: `$${Number(r.settled_cost_usd).toFixed(6)}`,
      sessionsCount: r.session_ids.length,
      updatedAt: r.updated_at
    })));

    const shadowLogsRes = await query(
      `SELECT task_id, resolution_method, reserved_cost_usd, settled_cost_usd,
              running_task_spend_usd, applicable_cap_usd, cap_source, would_block, created_at
       FROM public.shadow_spend_guard_log
       WHERE org_id = $1 AND task_id IN ($2, $3)
       ORDER BY created_at ASC`,
      [realOrgId, taskId1, explicitTaskKey]
    );

    console.log('\n2. REAL `shadow_spend_guard_log` RECORDS:');
    console.table(shadowLogsRes.rows.map(r => ({
      taskId: r.task_id,
      method: r.resolution_method,
      reservedUsd: `$${Number(r.reserved_cost_usd).toFixed(4)}`,
      settledUsd: `$${Number(r.settled_cost_usd).toFixed(4)}`,
      runningTotalUsd: `$${Number(r.running_task_spend_usd).toFixed(4)}`,
      cap: `$${Number(r.applicable_cap_usd).toFixed(2)} (${r.cap_source})`,
      wouldBlock: r.would_block
    })));

  } finally {
    global.fetch = originalFetch;
    server.close();
  }

  process.exit(0);
}

main().catch(err => {
  console.error('\n❌ Execution error:', err);
  process.exit(1);
});
