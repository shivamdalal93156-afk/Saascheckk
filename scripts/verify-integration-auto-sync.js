import app from '../src/app.js';
import { query, pool } from '../src/config/db.js';
import { runIntegrationPoll } from '../src/services/integrationSync.js';

const PORT = 5001;
const BASE_URL = `http://localhost:${PORT}`;

// Save reference to original fetch
const originalFetch = globalThis.fetch;

let mockDelay = 0;

// Intercept external fetch calls while letting localhost calls pass through
globalThis.fetch = async (url, options) => {
  if (url.startsWith('http://localhost')) {
    return originalFetch(url, options);
  }

  console.log(`[Mock Fetch] Intercepted external API request: ${url}`);
  if (mockDelay > 0) {
    console.log(`[Mock Fetch] Delaying request by ${mockDelay}ms...`);
    await new Promise(resolve => setTimeout(resolve, mockDelay));
  }

  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    text: async () => JSON.stringify({
      usageItems: [
        {
          date: '2026-07-28',
          product: 'Actions',
          sku: 'Actions Linux',
          quantity: 120,
          unitType: 'minutes',
          netAmount: 0.96
        }
      ]
    }),
    json: async () => ({
      usageItems: [
        {
          date: '2026-07-28',
          product: 'Actions',
          sku: 'Actions Linux',
          quantity: 120,
          unitType: 'minutes',
          netAmount: 0.96
        }
      ]
    })
  };
};

async function main() {
  console.log('=== Starting E2E Integration Sync & Timeout Verification ===\n');

  let serverListener;
  let orgId = '';
  let token = '';
  let integrationId = '';
  let testPassed = true;

  try {
    // 1. Start Server on test port
    console.log(`Starting test Express server on port ${PORT}...`);
    serverListener = app.listen(PORT, () => {
      console.log(`Test server running at ${BASE_URL}`);
    });

    // 2. Create User and Org
    console.log('\n--- Step 1: Creating E2E Test User & Organization ---');
    const signupRes = await originalFetch(`${BASE_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `e2e-sync-test-${Date.now()}@example.com`,
        password: 'Password123!',
        org_name: 'E2E Sync Test Org'
      })
    });

    if (!signupRes.ok) {
      throw new Error(`Signup failed: ${await signupRes.text()}`);
    }

    const signupData = await signupRes.json();
    token = signupData.token;
    orgId = signupData.orgId;
    console.log(`Created Org: ${orgId}`);

    const authHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    };

    // Helper for assertions
    const assert = (caseNum, description, condition) => {
      if (condition) {
        console.log(`[PASS] Case ${caseNum}: ${description}`);
      } else {
        console.log(`[FAIL] Case ${caseNum}: ${description}`);
        testPassed = false;
      }
    };

    // ==========================================
    // TEST CASE 1: Auto-trigger poll on connect
    // ==========================================
    console.log('\n--- Step 2: Testing Auto-trigger poll on connect (GitHub) ---');
    mockDelay = 0; // fast response
    const connectRes = await originalFetch(`${BASE_URL}/api/integrations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'github',
        api_key: 'mock-github-token',
        github_org: 'e2e-github-org'
      })
    });

    if (!connectRes.ok) {
      throw new Error(`Connection failed: ${await connectRes.text()}`);
    }

    const connectData = await connectRes.json();
    integrationId = connectData.id;
    console.log('Connect response body:', JSON.stringify(connectData, null, 2));

    assert(
      '1a',
      'Connection response message includes sync record count',
      connectData.message.includes('fetched 1 records')
    );

    // Verify record exists in DB
    const dbCheck1 = await query(
      "SELECT count(*) FROM infra_usage WHERE integration_id = $1",
      [integrationId]
    );
    assert('1b', 'Records successfully inserted into infra_usage', dbCheck1.rows[0].count === '1');

    // ==========================================
    // TEST CASE 2: Idempotent manual/periodic sync update
    // ==========================================
    console.log('\n--- Step 3: Testing Idempotent Sync / ON CONFLICT UPDATE ---');
    // Run the sync programmatically (equivalent to background job or manual trigger)
    // Fetch integration details from database
    const integrationRowRes = await query(
      "SELECT id, org_id, provider, encrypted_api_key FROM integrations WHERE id = $1",
      [integrationId]
    );
    const integration = integrationRowRes.rows[0];

    console.log('Executing runIntegrationPoll programmatically (idempotency check)...');
    const syncCount = await runIntegrationPoll(integration, '2026-07-28', '2026-07-28');
    console.log(`Re-sync completed. Upserted count: ${syncCount}`);

    assert('2a', 'Re-poll returns same count (1)', syncCount === 1);

    // Verify database count has not duplicated
    const dbCheck2 = await query(
      "SELECT count(*) FROM infra_usage WHERE integration_id = $1",
      [integrationId]
    );
    assert('2b', 'Database row count remains 1 (no duplicates created)', dbCheck2.rows[0].count === '1');

    // ==========================================
    // TEST CASE 3: Slow poll timeout simulation
    // ==========================================
    console.log('\n--- Step 4: Testing Slow Poll Timeout Simulation (GitHub) ---');
    mockDelay = 6000; // 6-second API delay, exceeds the 5-second Promise.race timeout
    
    // We will connect a fresh test integration (GitHub) to check if slow response doesn't block connect API
    const connectSlowRes = await originalFetch(`${BASE_URL}/api/integrations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'github',
        api_key: 'mock-github-token',
        github_org: 'slow-github-org'
      })
    });

    assert('3a', 'Slow poll connection request returned HTTP 200', connectSlowRes.status === 200);

    const connectSlowData = await connectSlowRes.json();
    console.log('Slow connection response body:', JSON.stringify(connectSlowData, null, 2));

    assert(
      '3b',
      'Slow connection message mentions background sync running (timed out)',
      connectSlowData.message.includes('running in the background')
    );

    // ==========================================
    // TEST CASE 3c: Background execution completion check
    // ==========================================
    console.log('\nWaiting 3 seconds for background execution of delayed sync to finish...');
    await new Promise(resolve => setTimeout(resolve, 3000));

    console.log('Querying infra_usage for the timed-out integration...');
    const dbCheck3 = await query(
      "SELECT count(*) FROM infra_usage WHERE integration_id = $1",
      [connectSlowData.id]
    );
    assert(
      '3c',
      'Timed-out sync eventually completed in the background and wrote data to infra_usage',
      dbCheck3.rows[0].count === '1'
    );

  } catch (err) {
    console.error('E2E Verification script error:', err.stack || err.message);
    testPassed = false;
  } finally {
    // Teardown E2E organization (cascade delete)
    if (orgId) {
      console.log('\n--- Cleanup: Deleting E2E Test Organization ---');
      try {
        await query("DELETE FROM organizations WHERE id = $1", [orgId]);
        console.log('Cleanup complete.');
      } catch (err) {
        console.error('Cleanup failed:', err.message);
      }
    }

    // Stop Express server
    if (serverListener) {
      console.log('Stopping test Express server...');
      serverListener.close();
    }

    // Close pg pool
    await pool.end();

    console.log('\n=========================================');
    if (testPassed) {
      console.log('ALL TESTS COMPLETED SUCCESSFULLY! ✓');
      process.exit(0);
    } else {
      console.error('SOME TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
