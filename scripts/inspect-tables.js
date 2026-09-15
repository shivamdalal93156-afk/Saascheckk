import { query } from '../src/config/db.js';

async function main() {
  const tables = ['proxy_routes', 'user_roles', 'developer_keys', 'infra_usage', 'manual_spend'];
  for (const t of tables) {
    console.log(`\n=== TABLE: ${t} ===`);
    const cols = await query('SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1', [t]);
    console.log('Columns:', cols.rows.map(c => `${c.column_name}:${c.data_type}`).join(', '));
    const idx = await query('SELECT indexname, indexdef FROM pg_indexes WHERE tablename = $1', [t]);
    console.log('Indexes:');
    idx.rows.forEach(i => console.log(`  - ${i.indexname}: ${i.indexdef}`));
  }
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
