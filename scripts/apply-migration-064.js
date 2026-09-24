import fs from 'fs';
import { query, pool } from '../src/config/db.js';

async function main() {
  const sql = fs.readFileSync('./database/migrations/064_add_spend_guard_alert_cooldown.sql', 'utf8');
  await query(sql);
  console.log('Migration 064 applied successfully!');

  const check = await query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'task_spend_ledger' AND column_name = 'alert_sent_at';
  `);
  console.table(check.rows);
  await pool.end();
}

main().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
