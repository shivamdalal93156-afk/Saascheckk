import { query } from '../src/config/db.js';

async function test() {
  const orgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';
  await query('BEGIN');
  await query('DROP INDEX idx_manual_spend_org');
  await query('CREATE INDEX idx_manual_spend_org_date ON manual_spend (org_id, date_bucket)');
  await query('ANALYZE manual_spend');
  await query('SET enable_seqscan = off');

  console.log('\n--- with idx_manual_spend_org_date: date_bucket >= (CURRENT_DATE - INTERVAL \'7 days\')::date ---');
  let r = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend 
    FROM manual_spend 
    WHERE org_id = $1 AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date
  `, [orgId]);
  r.rows.forEach(x => console.log(x['QUERY PLAN']));

  await query('ROLLBACK');
  process.exit(0);
}

test().catch(err => {
  console.error(err);
  query('ROLLBACK').finally(() => process.exit(1));
});
