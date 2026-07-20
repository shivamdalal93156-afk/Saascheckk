import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== Probing loop_resolutions Table Schema & Constraints ===\n');
  try {
    // 1. Get Columns
    const columnsRes = await pool.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'loop_resolutions'
      ORDER BY ordinal_position;
    `);
    console.log('Columns:');
    console.table(columnsRes.rows);

    // 2. Get Constraints
    const constraintsRes = await pool.query(`
      SELECT tc.constraint_name, tc.constraint_type, kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
      WHERE tc.table_schema = 'public' AND tc.table_name = 'loop_resolutions'
      ORDER BY tc.constraint_name, kcu.ordinal_position;
    `);
    console.log('\nConstraints:');
    console.table(constraintsRes.rows);
  } catch (err) {
    console.error('Error probing loop_resolutions table:', err.message);
  } finally {
    await pool.end();
  }
}

main();
