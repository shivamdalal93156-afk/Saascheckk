import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { query, pool } from '../src/config/db.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function applyMigration066() {
  console.log('--- Applying Migration 066: Add manual_task_cap_usd to developer_keys ---');
  const sqlPath = path.resolve(__dirname, '../database/migrations/066_add_manual_task_cap_to_developer_keys.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  try {
    await query(sql);
    console.log('Migration 066 executed successfully.');

    // Verify column exists in information_schema
    const checkRes = await query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' 
        AND table_name = 'developer_keys' 
        AND column_name = 'manual_task_cap_usd';
    `);

    console.log('Verification check result:');
    console.table(checkRes.rows);

    if (checkRes.rows.length === 0) {
      throw new Error('Column manual_task_cap_usd was not found on developer_keys!');
    }

    console.log('✅ Migration 066 verified on live database.');
  } catch (err) {
    console.error('❌ Migration 066 failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

applyMigration066();
