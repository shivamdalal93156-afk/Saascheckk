import app from '../src/app.js';
import { pool } from '../src/config/db.js';
import jwt from 'jsonwebtoken';
import http from 'http';

const tablesToHarden = [
  'batch_jobs',
  'eval_runs',
  'eval_tasks',
  'invites',
  'model_benchmark_scores',
  'model_pricing',
  'prompt_embeddings',
  'schema_migrations',
  'shadow_reasoning_effort_log',
  'shadow_routing_log',
  'skill_suggestions',
  'team_routes',
  'teams',
  'user_roles',
  'waste_ledger',
  'weekly_digests'
];

async function runE2ETestSuite() {
  console.log('=== SaaSCheck RLS Hardening End-to-End Test Suite ===\n');

  let server;
  const PORT = 5055;
  const BASE_URL = `http://localhost:${PORT}`;

  try {
    // 1. Start test server
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(PORT, resolve));
    console.log(`[PASS] In-memory test server listening on ${BASE_URL}`);

    // 2. Enable RLS on test DB / transaction or table-by-table
    console.log('\n--- Step A: Enabling RLS on all 16 target tables ---');
    for (const table of tablesToHarden) {
      await pool.query(`ALTER TABLE public."${table}" ENABLE ROW LEVEL SECURITY;`);
    }
    console.log(`[PASS] RLS enabled on all ${tablesToHarden.length} tables.`);

    // 3. Test Backend Auth & Org Flow
    console.log('\n--- Step B: Exercising Full Backend Flow with RLS Enabled ---');
    const testEmail = `rls-test-${Date.now()}@example.com`;
    const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail,
        password: 'Password123!',
        org_name: 'RLS Verification Org'
      })
    });

    if (!signupRes.ok) {
      throw new Error(`Signup failed: ${signupRes.status} ${await signupRes.text()}`);
    }
    const signupData = await signupRes.json();
    const token = signupData.token;
    const orgId = signupData.orgId;
    console.log(`[PASS] Admin Signup Succeeded: Org ID ${orgId}`);

    const authHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    };

    // 4. Test Manual Spend CRUD
    console.log('\nTesting Manual Spend API...');
    const spendRes = await fetch(`${BASE_URL}/api/manual-spend`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        provider: 'openai',
        date_bucket: '2026-08-01',
        cost_usd: '42.50',
        quantity: '1000000',
        unit: 'tokens',
        description: 'RLS Test Spend Entry'
      })
    });
    if (!spendRes.ok) throw new Error(`Manual spend POST failed: ${spendRes.status} ${await spendRes.text()}`);
    const spendData = await spendRes.json();
    console.log(`[PASS] Manual Spend POST Created (ID: ${spendData.id})`);

    const spendListRes = await fetch(`${BASE_URL}/api/manual-spend`, { headers: authHeaders });
    const spendList = await spendListRes.json();
    if (spendList.length !== 1 || Number(spendList[0].cost_usd) !== 42.5) {
      throw new Error('Manual spend list verification failed');
    }
    console.log(`[PASS] Manual Spend GET Returned 1 Record ($42.50)`);

    // 5. Test Teams API (reads/writes to public.teams table which now has RLS enabled!)
    console.log('\nTesting Teams API (table: public.teams with RLS ENABLED)...');
    const teamRes = await fetch(`${BASE_URL}/api/teams`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: 'Security Engineering Team' })
    });
    if (!teamRes.ok) throw new Error(`Team creation failed: ${teamRes.status} ${await teamRes.text()}`);
    const teamData = await teamRes.json();
    console.log(`[PASS] Team Created via Backend: ${teamData.name} (ID: ${teamData.id})`);

    const teamListRes = await fetch(`${BASE_URL}/api/teams`, { headers: authHeaders });
    const teamList = await teamListRes.json();
    if (!Array.isArray(teamList) || teamList.length === 0) {
      throw new Error('Team list fetch failed');
    }
    console.log(`[PASS] Teams GET Returned ${teamList.length} Team(s)`);

    // 6. Test Invites API (reads/writes to public.invites and public.user_roles with RLS ENABLED)
    console.log('\nTesting Invites API (tables: public.invites, public.user_roles with RLS ENABLED)...');
    const devEmail = `dev-${Date.now()}@example.com`;
    const inviteRes = await fetch(`${BASE_URL}/api/invites`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ email: devEmail, role: 'developer', team_id: teamData.id })
    });
    if (!inviteRes.ok) throw new Error(`Invite creation failed: ${inviteRes.status} ${await inviteRes.text()}`);
    const inviteData = await inviteRes.json();
    console.log(`[PASS] Developer Invite Created with Token: ${inviteData.invite_token.slice(0, 8)}...`);

    const acceptRes = await fetch(`${BASE_URL}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invite_token: inviteData.invite_token,
        password: 'DevPassword123!'
      })
    });
    if (!acceptRes.ok) throw new Error(`Accept invite failed: ${acceptRes.status} ${await acceptRes.text()}`);
    const devSession = await acceptRes.json();
    console.log(`[PASS] Developer Accepted Invite & Role Created: ${devSession.role}`);

    // 7. Test Dashboard Rollup & Usage Logs
    console.log('\nTesting Dashboard Rollup...');
    const rollupRes = await fetch(`${BASE_URL}/api/dashboard/rollup`, { headers: authHeaders });
    if (!rollupRes.ok) throw new Error(`Rollup failed: ${rollupRes.status}`);
    const rollupData = await rollupRes.json();
    console.log(`[PASS] Dashboard Rollup retrieved successfully: total spend = $${rollupData.total_spend || 0}`);

    // 8. Test Model Benchmark & Pricing Reads (tables: model_pricing, model_benchmark_scores with RLS ENABLED)
    console.log('\nTesting Backend queries to model_pricing and model_benchmark_scores with RLS ENABLED...');
    const pricingDbRes = await pool.query('SELECT COUNT(*) AS count FROM public.model_pricing');
    const benchmarkDbRes = await pool.query('SELECT COUNT(*) AS count FROM public.model_benchmark_scores');
    console.log(`[PASS] Backend Pool query model_pricing: ${pricingDbRes.rows[0].count} rows`);
    console.log(`[PASS] Backend Pool query model_benchmark_scores: ${benchmarkDbRes.rows[0].count} rows`);

    // 9. Teardown test org
    console.log('\nCleaning up test organization...');
    await pool.query('DELETE FROM organizations WHERE id = $1', [orgId]);
    console.log('[PASS] Cleanup complete.');

    console.log('\n======================================================');
    console.log('ALL BACKEND E2E CHECKS PASSED WITH RLS ENABLED ON ALL TABLES! ✓');
    console.log('======================================================');

  } catch (err) {
    console.error('\n[E2E TEST FAILURE]:', err);
  } finally {
    if (server) {
      server.close();
    }
    await pool.end();
  }
}

runE2ETestSuite();
