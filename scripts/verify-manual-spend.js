import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== Manual Spend API Verification Test ===\n');

  const baseUrl = 'http://localhost:5000';
  let orgId = '';
  let token = '';
  let testPassed = true;

  try {
    // 1. Signup user
    console.log('Signing up E2E Test User...');
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `manual-spend-${Date.now()}@example.com`,
        password: 'password123',
        org_name: 'E2E Manual Spend Org'
      })
    });
    
    if (!signupRes.ok) {
      const err = await signupRes.json();
      throw new Error(`Failed to sign up: ${err.error || signupRes.statusText}`);
    }
    const signupData = await signupRes.json();
    token = signupData.token;
    orgId = signupData.orgId;
    console.log(`Created Org: ${orgId}`);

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

    // 2. Test POST /api/manual-spend
    console.log('\nTesting POST /api/manual-spend...');
    const postRes = await fetch(`${baseUrl}/api/manual-spend`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'deepseek',
        date_bucket: '2026-07-12',
        cost_usd: '15.50',
        quantity: '5000000',
        unit: 'tokens',
        description: 'DeepSeek-V3 API Key July Spend'
      })
    });

    assert('POST-1', 'Response status is 201 Created', postRes.status === 201);
    const postData = await postRes.json();
    assert('POST-2', 'Returns correct provider', postData.provider === 'deepseek');
    assert('POST-3', 'Returns correct cost_usd', Number(postData.cost_usd) === 15.50);
    assert('POST-4', 'Returns correct quantity', Number(postData.quantity) === 5000000);

    // Test UPSERT ON CONFLICT update
    console.log('\nTesting UPSERT ON CONFLICT update...');
    const upsertRes = await fetch(`${baseUrl}/api/manual-spend`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'deepseek',
        date_bucket: '2026-07-12',
        cost_usd: '18.25', // updated cost
        quantity: '6000000', // updated quantity
        unit: 'tokens',
        description: 'Updated DeepSeek July Spend'
      })
    });
    assert('UPSERT-1', 'UPSERT response status is 201', upsertRes.status === 201);
    const upsertData = await upsertRes.json();
    assert('UPSERT-2', 'UPSERT updates cost correctly', Number(upsertData.cost_usd) === 18.25);
    assert('UPSERT-3', 'UPSERT updates quantity correctly', Number(upsertData.quantity) === 6000000);

    // 3. Test GET /api/manual-spend
    console.log('\nTesting GET /api/manual-spend...');
    const getRes = await fetch(`${baseUrl}/api/manual-spend`, {
      method: 'GET',
      headers: authHeaders
    });
    assert('GET-1', 'GET response status is 200', getRes.status === 200);
    const getData = await getRes.json();
    assert('GET-2', 'GET returns exactly 1 row', getData.length === 1);
    assert('GET-3', 'Row matches updated details', 
      getData[0].provider === 'deepseek' && Number(getData[0].cost_usd) === 18.25);

    // 4. Test DELETE /api/manual-spend/:id
    console.log('\nTesting DELETE /api/manual-spend/:id...');
    const deleteRes = await fetch(`${baseUrl}/api/manual-spend/${postData.id}`, {
      method: 'DELETE',
      headers: authHeaders
    });
    assert('DELETE-1', 'DELETE response status is 200', deleteRes.status === 200);
    const deleteData = await deleteRes.json();
    assert('DELETE-2', 'DELETE returns success', deleteData.success === true);

    const getRes2 = await fetch(`${baseUrl}/api/manual-spend`, {
      method: 'GET',
      headers: authHeaders
    });
    const getData2 = await getRes2.json();
    assert('DELETE-3', 'Records are cleared from DB', getData2.length === 0);

  } catch (err) {
    console.error('Manual Spend test execution failed:', err.message);
    testPassed = false;
  } finally {
    if (orgId) {
      console.log('\nCleaning up E2E test organization from DB...');
      try {
        await pool.query("DELETE FROM organizations WHERE id = $1", [orgId]);
      } catch (err) {
        console.error('Teardown failed:', err.message);
      }
    }

    await pool.end();

    console.log('\n=========================================');
    if (testPassed) {
      console.log('ALL MANUAL SPEND TESTS PASSED! ✓');
      process.exit(0);
    } else {
      console.error('MANUAL SPEND TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
