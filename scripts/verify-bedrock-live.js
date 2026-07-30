// Set environment parameters before loading Express
process.env.NODE_ENV = 'test';
process.env.LISTEN_IN_TEST = 'false';

import { pool } from '../src/config/db.js';
import { encrypt } from '../src/config/encrypt.js';

const apiKeyEnv = process.env.AWS_BEDROCK_API_KEY;
const regionEnv = process.env.AWS_BEDROCK_REGION || 'us-east-1';

if (!apiKeyEnv) {
  console.error('❌ Error: AWS_BEDROCK_API_KEY environment variable is not set.');
  console.error('Please run the script as:');
  console.error('  $env:AWS_BEDROCK_API_KEY="ABSK..."; node scripts/verify-bedrock-live.js\n');
  process.exit(1);
}

const orgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';
const mockRouteId = 'be44a331-cb4a-4b35-8664-9694119df0ff';
const mockApiKey = 'REDACTED';
let mockDevKeyId = null;

async function main() {
  console.log('=====================================================================');
  console.log('         AWS BEDROCK LIVE BEARER TOKEN Passthrough E2E TEST');
  console.log('=====================================================================\n');

  console.log(`Region: ${regionEnv}`);
  console.log(`Key Prefix: ${apiKeyEnv.slice(0, 8)}...\n`);

  // Load Express application dynamically to prevent ES hoisting listen issues
  const { default: app } = await import('../src/app.js');

  // Start Express on ephemeral port
  const PORT = 9876;
  const server = app.listen(PORT, () => {
    console.log(`🚀 Live test server listening on port ${PORT}`);
  });

  try {
    // -------------------------------------------------------------------------
    // 1. SEED BEDROCK ROUTE AND DEV KEY
    // -------------------------------------------------------------------------
    console.log('\nSeed database records...');
    
    // Clean old
    await pool.query("DELETE FROM prompt_logs WHERE developer_key_id IN (SELECT id FROM developer_keys WHERE api_key = $1)", [mockApiKey]);
    await pool.query("DELETE FROM developer_keys WHERE api_key = $1", [mockApiKey]);
    await pool.query("DELETE FROM bedrock_credentials WHERE proxy_route_id = $1", [mockRouteId]);
    await pool.query("DELETE FROM proxy_routes WHERE id = $1", [mockRouteId]);

    // Insert Route
    await pool.query(
      `INSERT INTO proxy_routes (id, org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, $2, 'Bedrock Claude Live Route', 'bedrock://aws', $3, 'bedrock-compatible')`,
      [mockRouteId, orgId, encrypt('mock-bearer-token')]
    );

    // Insert Bedrock Bearer Credentials
    await pool.query(
      `INSERT INTO bedrock_credentials (proxy_route_id, encrypted_bearer_token, region)
       VALUES ($1, $2, $3)`,
      [mockRouteId, encrypt(apiKeyEnv.trim()), regionEnv.trim()]
    );

    // Insert Developer Key
    const devKeyRes = await pool.query(
      `INSERT INTO developer_keys (org_id, api_key, proxy_route_id, key_label)
       VALUES ($1, $2, $3, 'Bedrock Live Test Key')
       RETURNING id`,
      [orgId, mockApiKey, mockRouteId]
    );
    mockDevKeyId = devKeyRes.rows[0].id;
    console.log('   Database seeded successfully!');

    // -------------------------------------------------------------------------
    // 2. RUN TEST 1: Streaming request (OpenAI format payload)
    // -------------------------------------------------------------------------
    console.log('\n🧪 [TEST 1] Sending Streaming Request (OpenAI format) to Bedrock Claude...');

    const startTime = Date.now();
    const resStream = await fetch(`http://localhost:${PORT}/api/proxy/bedrock-compatible/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${mockApiKey}`
      },
      body: JSON.stringify({
        model: 'us.anthropic.claude-3-5-sonnet-20241022-v2:0', // using cross-region inference ID if region allows, otherwise defaults
        messages: [
          { role: 'user', content: 'Say hello in 5 words.' }
        ],
        stream: true
      })
    });

    console.log('   Response Status:', resStream.status);
    if (resStream.status !== 200) {
      const errText = await resStream.text();
      console.error('   ❌ Stream Request failed:', errText);
      throw new Error('Streaming check failed');
    }

    const reader = resStream.body.getReader();
    const decoder = new TextDecoder();
    let streamText = '';

    console.log('   Receiving chunks:');
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunkStr = decoder.decode(value, { stream: true });
      const lines = chunkStr.split('\n');
      for (const line of lines) {
        if (line.trim().startsWith('data: ')) {
          const content = line.trim().slice(6);
          if (content === '[DONE]') continue;
          try {
            const parsed = JSON.parse(content);
            if (parsed.choices?.[0]?.delta?.content) {
              const txt = parsed.choices[0].delta.content;
              process.stdout.write(txt);
              streamText += txt;
            }
          } catch (e) {
            // ignore JSON parse for non-JSON lines
          }
        }
      }
    }
    console.log('\n   [Stream complete]');
    console.log(`   Reconstructed response text: "${streamText.trim()}"`);

    // -------------------------------------------------------------------------
    // 3. RUN TEST 2: Non-streaming request (OpenAI format payload)
    // -------------------------------------------------------------------------
    console.log('\n🧪 [TEST 2] Sending Non-streaming Request (OpenAI format) to Bedrock Claude...');

    const resNonStream = await fetch(`http://localhost:${PORT}/api/proxy/bedrock-compatible/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${mockApiKey}`
      },
      body: JSON.stringify({
        model: 'us.anthropic.claude-3-5-sonnet-20241022-v2:0',
        messages: [
          { role: 'user', content: 'Say world in 1 word.' }
        ]
      })
    });

    const dataNonStream = await resNonStream.json();
    console.log('   Response Status:', resNonStream.status);
    console.log('   Response Content:', JSON.stringify(dataNonStream));

    if (resNonStream.status === 200 && dataNonStream.choices?.[0]?.message?.content) {
      console.log('   ✅ PASS: Non-streaming response succeeded!');
    } else {
      console.log('   ❌ FAIL: Non-streaming response failed!');
    }

    // -------------------------------------------------------------------------
    // 4. VERIFY DB TELEMETRY LOGS
    // -------------------------------------------------------------------------
    console.log('\n🧪 [TEST 3] Verifying database logs table telemetry details...');
    
    // Wait for async logger queue
    await new Promise(r => setTimeout(r, 1500));

    const logsRes = await pool.query(
      "SELECT provider, model, prompt_text, completion_text, input_tokens, output_tokens FROM prompt_logs WHERE developer_key_id = $1 ORDER BY created_at ASC",
      [mockDevKeyId]
    );

    console.log(`   Found ${logsRes.rows.length} logs in database.`);
    for (let i = 0; i < logsRes.rows.length; i++) {
      const log = logsRes.rows[i];
      console.log(`   Log #${i + 1}: model=${log.model}, inputTokens=${log.input_tokens}, outputTokens=${log.output_tokens}, content="${log.completion_text.trim()}"`);
    }

    if (logsRes.rows.length === 2) {
      console.log('   ✅ PASS: Real Bedrock E2E REST passthrough successfully verified!');
    } else {
      console.log('   ❌ FAIL: Live logs check failed!');
    }

  } catch (err) {
    console.error('❌ Live Bedrock E2E test failed with error:', err.message, err.stack);
  } finally {
    // Cleanup
    console.log('\n🧹 Cleaning up test records...');
    if (mockDevKeyId) {
      await pool.query("DELETE FROM prompt_logs WHERE developer_key_id = $1", [mockDevKeyId]);
      await pool.query("DELETE FROM developer_keys WHERE id = $1", [mockDevKeyId]);
    }
    await pool.query("DELETE FROM bedrock_credentials WHERE proxy_route_id = $1", [mockRouteId]);
    await pool.query("DELETE FROM proxy_routes WHERE id = $1", [mockRouteId]);

    server.close(() => {
      console.log('🔌 Test server shut down.');
    });
    await pool.end();
  }
}

main();
