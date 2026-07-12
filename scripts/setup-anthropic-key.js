import { pool } from '../src/config/db.js';
import { encrypt } from '../src/config/encrypt.js';

async function main() {
  console.log('=== SaaSCheck Real Anthropic Integration Key Setup ===');

  const apiKeyArg = process.argv[2] || process.env.ANTHROPIC_ADMIN_KEY;
  if (!apiKeyArg || !apiKeyArg.trim()) {
    console.error('\nError: Please provide your Anthropic API key as an argument or in the ANTHROPIC_ADMIN_KEY environment variable.');
    console.error('Usage: node scripts/setup-anthropic-key.js <your_real_anthropic_api_key>');
    process.exit(1);
  }

  const cleanKey = apiKeyArg.trim();

  try {
    // 1. Fetch first organization
    const orgRes = await pool.query('SELECT id, name FROM organizations ORDER BY created_at ASC LIMIT 1');
    if (orgRes.rows.length === 0) {
      console.error('Error: No organizations found in the database. Please create an organization first.');
      process.exit(1);
    }
    const org = orgRes.rows[0];
    console.log(`Targeting Organization: "${org.name}" (ID: ${org.id})`);

    // 2. Encrypt and upsert the real integration key
    const encryptedKey = encrypt(cleanKey);
    
    // Check if integration already exists
    const intCheck = await pool.query(
      "SELECT id FROM integrations WHERE org_id = $1 AND provider = 'anthropic'",
      [org.id]
    );

    if (intCheck.rows.length > 0) {
      await pool.query(
        "UPDATE integrations SET encrypted_api_key = $1, updated_at = NOW() WHERE id = $2",
        [encryptedKey, intCheck.rows[0].id]
      );
      console.log(`\n[SUCCESS] Updated existing Anthropic integration key for organization!`);
    } else {
      await pool.query(
        `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
         VALUES ($1, 'anthropic', $2)`,
        [org.id, encryptedKey]
      );
      console.log(`\n[SUCCESS] Configured new Anthropic integration key for organization!`);
    }
  } catch (err) {
    console.error('Setup failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
