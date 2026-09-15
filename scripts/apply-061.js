import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../src/config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function applyMigration061() {
  const migrationName = '061_add_performance_indexes.sql';
  const sqlPath = path.join(__dirname, '..', 'database', 'migrations', migrationName);
  const sql = fs.readFileSync(sqlPath, 'utf8');

  console.log(`Applying migration: ${migrationName}`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query(
      `INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
      [migrationName]
    );
    await client.query('COMMIT');
    console.log(`Successfully applied and recorded ${migrationName}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`Failed to apply ${migrationName}:`, err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

applyMigration061().catch(err => {
  console.error(err);
  process.exit(1);
});
