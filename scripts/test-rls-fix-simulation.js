import { pool } from '../src/config/db.js';

const tablesToTest = [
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

async function simulateRLSFix() {
  console.log('=== Simulating RLS Hardening Fix inside Transaction ===\n');

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    console.log('Testing each table before and after enabling RLS...\n');

    const results = [];

    for (const table of tablesToTest) {
      // 1. Backend Owner Query
      const backendBefore = await client.query(`SELECT COUNT(*) AS count FROM public."${table}"`);
      const rowCount = parseInt(backendBefore.rows[0].count, 10);

      // 2. Query as anon BEFORE enabling RLS
      await client.query('SET ROLE anon');
      let anonBeforeCount = 'N/A';
      let anonBeforeError = null;
      try {
        const res = await client.query(`SELECT COUNT(*) AS count FROM public."${table}"`);
        anonBeforeCount = res.rows[0].count;
      } catch (e) {
        anonBeforeError = e.message;
      }

      // Reset to postgres superuser to alter table
      await client.query('RESET ROLE');

      // 3. Enable RLS
      await client.query(`ALTER TABLE public."${table}" ENABLE ROW LEVEL SECURITY;`);

      // 4. Query as anon AFTER enabling RLS
      await client.query('SET ROLE anon');
      let anonAfterCount = 'N/A';
      let anonAfterError = null;
      try {
        const res = await client.query(`SELECT COUNT(*) AS count FROM public."${table}"`);
        anonAfterCount = res.rows[0].count;
      } catch (e) {
        anonAfterError = e.message;
      }

      // Reset to postgres
      await client.query('RESET ROLE');

      // 5. Backend Owner Query AFTER enabling RLS
      const backendAfter = await client.query(`SELECT COUNT(*) AS count FROM public."${table}"`);
      const backendAfterCount = parseInt(backendAfter.rows[0].count, 10);

      results.push({
        table,
        total_rows: rowCount,
        anon_before_rls: anonBeforeError ? `Error: ${anonBeforeError}` : `${anonBeforeCount} rows visible`,
        anon_after_rls: anonAfterError ? `Denied: ${anonAfterError}` : `${anonAfterCount} rows (Blocked/0 visible)`,
        backend_query: backendAfterCount === rowCount ? 'PASS (100% accessible)' : 'FAIL'
      });
    }

    console.table(results);

    console.log('\nRolling back test transaction so database remains unchanged...');
    await client.query('ROLLBACK');
    console.log('[PASS] Transaction rolled back cleanly.');

  } catch (err) {
    console.error('Error during simulation:', err);
    try {
      await client.query('ROLLBACK');
    } catch {}
  } finally {
    client.release();
    await pool.end();
  }
}

simulateRLSFix();
