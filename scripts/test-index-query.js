import { query } from '../src/config/db.js';

async function main() {
  const orgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';
  await query('SET enable_seqscan = off');

  console.log('--- 1. date_bucket::timestamp >= CURRENT_DATE - INTERVAL \'7 days\' ---');
  let res = await query(`EXPLAIN SELECT * FROM infra_usage WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'`, [orgId]);
  res.rows.forEach(r => console.log(r['QUERY PLAN']));

  console.log('\n--- 2. date_bucket >= CURRENT_DATE - INTERVAL \'7 days\' ---');
  res = await query(`EXPLAIN SELECT * FROM infra_usage WHERE org_id = $1 AND date_bucket >= CURRENT_DATE - INTERVAL '7 days'`, [orgId]);
  res.rows.forEach(r => console.log(r['QUERY PLAN']));

  console.log('\n--- 3. date_bucket >= (CURRENT_DATE - INTERVAL \'7 days\')::date ---');
  res = await query(`EXPLAIN SELECT * FROM infra_usage WHERE org_id = $1 AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date`, [orgId]);
  res.rows.forEach(r => console.log(r['QUERY PLAN']));

  console.log('\n--- 4. date_bucket >= CURRENT_DATE - 7 ---');
  res = await query(`EXPLAIN SELECT * FROM infra_usage WHERE org_id = $1 AND date_bucket >= CURRENT_DATE - 7`, [orgId]);
  res.rows.forEach(r => console.log(r['QUERY PLAN']));

  await query('SET enable_seqscan = on');
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
