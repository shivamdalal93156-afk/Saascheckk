import fs from 'fs';
import { query, pool } from '../src/config/db.js';

async function main() {
  const sql = fs.readFileSync('./database/migrations/065_add_manual_task_cap_to_organizations.sql', 'utf8');
  await query(sql);
  console.log('Migration 065 applied successfully!');

  const checkOrg = await query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'organizations' AND column_name = 'manual_task_cap_usd';
  `);
  console.log('Organizations table:');
  console.table(checkOrg.rows);

  const checkLedger = await query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'task_spend_ledger' AND column_name IN ('applicable_cap_usd', 'cap_source');
  `);
  console.log('Task spend ledger table:');
  console.table(checkLedger.rows);

  await pool.end();
}

main().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
