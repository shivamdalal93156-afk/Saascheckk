import { pool } from '../src/config/db.js';
import express from 'express';

async function main() {
  console.log('=== E2E Phase 2 Generalized Proxy Verification ===\n');

  const proxyUrl = 'http://127.0.0.1:5000';
  const mockUpstreamPort = 8081;
  const mockUpstreamUrl = `http://127.0.0.1:${mockUpstreamPort}`;

  let orgId = '';
  let token = '';
  let testPassed = true;
  let mockServer;

  try {
    // 1. Start a local mock upstream server to receive routed calls
    console.log(`Starting mock upstream server on port ${mockUpstreamPort}...`);
    const mockApp = express();
    mockApp.use(express.json());

    mockApp.post('/v1/chat/completions', (req, res) => {
      console.log('[Mock Upstream] Received OpenAI-compatible completions request:', req.body);
      res.json({
        id: 'chatcmpl-mock123',
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: req.body.model,
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: 'Hello, this is a response from the mock upstream server!'
            },
            finish_reason: 'stop'
          }
        ],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 15,
          total_tokens: 25
        }
      });
    });

    mockServer = mockApp.listen(mockUpstreamPort, '127.0.0.1', () => {
      console.log(`[Mock Upstream] Server listening on port ${mockUpstreamPort}`);
    });
    await new Promise(resolve => setTimeout(resolve, 500));

    // 2. Signup user (which automatically creates the org)
    console.log('\nStep 1: Signing up E2E Test User & Organization...');
    const signupRes = await fetch(`${proxyUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `e2e-proxy-${Date.now()}@example.com`,
        password: 'password123',
        org_name: 'Proxy Generalized E2E Org'
      })
    });
    
    if (!signupRes.ok) {
      const err = await signupRes.json();
      throw new Error(`Failed to sign up: ${err.error || signupRes.statusText}`);
    }
    const signupData = await signupRes.json();
    token = signupData.token;
    orgId = signupData.orgId;
    console.log(`Successfully created Organization: ${orgId}`);

    const authHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    };

    const assert = (caseNum, description, condition) => {
      if (condition) {
        console.log(`[PASS] Case ${caseNum}: ${description}`);
      } else {
        console.log(`[FAIL] Case ${caseNum}: ${description}`);
        testPassed = false;
      }
    };

    // 3. Provision a proxy route
    console.log('\nStep 2: Provisioning a new generalized proxy route...');
    const routeRes = await fetch(`${proxyUrl}/api/proxy-routes`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        label: 'Mock OpenAI Upstream',
        upstream_base_url: mockUpstreamUrl,
        upstream_api_key: 'sk-mock-upstream-key',
        compatibility_mode: 'openai-compatible'
      })
    });

    if (!routeRes.ok) {
      const err = await routeRes.json();
      throw new Error(`Failed to provision proxy route: ${err.error}`);
    }
    const routeData = await routeRes.json();
    const proxyRouteId = routeData.proxy_route.id;

    // Provision developer key explicitly
    const keyRes = await fetch(`${proxyUrl}/api/developer-keys`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        developer_name: 'Mock Developer Key',
        proxy_route_id: proxyRouteId
      })
    });
    if (!keyRes.ok) {
      const err = await keyRes.json();
      throw new Error(`Failed to provision developer key: ${err.error}`);
    }
    const keyData = await keyRes.json();
    const virtualDevKey = keyData.api_key;

    assert('PROV-1', 'Successfully created proxy route row', !!proxyRouteId);
    assert('PROV-2', 'Successfully generated virtual developer key (sk-sc-dev-...)', virtualDevKey.startsWith('sk-sc-dev-'));

    // 4. Test proxy routing to mock upstream via /api/proxy/openai-compatible/*
    console.log('\nStep 3: Routing request through /proxy/openai-compatible/v1/chat/completions...');
    const proxyCallRes = await fetch(`${proxyUrl}/api/proxy/openai-compatible/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${virtualDevKey}`,
        'x-project-name': 'E2E-Proxy-Test-Project'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Say hello!' }]
      })
    });

    assert('PROXY-1', 'Response status is 200 OK', proxyCallRes.status === 200);
    const proxyCallData = await proxyCallRes.json();
    assert('PROXY-2', 'Response content matches mock upstream message', 
      proxyCallData.choices[0].message.content.includes('mock upstream server'));

    // 5. Verify database log entry and cost_is_estimated = true
    console.log('\nStep 4: Checking database prompt_logs telemetry...');
    // Add brief timeout to allow out-of-band logging to finish
    await new Promise(resolve => setTimeout(resolve, 1000));

    const logsRes = await pool.query(
      `SELECT * FROM prompt_logs WHERE org_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [orgId]
    );

    assert('DBLOG-1', 'Telemetry prompt log exists in database', logsRes.rows.length === 1);
    if (logsRes.rows.length === 1) {
      const log = logsRes.rows[0];
      assert('DBLOG-2', 'Cost calculation successfully computed cost_usd', Number(log.cost_usd) > 0);
      assert('DBLOG-3', 'cost_is_estimated flag is explicitly TRUE', log.cost_is_estimated === true);
      assert('DBLOG-4', 'project_name correctly captured from headers', log.project_name === 'E2E-Proxy-Test-Project');
    }

    // 6. Verify compatibility validation mismatch
    console.log('\nStep 5: Testing compatibility mode validation...');
    const mismatchRes = await fetch(`${proxyUrl}/api/proxy/anthropic-compatible/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${virtualDevKey}`
      },
      body: JSON.stringify({
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Say hello!' }]
      })
    });

    assert('VALID-1', 'Mismatch returns 400 Bad Request', mismatchRes.status === 400);
    const mismatchData = await mismatchRes.json();
    assert('VALID-2', 'Error message indicates compatibility mode mismatch', 
      mismatchData.error && mismatchData.error.includes('Key compatibility mode is openai-compatible, but route is anthropic-compatible'));

  } catch (err) {
    console.error('Proxy E2E Verification failed:', err.message);
    testPassed = false;
  } finally {
    if (mockServer) {
      console.log('\nStopping mock upstream server...');
      mockServer.close();
    }

    if (orgId) {
      console.log('Performing database cascade cleanup of test organization...');
      try {
        await pool.query('DELETE FROM organizations WHERE id = $1', [orgId]);
        console.log('Org and associated data cascade deleted successfully.');
      } catch (err) {
        console.error('Database cleanup failed:', err.message);
      }
    }

    await pool.end();

    console.log('\n=========================================');
    if (testPassed) {
      console.log('ALL PH2 GENERALIZED PROXY TESTS COMPLETED SUCCESSFULLY! ✓');
      process.exit(0);
    } else {
      console.error('PH2 GENERALIZED PROXY TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
