import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== Database RLS Cross-Tenant Test Suite ===\n');

  const client = await pool.connect();

  try {
    // Start transactional test block
    await client.query('BEGIN');

    // 1. Setup Mock Users in auth.users
    const userA = '11111111-1111-1111-1111-111111111111';
    const userB = '22222222-2222-2222-2222-222222222222';

    await client.query(`
      INSERT INTO auth.users (id, email, role, is_sso_user, is_anonymous)
      VALUES 
        ($1, 'userA@test.com', 'authenticated', false, false),
        ($2, 'userB@test.com', 'authenticated', false, false)
    `, [userA, userB]);
    console.log('Inserted mock auth.users (User A & User B)');

    // 2. Setup Organizations (Trigger will write team_members automatically)
    const orgA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const orgB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    await client.query(`
      INSERT INTO organizations (id, name, owner_id)
      VALUES 
        ($1, 'Organization A', $2),
        ($3, 'Organization B', $4)
    `, [orgA, userA, orgB, userB]);
    console.log('Inserted Organizations (Org A owned by User A, Org B owned by User B)');

    // Verify trigger auto-inserted owner rows into team_members
    const membersRes = await client.query('SELECT org_id, user_id, role FROM team_members');
    console.log('Membership records created by database trigger:');
    console.table(membersRes.rows);

    // 3. Setup Integrations, provider_usage, and infra_usage records
    const intA = 'a1111111-1111-1111-1111-111111111111';
    const intB = 'b2222222-2222-2222-2222-222222222222';

    await client.query(`
      INSERT INTO integrations (id, org_id, provider, encrypted_api_key)
      VALUES 
        ($1, $2, 'openai', 'mock-encrypted-key-A'),
        ($3, $4, 'openai', 'mock-encrypted-key-B')
    `, [intA, orgA, intB, orgB]);

    await client.query(`
      INSERT INTO provider_usage (org_id, integration_id, provider, provider_workspace_id, provider_key_id, model, date_bucket, input_tokens, output_tokens, cost_usd, raw_response_json)
      VALUES 
        ($1, $2, 'openai', 'proj_A', 'key_A', 'gpt-4o', '2026-07-12', 1000, 200, 0.05, '{}'),
        ($3, $4, 'openai', 'proj_B', 'key_B', 'gpt-4o', '2026-07-12', 2000, 400, 0.10, '{}')
    `, [orgA, intA, orgB, intB]);

    await client.query(`
      INSERT INTO infra_usage (org_id, integration_id, provider, resource_or_sku, date_bucket, quantity, unit, cost_usd, raw_response_json)
      VALUES 
        ($1, $2, 'vercel', 'Function CPU', '2026-07-12', 100, 'units', 0.5, '{}'),
        ($3, $4, 'vercel', 'Function CPU', '2026-07-12', 200, 'units', 1.0, '{}')
    `, [orgA, intA, orgB, intB]);

    console.log('Inserted mock integrations, provider_usage, and infra_usage data for both Orgs.\n');

    // =====================================================================
    // TEST RUN 1: Query database as USER A (org_id = Org A)
    // =====================================================================
    console.log('--------------------------------------------------');
    console.log('TEST 1: Simulating queries as User A (Sub claim: 11111111-...)');
    console.log('--------------------------------------------------');
    
    // Set PostgreSQL Role and session claims context for User A
    await client.query("SET ROLE authenticated");
    await client.query(
      `SET LOCAL request.jwt.claims = '{"sub": "${userA}", "role": "authenticated"}'`
    );

    // Fetch orgs
    const orgsA = await client.query("SELECT id, name FROM organizations");
    console.log(`User A SELECT from organizations: returned ${orgsA.rows.length} rows.`);
    console.table(orgsA.rows);

    // Fetch integrations
    const intsA = await client.query("SELECT id, org_id, provider FROM integrations");
    console.log(`User A SELECT from integrations (unscoped): returned ${intsA.rows.length} rows.`);
    console.table(intsA.rows);

    // Fetch provider_usage
    const usageA = await client.query("SELECT model, date_bucket::text, cost_usd::numeric FROM provider_usage");
    console.log(`User A SELECT from provider_usage (unscoped): returned ${usageA.rows.length} rows.`);
    console.table(usageA.rows);

    // Fetch infra_usage
    const infraA = await client.query("SELECT resource_or_sku, date_bucket::text, cost_usd::numeric FROM infra_usage");
    console.log(`User A SELECT from infra_usage (unscoped): returned ${infraA.rows.length} rows.`);
    console.table(infraA.rows);

    // Explicit Cross-Tenant UUID Queries
    console.log('\n--- EXPLICIT CROSS-TENANT DIRECT ID LOOKUPS AS USER A ---');
    
    const crossInts = await client.query("SELECT id, org_id, provider FROM integrations WHERE org_id = $1", [orgB]);
    console.log(`User A SELECT integrations WHERE org_id = Org B (${orgB}): returned ${crossInts.rows.length} rows.`);

    const crossUsage = await client.query("SELECT model FROM provider_usage WHERE org_id = $1", [orgB]);
    console.log(`User A SELECT provider_usage WHERE org_id = Org B (${orgB}): returned ${crossUsage.rows.length} rows.`);

    const crossInfra = await client.query("SELECT resource_or_sku FROM infra_usage WHERE org_id = $1", [orgB]);
    console.log(`User A SELECT infra_usage WHERE org_id = Org B (${orgB}): returned ${crossInfra.rows.length} rows.`);
    console.log('---------------------------------------------------------\n');

    // =====================================================================
    // TEST RUN 2: Query database as USER B (org_id = Org B)
    // =====================================================================
    console.log('\n--------------------------------------------------');
    console.log('TEST 2: Simulating queries as User B (Sub claim: 22222222-...)');
    console.log('--------------------------------------------------');

    // Reset role back to postgres to reset configuration, then set claims for User B
    await client.query("RESET ROLE");
    await client.query("SET ROLE authenticated");
    await client.query(
      `SET LOCAL request.jwt.claims = '{"sub": "${userB}", "role": "authenticated"}'`
    );

    // Fetch orgs
    const orgsB = await client.query("SELECT id, name FROM organizations");
    console.log(`User B SELECT from organizations: returned ${orgsB.rows.length} rows.`);
    console.table(orgsB.rows);

    // Fetch integrations
    const intsB = await client.query("SELECT id, org_id, provider FROM integrations");
    console.log(`User B SELECT from integrations: returned ${intsB.rows.length} rows.`);
    console.table(intsB.rows);

    // Fetch provider_usage
    const usageB = await client.query("SELECT model, date_bucket::text, cost_usd::numeric FROM provider_usage");
    console.log(`User B SELECT from provider_usage: returned ${usageB.rows.length} rows.`);
    console.table(usageB.rows);

    // Fetch infra_usage
    const infraB = await client.query("SELECT resource_or_sku, date_bucket::text, cost_usd::numeric FROM infra_usage");
    console.log(`User B SELECT from infra_usage: returned ${infraB.rows.length} rows.`);
    console.table(infraB.rows);

    // Rollback transaction to clean the database
    console.log('\nRolling back transaction to restore database state...');
    await client.query('ROLLBACK');
    console.log('Rollback complete! No test rows persisted.');

  } catch (err) {
    console.error('Test execution failed:', err.message);
    try {
      await client.query('ROLLBACK');
    } catch {}
  } finally {
    client.release();
    await pool.end();
  }
}

main();
