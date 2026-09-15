import { pool } from '../src/config/db.js';

async function main() {
  const res = await pool.query(`
    SELECT column_name, data_type, is_nullable 
    FROM information_schema.columns 
    WHERE table_name = 'infra_usage';
  `);
  console.log('Columns in manual_spend:', res.rows);
  await pool.end();
}

main();
