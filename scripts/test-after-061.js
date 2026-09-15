import { query } from '../src/config/db.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

async function main() {
  await query('SET enable_seqscan = off');

  console.log('--- 1. infra_usage with date_bucket::timestamp (functional index) ---');
  let r1 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend 
    FROM public.infra_usage 
    WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'
  `, [ORG_ID]);
  r1.rows.forEach(x => console.log(x['QUERY PLAN']));

  console.log('\n--- 2. infra_usage with date_bucket >= (CURRENT_DATE - INTERVAL \'7 days\')::date (plain index) ---');
  let r2 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend 
    FROM public.infra_usage 
    WHERE org_id = $1 AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date
  `, [ORG_ID]);
  r2.rows.forEach(x => console.log(x['QUERY PLAN']));

  console.log('\n--- 3. manual_spend with date_bucket::timestamp (functional index) ---');
  let r3 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend 
    FROM public.manual_spend 
    WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'
  `, [ORG_ID]);
  r3.rows.forEach(x => console.log(x['QUERY PLAN']));

  console.log('\n--- 4. manual_spend with date_bucket >= (CURRENT_DATE - INTERVAL \'7 days\')::date (plain index) ---');
  let r4 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend 
    FROM public.manual_spend 
    WHERE org_id = $1 AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date
  `, [ORG_ID]);
  r4.rows.forEach(x => console.log(x['QUERY PLAN']));

  await query('SET enable_seqscan = on');
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
