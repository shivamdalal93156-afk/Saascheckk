import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== Listing All Public Tables in the Database ===\n');
  try {
    const res = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
      ORDER BY table_name;
    `);
    console.log('All Tables:');
    console.table(res.rows);
  } catch (err) {
    console.error('Error listing tables:', err.message);
  } finally {
    await pool.end();
  }
}

main();
