import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== Seeding schema_migrations Table ===\n');
  try {
    const applied = ['011_add_cost_is_estimated.sql', '012_generalize_proxy_schema.sql'];
    for (const migration of applied) {
      console.log(`Seeding ${migration} as applied...`);
      await pool.query(
        `INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
        [migration]
      );
    }
    console.log('Done!');
  } catch (err) {
    console.error('Error seeding migrations:', err.message);
  } finally {
    await pool.end();
  }
}

main();
