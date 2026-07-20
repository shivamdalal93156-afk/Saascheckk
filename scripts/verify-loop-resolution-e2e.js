import { pool } from '../src/config/db.js';
import express from 'express';

async function main() {
  console.log('=== E2E Loop Resolution & Stuck Button Verification ===\n');

  const proxyUrl = 'http://127.0.0.1:5000';
  const mockUpstreamPort = 8082;
  const mockUpstreamUrl = `http://127.0.0.1:${mockUpstreamPort}`;

  let orgId = '';
  let token = '';
  let testPassed = true;
  let mockServer;

  try {
    // 1. Start a local mock upstream server
    console.log(`Starting mock upstream server on port ${mockUpstreamPort}...`);
    const mockApp = express();
    mockApp.use(express.json());
    mockApp.post('/v1/chat/completions', (req, res) => {
      res.json({
        id: 'chatcmpl-mock-loop',
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: req.body.model,
        choices: [{ index: 0, message: { role: 'assistant', content: 'Mock response content' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 }
      });
    });

    mockServer = mockApp.listen(mockUpstreamPort, '127.0.0.1', () => {
      console.log(`[Mock Upstream] Server listening on port ${mockUpstreamPort}`);
    });
    await new Promise(resolve => setTimeout(resolve, 500));

    // 2. Signup E2E Test User & Org
    console.log('\nStep 1: Signing up E2E Test User...');
    const signupRes = await fetch(`${proxyUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `e2e-loop-${Date.now()}@example.com`,
        password: 'password123',
        org_name: 'Loop E2E Org'
      })
    });
    if (!signupRes.ok) {
      throw new Error(`Failed to sign up user: ${signupRes.statusText}`);
    }
    const signupData = await signupRes.json();
    token = signupData.token;
    orgId = signupData.orgId;

    const authHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    };

    // 3. Provision proxy route
    console.log('\nStep 2: Provisioning generalized proxy route...');
    const routeRes = await fetch(`${proxyUrl}/api/proxy-routes`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        label: 'Mock OpenAI Upstream for Loop',
        upstream_base_url: mockUpstreamUrl,
        upstream_api_key: 'sk-mock-upstream-key',
        compatibility_mode: 'openai-compatible'
      })
    });
    if (!routeRes.ok) {
      throw new Error(`Failed to provision route: ${routeRes.statusText}`);
    }
    const routeData = await routeRes.json();
    const virtualDevKey = routeData.developer_key.api_key;

    const assert = (caseNum, description, condition) => {
      if (condition) {
        console.log(`[PASS] Case ${caseNum}: ${description}`);
      } else {
        console.log(`[FAIL] Case ${caseNum}: ${description}`);
        testPassed = false;
      }
    };

    // 4. Send 3 identical/highly similar prompts to trigger a loop
    console.log('\nStep 3: Sending 3 similar prompts to trigger loop detection...');
    const sendPrompt = async (text) => {
      const res = await fetch(`${proxyUrl}/api/proxy/openai-compatible/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${virtualDevKey}`,
          'x-project-name': 'loop-e2e-project'
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [{ role: 'user', content: text }]
        })
      });
      if (!res.ok) throw new Error(`Proxy call failed: ${res.statusText}`);
      await new Promise(resolve => setTimeout(resolve, 5000)); // wait for out-of-band updates
    };

    await sendPrompt('bind middleware route');
    await sendPrompt('bind middleware route');
    await sendPrompt('bind middleware route');

    // 5. Query loop resolutions from database
    const loopsRes = await pool.query(
      `SELECT * FROM loop_resolutions WHERE org_id = $1 ORDER BY loop_sequence_number ASC`,
      [orgId]
    );

    console.log('Live Loop Resolutions in DB:', JSON.stringify(loopsRes.rows, null, 2));

    assert('LOOP-1', 'A pending loop resolution row was created', loopsRes.rows.length === 1);
    if (loopsRes.rows.length === 1) {
      const loop = loopsRes.rows[0];
      assert('LOOP-2', 'Status is pending or resolved', loop.status === 'resolved' || loop.status === 'pending');
      assert('LOOP-3', 'Sequence number is 1', loop.loop_sequence_number === 1);
      assert('LOOP-4', 'Last evaluated prompt index is 3', loop.last_evaluated_prompt_index === 3);
    }

    // 6. Test state-graph
    console.log('\nStep 4: Verifying session state-graph creation...');
    const graphRes = await pool.query(
      `SELECT graph_data FROM session_state_graphs WHERE org_id = $1`,
      [orgId]
    );
    console.log('Live State Graph in DB:', JSON.stringify(graphRes.rows, null, 2));
    assert('GRAPH-1', 'State-graph row was successfully populated', graphRes.rows.length === 1);
    if (graphRes.rows.length === 1) {
      const graph = graphRes.rows[0].graph_data;
      assert('GRAPH-2', 'Graph contains logged nodes', graph.nodes && graph.nodes.length >= 3);
    }

    // 7. Send 4th similar prompt (should trigger continuation suppression logic)
    console.log('\nStep 5: Sending 4th similar prompt (testing suppression)...');
    // Ensure we force loop to stay pending in DB if it succeeded or failed to resolve previously due to mock key
    if (loopsRes.rows.length === 1 && loopsRes.rows[0].status !== 'pending') {
      await pool.query(`UPDATE loop_resolutions SET status = 'pending' WHERE id = $1`, [loopsRes.rows[0].id]);
    }
    
    await sendPrompt('bind middleware route');
    
    const loopsRes2 = await pool.query(
      `SELECT * FROM loop_resolutions WHERE org_id = $1 ORDER BY loop_sequence_number ASC`,
      [orgId]
    );
    assert('SUP-1', 'No new loop rows were created (deduped)', loopsRes2.rows.length === 1);
    if (loopsRes2.rows.length === 1) {
      assert('SUP-2', 'Last evaluated prompt index updated to 4', loopsRes2.rows[0].last_evaluated_prompt_index === 4);
    }

    // 8. Send dissimilar prompt (testing breakout)
    console.log('\nStep 6: Sending dissimilar prompt (testing breakout)...');
    await sendPrompt('create user login controller');

    const loopsRes3 = await pool.query(
      `SELECT * FROM loop_resolutions WHERE org_id = $1 AND id = $2`,
      [orgId, loopsRes2.rows[0].id]
    );
    assert('BRK-1', 'Breakout transitioned active loop out of pending state', loopsRes3.rows[0].status === 'resolved');

    // 9. Test stuck button endpoint
    console.log('\nStep 7: Testing on-demand stuck button endpoint...');
    const logRes = await pool.query(`SELECT session_id FROM prompt_logs WHERE org_id = $1 LIMIT 1`, [orgId]);
    const sessionId = logRes.rows[0].session_id;

    const stuckRes = await fetch(`${proxyUrl}/api/sessions/${sessionId}/stuck`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${virtualDevKey}`
      }
    });

    assert('STUCK-1', 'Stuck endpoint returned 200 OK', stuckRes.status === 200);
    const stuckData = await stuckRes.json();
    assert('STUCK-2', 'Returns candidate next-prompts options', Array.isArray(stuckData.candidate_prompts) && stuckData.candidate_prompts.length === 2);
    assert('STUCK-3', 'Returns failed reason summary', typeof stuckData.failed_reason === 'string');

  } catch (err) {
    console.error('Loop E2E Verification failed:', err.message);
    testPassed = false;
  } finally {
    if (mockServer) {
      console.log('\nStopping mock upstream server...');
      mockServer.close();
    }
    if (orgId) {
      console.log('Cascade deleting test organization from database...');
      await pool.query('DELETE FROM organizations WHERE id = $1', [orgId]);
    }
    await pool.end();

    console.log('\n=========================================');
    if (testPassed) {
      console.log('ALL LOOP RESOLUTION E2E TESTS PASSED SUCCESSFULLY! ✓');
      process.exit(0);
    } else {
      console.error('LOOP RESOLUTION E2E TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
