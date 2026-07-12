import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== Database Cleanup Pipeline ===\n');

  try {
    // 1. Row counts before cleanup
    const orgCountBefore = await pool.query("SELECT count(*) FROM organizations");
    const intCountBefore = await pool.query("SELECT count(*) FROM integrations");
    const usageCountBefore = await pool.query("SELECT count(*) FROM provider_usage");
    const infraCountBefore = await pool.query("SELECT count(*) FROM infra_usage");

    console.log('Row counts BEFORE cleanup:');
    console.log(`- organizations: ${orgCountBefore.rows[0].count}`);
    console.log(`- integrations: ${intCountBefore.rows[0].count}`);
    console.log(`- provider_usage: ${usageCountBefore.rows[0].count}`);
    console.log(`- infra_usage: ${infraCountBefore.rows[0].count}`);

    // 2. Perform Cascade Delete on E2E test organizations (Vercel and GitHub)
    console.log('\nDeleting test organizations matching "E2E Vercel%" and "E2E GitHub%"...');
    const deleteRes = await pool.query(
      "DELETE FROM organizations WHERE name LIKE 'E2E Vercel%' OR name LIKE 'E2E GitHub%'"
    );
    console.log(`Deleted ${deleteRes.rowCount} test organizations.`);

    // 3. Row counts after cleanup
    const orgCountAfter = await pool.query("SELECT count(*) FROM organizations");
    const intCountAfter = await pool.query("SELECT count(*) FROM integrations");
    const usageCountAfter = await pool.query("SELECT count(*) FROM provider_usage");
    const infraCountAfter = await pool.query("SELECT count(*) FROM infra_usage");

    console.log('\nRow counts AFTER cleanup:');
    console.log(`- organizations: ${orgCountAfter.rows[0].count}`);
    console.log(`- integrations: ${intCountAfter.rows[0].count}`);
    console.log(`- provider_usage: ${usageCountAfter.rows[0].count}`);
    console.log(`- infra_usage: ${infraCountAfter.rows[0].count}`);

  } catch (err) {
    console.error('Cleanup failed:', err.message);
  } finally {
    await pool.end();
  }
}

main();
