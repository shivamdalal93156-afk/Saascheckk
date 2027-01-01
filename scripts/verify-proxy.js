import { randomBytes as randomTestBytes } from 'node:crypto';
process.env.NODE_ENV = 'test';

// Use dynamic imports to ensure process.env.NODE_ENV is set to 'test' BEFORE the modules are loaded and app.listen runs
const { pool, query } = await import('../src/config/db.js');
const { encrypt } = await import('../src/config/encrypt.js');
const { default: app } = await import('../src/app.js');
const { calculateCost } = await import('../src/routes/proxy.js');

const originalFetch = globalThis.fetch;

// Global mock fetch to intercept upstream requests to OpenAI/Anthropic
let mockUpstreamPayload = null;
let mockUpstreamIsStream = false;
let mockUpstreamChunks = [];
let mockUpstreamStatus = 200;

globalThis.fetch = async (url, options) => {
  const urlStr = String(url);
  
  if (urlStr.includes('api.openai.com') || urlStr.includes('api.anthropic.com')) {
    console.log(`[Mock Upstream] Intercepted upstream request to: ${url}`);
    if (mockUpstreamIsStream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          for (const chunk of mockUpstreamChunks) {
            controller.enqueue(encoder.encode(chunk));
          }
          controller.close();
        }
      });
      return {
        ok: true,
        status: mockUpstreamStatus,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: stream
      };
    } else {
      return {
        ok: mockUpstreamStatus >= 200 && mockUpstreamStatus < 300,
        status: mockUpstreamStatus,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify(mockUpstreamPayload),
        json: async () => mockUpstreamPayload
      };
    }
  } else {
    return originalFetch(url, options);
  }
};

async function main() {
  console.log('=== SaaSCheck Phase 2 Proxy Gateway Test Suite ===\n');

  let orgId = '';
  let developerKeyId = '';
  let openaiIntId = '';
  let anthropicIntId = '';
  const testOpenAIKey = 'sk-sc-dev-' + randomTestBytes(16).toString('hex');
  const testAnthropicKey = 'sk-sc-dev-' + randomTestBytes(16).toString('hex');
  let server = null;
  let testPassed = true;

  try {
    // 1. Setup Test Database Baseline
    console.log('Setting up database fixtures (org, integrations, developer keys)...');
    
    const orgRes = await pool.query(
      "INSERT INTO organizations (name) VALUES ('E2E Proxy Test Org') RETURNING id"
    );
    orgId = orgRes.rows[0].id;

    // Encrypted integration keys
    const encryptedOpenAIKey = encrypt('sk-admin-mock-openai-integration-key');
    const encryptedAnthropicKey = encrypt('sk-ant-admin-mock-anthropic-integration-key');

    const openaiIntRes = await pool.query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
       VALUES ($1, 'openai', $2) RETURNING id`,
      [orgId, encryptedOpenAIKey]
    );
    openaiIntId = openaiIntRes.rows[0].id;

    const anthropicIntRes = await pool.query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
       VALUES ($1, 'anthropic', $2) RETURNING id`,
      [orgId, encryptedAnthropicKey]
    );
    anthropicIntId = anthropicIntRes.rows[0].id;

    // Developer Keys
    const devKeyRes1 = await pool.query(
      `INSERT INTO developer_keys (org_id, developer_name, api_key) 
       VALUES ($1, 'Alice', $2) RETURNING id`,
      [orgId, testOpenAIKey]
    );
    developerKeyId = devKeyRes1.rows[0].id;

    const devKeyRes2 = await pool.query(
      `INSERT INTO developer_keys (org_id, developer_name, api_key) 
       VALUES ($1, 'Bob', $2) RETURNING id`,
      [orgId, testAnthropicKey]
    );

    console.log(`Fixtures set up successfully. Org ID: ${orgId}`);

    // Start express server on a random port for integration testing
    const PORT = 5566;
    server = app.listen(PORT);
    const baseUrl = `http://localhost:${PORT}`;

    // ----------------------------------------------------
    // TEST 1: OpenAI Non-Streaming Forwarding & Logging
    // ----------------------------------------------------
    console.log('\n--- Test 1: OpenAI Non-Streaming Request ---');
    mockUpstreamStatus = 200;
    mockUpstreamIsStream = false;
    mockUpstreamPayload = {
      id: 'chatcmpl-123',
      object: 'chat.completion',
      created: 1677652288,
      model: 'gpt-4o',
      usage: {
        prompt_tokens: 15,
        completion_tokens: 25,
        total_tokens: 40
      },
      choices: [{
        message: {
          role: 'assistant',
          content: 'Hello! I am a proxy response.'
        },
        finish_reason: 'stop',
        index: 0
      }]
    };

    const res1 = await fetch(`${baseUrl}/api/proxy/openai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${testOpenAIKey}`,
        'X-Project-Name': 'test-project-alpha'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Say hello.' }],
        stream: false
      })
    });

    if (res1.status !== 200) {
      throw new Error(`Test 1 Failed: Expected status 200, got ${res1.status}`);
    }
    const json1 = await res1.json();
    if (json1.choices[0].message.content !== 'Hello! I am a proxy response.') {
      throw new Error(`Test 1 Failed: Unexpected assistant response content: ${json1.choices[0].message.content}`);
    }
    console.log('[PASS] OpenAI non-streaming endpoint returned correct response');

    // Wait a brief moment for async logging query to finish
    await new Promise(r => setTimeout(r, 200));

    // Verify database log entry
    const logRes1 = await pool.query(
      `SELECT * FROM prompt_logs WHERE developer_key_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [developerKeyId]
    );
    if (logRes1.rows.length === 0) {
      throw new Error('Test 1 Failed: No prompt log entry created in database');
    }
    const log1 = logRes1.rows[0];
    if (log1.model !== 'gpt-4o' || BigInt(log1.input_tokens) !== 15n || BigInt(log1.output_tokens) !== 25n) {
      throw new Error(`Test 1 Failed: Bad database prompt logs mapping: ${JSON.stringify(log1)}`);
    }
    const expectedCost = calculateCost('gpt-4o', 15, 25);
    if (Number(log1.cost_usd) !== expectedCost) {
      throw new Error(`Test 1 Failed: Cost mismatch. Expected ${expectedCost}, got ${log1.cost_usd}`);
    }
    console.log('[PASS] OpenAI prompt log database entry verified (cost, tokens, model mapping)');

    // ----------------------------------------------------
    // TEST 2: OpenAI Streaming Forwarding & Logging
    // ----------------------------------------------------
    console.log('\n--- Test 2: OpenAI Streaming Request ---');
    mockUpstreamIsStream = true;
    mockUpstreamChunks = [
      'data: {"id":"chatcmpl-123","object":"chat.completion.chunk","created":1677652288,"model":"gpt-4o","choices":[{"delta":{"role":"assistant"},"index":0,"finish_reason":null}]}\n\n',
      'data: {"id":"chatcmpl-123","object":"chat.completion.chunk","created":1677652288,"model":"gpt-4o","choices":[{"delta":{"content":"Hi "},"index":0,"finish_reason":null}]}\n\n',
      'data: {"id":"chatcmpl-123","object":"chat.completion.chunk","created":1677652288,"model":"gpt-4o","choices":[{"delta":{"content":"there!"},"index":0,"finish_reason":null}]}\n\n',
      'data: {"id":"chatcmpl-123","object":"chat.completion.chunk","created":1677652288,"model":"gpt-4o","choices":[{"delta":{},"index":0,"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":20,"total_tokens":30}}\n\n',
      'data: [DONE]\n\n'
    ];

    const res2 = await fetch(`${baseUrl}/api/proxy/openai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${testOpenAIKey}`,
        'X-Project-Name': 'test-project-alpha'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Stream message.' }],
        stream: true
      })
    });

    if (res2.status !== 200) {
      throw new Error(`Test 2 Failed: Expected status 200, got ${res2.status}`);
    }

    const reader = res2.body.getReader();
    const decoder = new TextDecoder();
    let accumulatedText = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      accumulatedText += decoder.decode(value);
    }

    if (!accumulatedText.includes('Hi ') || !accumulatedText.includes('there!')) {
      throw new Error(`Test 2 Failed: Received incomplete stream data: ${accumulatedText}`);
    }
    console.log('[PASS] OpenAI streaming endpoint successfully piped downstream blocks');

    await new Promise(r => setTimeout(r, 200));

    const logRes2 = await pool.query(
      `SELECT * FROM prompt_logs WHERE developer_key_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [developerKeyId]
    );
    const log2 = logRes2.rows[0];
    if (log2.completion_text !== 'Hi there!') {
      throw new Error(`Test 2 Failed: Incorrect aggregated completion text. Expected "Hi there!", got "${log2.completion_text}"`);
    }
    if (BigInt(log2.input_tokens) !== 10n || BigInt(log2.output_tokens) !== 20n) {
      throw new Error(`Test 2 Failed: Bad stream tokens mapping: input=${log2.input_tokens}, output=${log2.output_tokens}`);
    }
    console.log('[PASS] OpenAI stream parser correctly aggregated completion text and token usage');

    // ----------------------------------------------------
    // TEST 3: Time-Based Session Grouping (30-min window)
    // ----------------------------------------------------
    console.log('\n--- Test 3: Session Grouping ---');
    // Call 1 & Call 2 were both sent under "test-project-alpha" within seconds.
    // They should share the exact same session_id.
    if (log1.session_id !== log2.session_id) {
      throw new Error(`Test 3 Failed: Same project, consecutive requests created different sessions: ${log1.session_id} vs ${log2.session_id}`);
    }
    console.log('[PASS] Requests inside 30-min inactivity window grouped under the same session ID');

    // Now insert a mock log from 45 minutes ago to simulate inactivity expiry
    const oldSessionId = '00000000-0000-0000-0000-000000000000';
    const oldTime = new Date(Date.now() - 45 * 60 * 1000); // 45 mins ago
    await pool.query(
      `INSERT INTO prompt_logs (
        org_id, developer_key_id, session_id, provider, model, 
        prompt_text, completion_text, input_tokens, output_tokens, cost_usd, project_name, created_at
      ) VALUES ($1, $2, $3, 'openai', 'gpt-4o', '[]', '', 0, 0, 0, 'test-project-beta', $4)`,
      [orgId, developerKeyId, oldSessionId, oldTime]
    );

    mockUpstreamIsStream = false;
    mockUpstreamPayload = { id: 'chat-999', model: 'gpt-4o', choices: [{ message: { content: 'Expired session call' } }] };

    await fetch(`${baseUrl}/api/proxy/openai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${testOpenAIKey}`,
        'X-Project-Name': 'test-project-beta'
      },
      body: JSON.stringify({ model: 'gpt-4o', messages: [] })
    });

    await new Promise(r => setTimeout(r, 200));

    const logRes3 = await pool.query(
      `SELECT * FROM prompt_logs WHERE developer_key_id = $1 AND project_name = 'test-project-beta' ORDER BY created_at DESC LIMIT 1`,
      [developerKeyId]
    );
    const log3 = logRes3.rows[0];
    if (log3.session_id === oldSessionId) {
      throw new Error(`Test 3 Failed: Request after 30-min inactivity was wrongly grouped into the old session.`);
    }
    console.log('[PASS] Request after 30-min inactivity window generated a new session ID');

    // ----------------------------------------------------
    // TEST 4: Fail-Open Logging Verification
    // ----------------------------------------------------
    console.log('\n--- Test 4: Fail-Open Logging Verification ---');
    // Stub the database query function inside the proxy route to deliberately throw an error.
    // The client request must STILL complete with 200 status!
    const originalQuery = pool.query;
    
    // Make query function fail on prompt_logs table insertion
    pool.query = async (text, params) => {
      if (text.includes('INSERT INTO prompt_logs')) {
        throw new Error('DATABASE DISCONNECTED / SIMULATED CRITICAL EXCEPTION');
      }
      return originalQuery.call(pool, text, params);
    };

    mockUpstreamIsStream = false;
    mockUpstreamPayload = {
      id: 'chatcmpl-failopen',
      model: 'gpt-4o',
      choices: [{ message: { content: 'I should reach the client even if logging fails.' } }]
    };

    const res4 = await fetch(`${baseUrl}/api/proxy/openai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${testOpenAIKey}`,
        'X-Project-Name': 'test-project-failopen'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Trigger logging failure.' }]
      })
    });

    // Restore original pool query
    pool.query = originalQuery;

    if (res4.status !== 200) {
      throw new Error(`Test 4 Failed: Express returned HTTP ${res4.status} when logging crashed. Expected HTTP 200.`);
    }
    const json4 = await res4.json();
    if (json4.choices[0].message.content !== 'I should reach the client even if logging fails.') {
      throw new Error(`Test 4 Failed: Upstream payload content was corrupted/missing.`);
    }
    console.log('[PASS] Client successfully received clean 200 response when database logging failed (strict fail-open verified)');

    // ----------------------------------------------------
    // TEST 5: Anthropic Non-Streaming Request
    // ----------------------------------------------------
    console.log('\n--- Test 5: Anthropic Non-Streaming Request ---');
    mockUpstreamStatus = 200;
    mockUpstreamIsStream = false;
    mockUpstreamPayload = {
      id: 'msg_01X12345',
      type: 'message',
      role: 'assistant',
      content: [{
        type: 'text',
        text: 'Hello! I am a proxy Anthropic response.'
      }],
      model: 'claude-3-5-sonnet-20241022',
      stop_reason: 'end_turn',
      usage: {
        input_tokens: 12,
        output_tokens: 22
      }
    };

    const res5 = await fetch(`${baseUrl}/api/proxy/anthropic/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': testAnthropicKey,
        'X-Project-Name': 'test-project-gamma'
      },
      body: JSON.stringify({
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Say hello.' }],
        stream: false
      })
    });

    if (res5.status !== 200) {
      throw new Error(`Test 5 Failed: Expected status 200, got ${res5.status}`);
    }
    const json5 = await res5.json();
    if (json5.content[0].text !== 'Hello! I am a proxy Anthropic response.') {
      throw new Error(`Test 5 Failed: Unexpected content: ${JSON.stringify(json5)}`);
    }
    console.log('[PASS] Anthropic non-streaming endpoint returned correct response');

    await new Promise(r => setTimeout(r, 200));

    // Verify database log entry
    const logRes5 = await pool.query(
      `SELECT * FROM prompt_logs WHERE provider = 'anthropic' ORDER BY created_at DESC LIMIT 1`
    );
    if (logRes5.rows.length === 0) {
      throw new Error('Test 5 Failed: No Anthropic prompt log entry created in database');
    }
    const log5 = logRes5.rows[0];
    if (log5.model !== 'claude-3-5-sonnet-20241022' || BigInt(log5.input_tokens) !== 12n || BigInt(log5.output_tokens) !== 22n) {
      throw new Error(`Test 5 Failed: Bad database prompt logs mapping: ${JSON.stringify(log5)}`);
    }
    const expectedAnthropicCost = calculateCost('claude-3-5-sonnet-20241022', 12, 22);
    if (Number(log5.cost_usd) !== expectedAnthropicCost) {
      throw new Error(`Test 5 Failed: Cost mismatch. Expected ${expectedAnthropicCost}, got ${log5.cost_usd}`);
    }
    console.log('[PASS] Anthropic prompt log database entry verified (cost, tokens, model mapping)');

    // ----------------------------------------------------
    // TEST 6: Anthropic Streaming Request (SSE)
    // ----------------------------------------------------
    console.log('\n--- Test 6: Anthropic Streaming Request ---');
    mockUpstreamIsStream = true;
    mockUpstreamChunks = [
      'event: message_start\n',
      'data: {"type":"message_start","message":{"id":"msg_01X","type":"message","role":"assistant","content":[],"model":"claude-3-5-sonnet-20241022","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":0}}}\n\n',
      'event: content_block_start\n',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
      'event: content_block_delta\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi "}}\n\n',
      'event: content_block_delta\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"there!"}}\n\n',
      'event: content_block_stop\n',
      'data: {"type":"content_block_stop","index":0}\n\n',
      'event: message_delta\n',
      'data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":18}}\n\n',
      'event: message_stop\n',
      'data: {"type":"message_stop"}\n\n'
    ];

    const res6 = await fetch(`${baseUrl}/api/proxy/anthropic/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': testAnthropicKey,
        'X-Project-Name': 'test-project-gamma'
      },
      body: JSON.stringify({
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Stream message.' }],
        stream: true
      })
    });

    if (res6.status !== 200) {
      throw new Error(`Test 6 Failed: Expected status 200, got ${res6.status}`);
    }

    const reader6 = res6.body.getReader();
    const decoder6 = new TextDecoder();
    let accumulatedText6 = '';
    while (true) {
      const { done, value } = await reader6.read();
      if (done) break;
      accumulatedText6 += decoder6.decode(value);
    }

    if (!accumulatedText6.includes('Hi ') || !accumulatedText6.includes('there!')) {
      throw new Error(`Test 6 Failed: Received incomplete stream data: ${accumulatedText6}`);
    }
    console.log('[PASS] Anthropic streaming endpoint successfully piped downstream blocks');

    await new Promise(r => setTimeout(r, 200));

    const logRes6 = await pool.query(
      `SELECT * FROM prompt_logs WHERE provider = 'anthropic' ORDER BY created_at DESC LIMIT 1`
    );
    const log6 = logRes6.rows[0];
    if (log6.completion_text !== 'Hi there!') {
      throw new Error(`Test 6 Failed: Incorrect aggregated completion text. Expected "Hi there!", got "${log6.completion_text}"`);
    }
    if (BigInt(log6.input_tokens) !== 10n || BigInt(log6.output_tokens) !== 18n) {
      throw new Error(`Test 6 Failed: Bad stream tokens mapping: input=${log6.input_tokens}, output=${log6.output_tokens}`);
    }
    console.log('[PASS] Anthropic stream parser correctly aggregated completion text and token usage');

    // ----------------------------------------------------
    // TEST 7: Anthropic Fail-Open Logging Verification
    // ----------------------------------------------------
    console.log('\n--- Test 7: Anthropic Fail-Open Logging Verification ---');
    
    // Stub query function to fail on prompt_logs table insertion
    pool.query = async (text, params) => {
      if (text.includes('INSERT INTO prompt_logs')) {
        throw new Error('DATABASE DISCONNECTED / SIMULATED CRITICAL EXCEPTION');
      }
      return originalQuery.call(pool, text, params);
    };

    mockUpstreamIsStream = false;
    mockUpstreamPayload = {
      id: 'msg_failopen',
      model: 'claude-3-5-sonnet-20241022',
      content: [{ type: 'text', text: 'I should reach the client even if logging fails.' }],
      usage: { input_tokens: 0, output_tokens: 0 }
    };

    const res7 = await fetch(`${baseUrl}/api/proxy/anthropic/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': testAnthropicKey,
        'X-Project-Name': 'test-project-failopen'
      },
      body: JSON.stringify({
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Trigger logging failure.' }]
      })
    });

    // Restore original pool query
    pool.query = originalQuery;

    if (res7.status !== 200) {
      throw new Error(`Test 7 Failed: Express returned HTTP ${res7.status} when logging crashed. Expected HTTP 200.`);
    }
    const json7 = await res7.json();
    if (json7.content[0].text !== 'I should reach the client even if logging fails.') {
      throw new Error(`Test 7 Failed: Upstream payload content was corrupted/missing.`);
    }
    console.log('[PASS] Anthropic client successfully received clean 200 response when database logging failed (strict fail-open verified)');

  } catch (err) {
    console.error('\n[TEST FAILURE]:', err.message);
    testPassed = false;
  } finally {
    // Teardown E2E Server & DB fixtures
    if (server) {
      server.close();
    }

    if (orgId) {
      console.log('\nTearing down E2E proxy test fixtures from database...');
      await pool.query('DELETE FROM organizations WHERE id = $1', [orgId]);
    }
    await pool.end();
  }

  if (testPassed) {
    console.log('\n=========================================');
    console.log('ALL PROXY GATEWAY TESTS PASSED SUCCESSFULLY! ✓');
    console.log('=========================================');
    process.exit(0);
  } else {
    console.error('\n=========================================');
    console.error('TEST SUITE ENCOUNTERED FAILURES! ✗');
    console.error('=========================================');
    process.exit(1);
  }
}

main();
