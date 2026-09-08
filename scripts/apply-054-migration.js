import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../src/config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function apply054() {
  console.log('=== Applying Migration 054_enable_rls_all_tables.sql ===\n');

  const client = await pool.connect();
  try {
    const sqlPath = path.resolve(__dirname, '../database/migrations/054_enable_rls_all_tables.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    console.log('Executing SQL statements:');
    console.log(sql);

    await client.query('BEGIN');
    await client.query(sql);
    await client.query(`
      INSERT INTO schema_migrations (name, applied_at)
      VALUES ('054_enable_rls_all_tables.sql', now())
      ON CONFLICT (name) DO UPDATE SET applied_at = now();
    `);
    await client.query('COMMIT');

    console.log('\n[SUCCESS] Migration 054 applied and logged to schema_migrations successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[ERROR] Failed to apply migration 054:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

apply054();
