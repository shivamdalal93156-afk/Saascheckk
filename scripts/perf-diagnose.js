import { query } from '../src/config/db.js';
import dotenv from 'dotenv';
dotenv.config();

async function main() {
  console.log('--- TABLES IN DB ---');
  const tablesRes = await query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name");
  console.log(tablesRes.rows.map(r => r.table_name));

  console.log('\n--- FIND ORG WITH DATA ---');
  const orgsWithSpend = await query(`
    SELECT o.id, o.name, 
           (SELECT count(*) FROM prompt_logs WHERE org_id = o.id) as prompt_logs,
           (SELECT count(*) FROM infra_usage WHERE org_id = o.id) as infra_usage,
           (SELECT count(*) FROM manual_spend WHERE org_id = o.id) as manual_spend,
           (SELECT count(*) FROM waste_ledger WHERE org_id = o.id) as waste_ledger
    FROM organizations o
    ORDER BY (
      (SELECT count(*) FROM prompt_logs WHERE org_id = o.id) +
      (SELECT count(*) FROM manual_spend WHERE org_id = o.id) +
      (SELECT count(*) FROM infra_usage WHERE org_id = o.id)
    ) DESC
    LIMIT 5
  `);
  console.log('Top Orgs by data:', orgsWithSpend.rows);

  console.log('\n--- TOTAL TABLE ROW COUNTS ---');
  const totalCounts = await Promise.all([
    query('SELECT count(*) FROM prompt_logs'),
    query('SELECT count(*) FROM infra_usage'),
    query('SELECT count(*) FROM manual_spend'),
    query('SELECT count(*) FROM waste_ledger'),
    query('SELECT count(*) FROM routing_suggestions_log'),
    query('SELECT count(*) FROM developer_keys'),
    query('SELECT count(*) FROM organizations')
  ]);
  console.log({
    prompt_logs: totalCounts[0].rows[0].count,
    infra_usage: totalCounts[1].rows[0].count,
    manual_spend: totalCounts[2].rows[0].count,
    waste_ledger: totalCounts[3].rows[0].count,
    routing_suggestions_log: totalCounts[4].rows[0].count,
    developer_keys: totalCounts[5].rows[0].count,
    organizations: totalCounts[6].rows[0].count
  });

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
