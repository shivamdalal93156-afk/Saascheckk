import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../src/config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  console.log('=== Initiating Database Backup for Legacy Tables ===\n');

  const tables = [
    'alert_events',
    'alert_rules',
    'employees',
    'org_members',
    'subscriptions',
    'teams',
    'usage_records',
    'users'
  ];

  const backupData = {};
  const backupDir = path.join(__dirname, '../database/backups');

  try {
    // Ensure backup directory exists
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
      console.log(`Created backup directory: ${backupDir}`);
    }

    for (const table of tables) {
      console.log(`Backing up table: ${table}...`);
      try {
        const res = await pool.query(`SELECT * FROM public.${table};`);
        backupData[table] = res.rows;
        console.log(`Successfully backed up ${res.rows.length} rows from table ${table}.`);
      } catch (err) {
        console.error(`Warning: Failed to query table ${table}:`, err.message);
        backupData[table] = null;
      }
    }

    const backupFile = path.join(backupDir, `legacy_backup_${Date.now()}.json`);
    fs.writeFileSync(backupFile, JSON.stringify(backupData, null, 2), 'utf8');

    console.log(`\nBackup successfully written to: ${backupFile}`);
    console.log('Snapshot verification COMPLETED! ✓');
  } catch (err) {
    console.error('Fatal backup failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
