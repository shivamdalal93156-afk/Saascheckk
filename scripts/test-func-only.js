import { query } from '../src/config/db.js';

async function test() {
  const orgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';
  await query('BEGIN');
  await query('CREATE INDEX idx_test_infra_func ON infra_usage (org_id, ((date_bucket::timestamp)))');
  await query('ANALYZE infra_usage');
  await query('SET enable_seqscan = off');

  console.log('\n--- Testing with date_bucket::timestamp with func index ONLY ---');
  // Drop idx_infra_usage_query temporarily to see if it picks idx_test_infra_func
  await query('DROP INDEX idx_infra_usage_query');

  let r = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend 
    FROM infra_usage 
    WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'
  `, [orgId]);
  r.rows.forEach(x => console.log(x['QUERY PLAN']));

  await query('ROLLBACK');
  process.exit(0);
}

test().catch(err => {
  console.error(err);
  query('ROLLBACK').finally(() => process.exit(1));
});
