import { query } from '../src/config/db.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

async function test() {
  await query('SET enable_seqscan = off;');
  console.log('--- MANUAL_SPEND WITH CURRENT QUERY ---');
  const r1 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend 
    FROM manual_spend 
    WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'
  `, [ORG_ID]);
  r1.rows.forEach(r => console.log(r['QUERY PLAN']));

  console.log('\n--- MANUAL_SPEND WITH NO-CAST (date_bucket >= CURRENT_DATE - 7) ---');
  const r2 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend 
    FROM manual_spend 
    WHERE org_id = $1 AND date_bucket >= CURRENT_DATE - 7
  `, [ORG_ID]);
  r2.rows.forEach(r => console.log(r['QUERY PLAN']));

  await query('SET enable_seqscan = on;');
  process.exit(0);
}

test().catch(console.error);
