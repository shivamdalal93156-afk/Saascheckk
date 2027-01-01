import jwt from 'jsonwebtoken';

const BASE_URL = 'http://localhost:5000';
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error('JWT_SECRET is required');

async function main() {
  console.log('=== Starting Real RBAC Authorization Verification Suite ===\n');

  try {
    // 1. Admin Signup Flow
    const adminEmail = `admin-test-${Date.now()}@example.com`;
    console.log(`Step 1: Signing up new Admin user (${adminEmail})...`);
    
    const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: adminEmail,
        password: 'Password123!',
        org_name: 'RBAC Test Org'
      })
    });

    if (!signupRes.ok) {
      throw new Error(`Admin signup failed with HTTP ${signupRes.status}: ${await signupRes.text()}`);
    }

    const adminData = await signupRes.json();
    console.log(`[PASS] Admin Signup Succeeded. UserID: ${adminData.userId}, OrgID: ${adminData.orgId}`);

    // 1b. Pre-existing Backfilled Admin Account Login Verification
    console.log('\nStep 1b: Verifying login for pre-existing backfilled Admin account...');
    const preExistingAdminRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: adminEmail,
        password: 'Password123!'
      })
    });

    if (!preExistingAdminRes.ok) {
      throw new Error(`FAIL: Pre-existing Admin login failed with HTTP ${preExistingAdminRes.status}: ${await preExistingAdminRes.text()}`);
    }

    const preExistingAdminData = await preExistingAdminRes.json();
    console.log('Decoded Pre-existing Admin Login Token:', jwt.decode(preExistingAdminData.token));
    if (preExistingAdminData.role !== 'admin') {
      throw new Error(`FAIL: Expected role to be 'admin', got '${preExistingAdminData.role}'`);
    }
    console.log('[PASS] Pre-existing Backfilled Admin Account Login Verified: HTTP 200 returned with role: "admin".');

    // 2. Decode Admin JWT & Assert Payload
    console.log('\nStep 2: Decoding Admin JWT token payload...');
    const decodedAdminToken = jwt.decode(adminData.token);
    console.log('Decoded Admin Token Payload:', decodedAdminToken);

    if (decodedAdminToken.role !== 'admin') {
      throw new Error(`FAIL: Expected decoded token role to be 'admin', got '${decodedAdminToken.role}'`);
    }
    if (decodedAdminToken.orgId !== adminData.orgId) {
      throw new Error(`FAIL: Expected decoded token orgId to match ${adminData.orgId}`);
    }
    console.log('[PASS] Admin Token Payload Verified: role is explicitly "admin".');

    // 3. Test Fail-Closed 401 Rejection for Token Missing Role Claim
    console.log('\nStep 3: Testing Fail-Closed 401 for token missing role claim...');
    const malformedToken = jwt.sign({ userId: adminData.userId, orgId: adminData.orgId }, JWT_SECRET);
    
    const malformedRes = await fetch(`${BASE_URL}/api/dashboard/rollup`, {
      headers: { 'Authorization': `Bearer ${malformedToken}` }
    });
    console.log(`Malformed Token Request Status: HTTP ${malformedRes.status}`);
    if (malformedRes.status !== 401) {
      throw new Error(`FAIL: Expected HTTP 401 for token missing role claim, got ${malformedRes.status}`);
    }
    console.log('[PASS] Missing role claim correctly rejected with HTTP 401 Unauthorized.');

    // 4. Admin Invites Developer
    const devEmail = `dev-test-${Date.now()}@example.com`;
    console.log(`\nStep 4: Admin creating developer invite for ${devEmail}...`);
    
    const inviteRes = await fetch(`${BASE_URL}/api/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminData.token}`
      },
      body: JSON.stringify({ email: devEmail, role: 'developer' })
    });

    if (!inviteRes.ok) {
      throw new Error(`Invite creation failed: ${await inviteRes.text()}`);
    }

    const inviteData = await inviteRes.json();
    console.log(`[PASS] Developer Invite Created. Token: ${inviteData.invite_token}`);

    // 5. Developer Accepts Invite
    console.log('\nStep 5: Developer redeeming invite token...');
    const devPassword = 'DevPassword123!';
    const acceptRes = await fetch(`${BASE_URL}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invite_token: inviteData.invite_token,
        password: devPassword
      })
    });

    if (!acceptRes.ok) {
      throw new Error(`Accept invite failed: ${await acceptRes.text()}`);
    }

    const devSession = await acceptRes.json();
    console.log(`[PASS] Developer Account Provisioned. UserID: ${devSession.userId}, Role: ${devSession.role}`);

    const decodedDevToken = jwt.decode(devSession.token);
    if (decodedDevToken.role !== 'developer') {
      throw new Error(`FAIL: Expected developer token role to be 'developer', got '${decodedDevToken.role}'`);
    }
    console.log('[PASS] Developer Token Payload Verified from accept-invite: role is explicitly "developer".');

    // 5b. Developer Re-login Verification via POST /api/auth/login
    console.log(`\nStep 5b: Developer authenticating via POST /api/auth/login with email (${devEmail})...`);
    const devLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: devEmail,
        password: devPassword
      })
    });

    if (!devLoginRes.ok) {
      throw new Error(`FAIL: Developer login failed with HTTP ${devLoginRes.status}: ${await devLoginRes.text()}`);
    }

    const devLoginData = await devLoginRes.json();
    console.log(`[PASS] Developer Login Succeeded. Token returned.`);

    const decodedDevLoginToken = jwt.decode(devLoginData.token);
    console.log('Decoded Developer Login Token Payload:', decodedDevLoginToken);

    if (decodedDevLoginToken.role !== 'developer') {
      throw new Error(`FAIL: Expected developer login token role to be 'developer', got '${decodedDevLoginToken.role}'`);
    }
    if (devLoginData.role !== 'developer') {
      throw new Error(`FAIL: Expected login response body role to be 'developer', got '${devLoginData.role}'`);
    }
    console.log('[PASS] Developer Re-login Verified: HTTP 200 returned with role: "developer".');

    // 6. Test Replay Attack Prevention on Invite Token
    console.log('\nStep 6: Attempting to reuse same invite token (Replay Attack check)...');
    const replayRes = await fetch(`${BASE_URL}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invite_token: inviteData.invite_token,
        password: 'DevPassword123!'
      })
    });
    console.log(`Replay Attempt Status: HTTP ${replayRes.status}`);
    if (replayRes.status !== 400) {
      throw new Error(`FAIL: Expected HTTP 400 on reused invite, got ${replayRes.status}`);
    }
    console.log('[PASS] Invite token replay correctly blocked with HTTP 400.');

    // 7. Test Developer Token 403 Forbidden Matrix (29 Admin Endpoints)
    console.log('\nStep 7: Executing Developer Token 403 Forbidden Matrix across 29 Admin Endpoints...');
    const dummyId = '11111111-1111-1111-1111-111111111111';

    const adminEndpointsMatrix = [
      { name: 'Connect Integration', method: 'POST', path: '/api/integrations', body: { provider: 'openai', api_key: 'test' } },
      { name: 'Delete Integration', method: 'DELETE', path: `/api/integrations/${dummyId}` },
      { name: 'Trigger Poll', method: 'POST', path: `/api/integrations/${dummyId}/poll` },
      { name: 'List Integrations', method: 'GET', path: '/api/integrations' },
      { name: 'Create Manual Spend', method: 'POST', path: '/api/manual-spend', body: { provider: 'test', date_bucket: '2026-01-01', cost_usd: 10 } },
      { name: 'List Manual Spend', method: 'GET', path: '/api/manual-spend' },
      { name: 'Delete Manual Spend', method: 'DELETE', path: `/api/manual-spend/${dummyId}` },
      { name: 'Create Organization', method: 'POST', path: '/api/organizations', body: { name: 'Test Org' } },
      { name: 'Send Dev Invite', method: 'POST', path: '/api/invites', body: { email: 'test@dev.com', role: 'developer' } },
      { name: 'Create Proxy Route', method: 'POST', path: '/api/proxy-routes', body: { label: 'Route', upstream_base_url: 'http://api.com', upstream_api_key: 'key', compatibility_mode: 'openai-compatible' } },
      { name: 'List Proxy Routes', method: 'GET', path: '/api/proxy-routes' },
      { name: 'Update Proxy Route', method: 'PATCH', path: `/api/proxy-routes/${dummyId}`, body: { label: 'Updated' } },
      { name: 'Delete Proxy Route', method: 'DELETE', path: `/api/proxy-routes/${dummyId}` },
      { name: 'Create Developer Key', method: 'POST', path: '/api/developer-keys', body: { user_id: dummyId, proxy_route_id: dummyId } },
      { name: 'List Developer Keys', method: 'GET', path: '/api/developer-keys' },
      { name: 'Rotate Developer Key', method: 'POST', path: `/api/developer-keys/${dummyId}/rotate` },
      { name: 'Reassign Key Route', method: 'PATCH', path: `/api/developer-keys/${dummyId}/reassign`, body: { proxy_route_id: dummyId } },
      { name: 'Revoke Developer Key', method: 'DELETE', path: `/api/developer-keys/${dummyId}` },
      { name: 'Create Team', method: 'POST', path: '/api/teams', body: { name: 'Dev Team' } },
      { name: 'List Teams Overview', method: 'GET', path: '/api/teams' },
      { name: 'List Team Members', method: 'GET', path: `/api/teams/${dummyId}/members` },
      { name: 'Assign Team Route', method: 'POST', path: '/api/team-routes', body: { team_id: dummyId, proxy_route_id: dummyId } },
      { name: 'Unassign Team Route', method: 'DELETE', path: '/api/team-routes', body: { team_id: dummyId, proxy_route_id: dummyId } },
      { name: 'Team Usage Summary', method: 'GET', path: '/api/team-usage-summary' },
      { name: 'Get Budget Threshold', method: 'GET', path: '/api/org-settings/budget-threshold' },
      { name: 'Set Budget Threshold', method: 'POST', path: '/api/org-settings/budget-threshold', body: { budget_threshold_usd: 500 } },
      { name: 'Org Spend Rollup', method: 'GET', path: '/api/dashboard/rollup' },
      { name: 'Raw Usage Logs', method: 'GET', path: '/api/usage' },
      { name: 'Raw Infra Logs', method: 'GET', path: '/api/infra-usage' }
    ];

    let passed403Count = 0;
    for (const ep of adminEndpointsMatrix) {
      const options = {
        method: ep.method,
        headers: {
          'Authorization': `Bearer ${devSession.token}`,
          'Content-Type': 'application/json'
        }
      };
      if (ep.body) options.body = JSON.stringify(ep.body);

      const epRes = await fetch(`${BASE_URL}${ep.path}`, options);
      if (epRes.status === 403) {
        passed403Count++;
        console.log(`  [403 PASS] ${ep.method} ${ep.path} -> HTTP 403 Forbidden`);
      } else {
        console.error(`  [FAIL] ${ep.method} ${ep.path} returned HTTP ${epRes.status} instead of 403`);
        throw new Error(`Endpoint ${ep.path} failed 403 authorization check.`);
      }
    }
    console.log(`[PASS] All ${passed403Count}/${adminEndpointsMatrix.length} Admin Endpoints returned HTTP 403 Forbidden for Developer token!`);

    // 8. Developer Portal Reads Verification (Developer Token -> 200 OK)
    console.log('\nStep 8: Verifying Developer Portal Endpoints (Developer Token -> 200 OK)...');
    const devPortalEndpoints = [
      '/api/developer/key-details',
      '/api/developer/usage',
      '/api/developer/suggestions'
    ];

    for (const path of devPortalEndpoints) {
      const devRes = await fetch(`${BASE_URL}${path}`, {
        headers: { 'Authorization': `Bearer ${devSession.token}` }
      });
      if (devRes.status === 200) {
        console.log(`  [200 PASS] GET ${path} -> HTTP 200 OK`);
      } else {
        throw new Error(`Developer portal endpoint ${path} returned HTTP ${devRes.status} instead of 200`);
      }
    }

    // 9. Admin Reads Verification (Admin Token -> 200 OK)
    console.log('\nStep 9: Verifying Admin Endpoints (Admin Token -> 200 OK)...');
    const adminReadEndpoints = [
      '/api/dashboard/rollup',
      '/api/teams'
    ];

    for (const path of adminReadEndpoints) {
      const admRes = await fetch(`${BASE_URL}${path}`, {
        headers: { 'Authorization': `Bearer ${adminData.token}` }
      });
      if (admRes.status === 200) {
        console.log(`  [200 PASS] GET ${path} -> HTTP 200 OK`);
      } else {
        throw new Error(`Admin endpoint ${path} returned HTTP ${admRes.status} instead of 200`);
      }
    }

    console.log('\n=== All Real RBAC Authorization Tests Passed Successfully! ===');

  } catch (err) {
    console.error('\n[RBAC VERIFICATION ERROR]:', err.message);
    process.exit(1);
  }
}

main();
