import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== E2E Phase 1 Connectors API Verification ===\n');

  const baseUrl = 'http://localhost:5000';
  let orgId = '';
  let token = '';
  let testPassed = true;

  try {
    // 1. Signup user (which automatically creates the org)
    console.log('Step 1: Signing up E2E Test User & Organization...');
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `e2e-connectors-${Date.now()}@example.com`,
        password: 'password123',
        org_name: 'API Connectors E2E Org'
      })
    });
    
    if (!signupRes.ok) {
      const err = await signupRes.json();
      throw new Error(`Failed to sign up: ${err.error || signupRes.statusText}`);
    }
    const signupData = await signupRes.json();
    token = signupData.token;
    orgId = signupData.orgId;
    console.log(`Successfully created Organization with ID: ${orgId}`);
    console.log(`Issued E2E Auth Token: ${token.substring(0, 15)}...\n`);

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

    // 2. Connect and Poll Vercel
    console.log('Step 2: Connecting Vercel Integration (Mock)...');
    const vercelRes = await fetch(`${baseUrl}/api/integrations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'vercel',
        api_key: 'mock-vercel-token',
        team_id: 'team_mock_vercel'
      })
    });

    if (!vercelRes.ok) {
      const err = await vercelRes.json();
      throw new Error(`Vercel connection failed: ${err.error}`);
    }
    const vercelData = await vercelRes.json();
    const vercelIntId = vercelData.id;
    console.log(`Connected Vercel Integration ID: ${vercelIntId}`);

    console.log('Polling Vercel Integration...');
    const vercelPollRes = await fetch(`${baseUrl}/api/integrations/${vercelIntId}/poll?start_date=2026-07-01&end_date=2026-07-01`, {
      method: 'POST',
      headers: authHeaders
    });
    if (!vercelPollRes.ok) {
      const err = await vercelPollRes.json();
      throw new Error(`Vercel poll failed: ${err.error}`);
    }
    const vercelPollData = await vercelPollRes.json();
    assert('Vercel-1', `Vercel poller successfully upserted 4 rows`, vercelPollData.inserted_or_updated === 4);

    // 3. Connect and Poll Datadog
    console.log('\nStep 3: Connecting Datadog Integration (Mixed)...');
    const datadogRes = await fetch(`${baseUrl}/api/integrations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'datadog',
        api_key: 'mock-datadog-app-key',
        datadog_api_key: 'mock-datadog-api-key',
        datadog_region: 'us'
      })
    });

    if (!datadogRes.ok) {
      const err = await datadogRes.json();
      throw new Error(`Datadog connection failed: ${err.error}`);
    }
    const datadogData = await datadogRes.json();
    const datadogIntId = datadogData.id;
    console.log(`Connected Datadog Integration ID: ${datadogIntId}`);

    console.log('Polling Datadog Integration...');
    const datadogPollRes = await fetch(`${baseUrl}/api/integrations/${datadogIntId}/poll?start_date=2026-07-11&end_date=2026-07-11`, {
      method: 'POST',
      headers: authHeaders
    });
    if (!datadogPollRes.ok) {
      const err = await datadogPollRes.json();
      throw new Error(`Datadog poll failed: ${err.error}`);
    }
    const datadogPollData = await datadogPollRes.json();
    assert('Datadog-1', `Datadog poller successfully upserted 3 rows`, datadogPollData.inserted_or_updated === 3);

    // 4. Connect and Poll Twilio
    console.log('\nStep 4: Connecting Twilio Integration (Live)...');
    const twilioRes = await fetch(`${baseUrl}/api/integrations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'twilio',
        api_key: 'mock-twilio-auth-token',
        twilio_sid: 'ACmock_twilio_account_sid'
      })
    });

    if (!twilioRes.ok) {
      const err = await twilioRes.json();
      throw new Error(`Twilio connection failed: ${err.error}`);
    }
    const twilioData = await twilioRes.json();
    const twilioIntId = twilioData.id;
    console.log(`Connected Twilio Integration ID: ${twilioIntId}`);

    console.log('Polling Twilio Integration...');
    const twilioPollRes = await fetch(`${baseUrl}/api/integrations/${twilioIntId}/poll?start_date=2026-07-01&end_date=2026-07-01`, {
      method: 'POST',
      headers: authHeaders
    });
    if (!twilioPollRes.ok) {
      const err = await twilioPollRes.json();
      throw new Error(`Twilio poll failed: ${err.error}`);
    }
    const twilioPollData = await twilioPollRes.json();
    assert('Twilio-1', `Twilio poller successfully upserted 2 rows`, twilioPollData.inserted_or_updated === 2);

    // 5. Connect Mistral
    console.log('\nStep 5: Testing Mistral Connection (Blocked)...');
    const mistralRes = await fetch(`${baseUrl}/api/integrations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'mistral',
        api_key: 'real-style-mistral-api-key'
      })
    });
    assert('Mistral-1', `Mistral validator throws blocked error for real-style keys`, 
      mistralRes.status === 422);
    const mistralErr = await mistralRes.json();
    assert('Mistral-2', `Error matches Admin API blocked message`, 
      mistralErr.error && mistralErr.error.includes('Mistral Admin API access is BLOCKED'));

    // 6. Verify GET /api/infra-usage
    console.log('\nStep 6: Verifying GET /api/infra-usage endpoint response...');
    const infraGetRes = await fetch(`${baseUrl}/api/infra-usage`, {
      method: 'GET',
      headers: authHeaders
    });
    if (!infraGetRes.ok) {
      throw new Error(`Failed to retrieve infra usage: ${infraGetRes.statusText}`);
    }
    const infraRows = await infraGetRes.json();
    assert('InfraGet-1', `Infra usage endpoint returned 9 total rows`, infraRows.length === 9);

    // Group rows by provider
    const vercelRows = infraRows.filter(r => r.provider === 'vercel');
    const datadogRows = infraRows.filter(r => r.provider === 'datadog');
    const twilioRows = infraRows.filter(r => r.provider === 'twilio');

    assert('InfraGet-2', `Contains 4 Vercel records`, vercelRows.length === 4);
    assert('InfraGet-3', `Contains 3 Datadog records`, datadogRows.length === 3);
    assert('InfraGet-4', `Contains 2 Twilio records`, twilioRows.length === 2);

  } catch (err) {
    console.error('E2E Verification failed:', err.message);
    testPassed = false;
  } finally {
    if (orgId) {
      console.log('\nPerforming database cascade cleanup of test organization...');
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
      console.log('ALL API E2E TESTS COMPLETED SUCCESSFULLY! ✓');
      process.exit(0);
    } else {
      console.error('API E2E TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
