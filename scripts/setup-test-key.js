import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== SaaSCheck Test Developer Key Setup ===');
  try {
    // 1. Fetch the first organization
    const orgRes = await pool.query('SELECT id, name FROM organizations ORDER BY created_at ASC LIMIT 1');
    if (orgRes.rows.length === 0) {
      console.error('Error: No organizations found in the database. Please create an organization first.');
      process.exit(1);
    }
    const org = orgRes.rows[0];
    console.log(`Targeting Organization: "${org.name}" (ID: ${org.id})`);

    // 2. Insert test developer key
    const testKey = process.env.SAASCHECK_TEST_DEV_KEY;
    if (!testKey) throw new Error('Set SAASCHECK_TEST_DEV_KEY in your local environment');
    await pool.query(
      `INSERT INTO developer_keys (org_id, developer_name, api_key) 
       VALUES ($1, 'Alice', $2) 
       ON CONFLICT (api_key) DO UPDATE SET developer_name = 'Alice'`,
      [org.id, testKey]
    );

    console.log(`\n[SUCCESS] Test developer key setup complete!`);
    console.log(`Developer: Alice`);
  } catch (err) {
    console.error('Setup failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
