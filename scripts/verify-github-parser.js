import { pool } from '../src/config/db.js';
import { pollGitHubUsage as pollGitHub } from '../src/services/github.js';

// Setup global mock for fetch to intercept poller requests
let mockPayload = [];
globalThis.fetch = async (url) => {
  console.log(`[Mock Fetch] Intercepted request to: ${url}`);
  return {
    ok: true,
    text: async () => JSON.stringify({ usageItems: mockPayload })
  };
};

async function main() {
  console.log('=== GitHub Poller Parser & Upsert Test Suite ===\n');

  let orgId = '';
  let integrationId = '';
  let testPassed = true;

  try {
    // 1. Setup Test Database Baseline
    console.log('Setting up temporary E2E test organization and integration...');
    const orgRes = await pool.query(
      "INSERT INTO organizations (name) VALUES ('E2E GitHub Parser Org') RETURNING id"
    );
    orgId = orgRes.rows[0].id;

    const intRes = await pool.query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
       VALUES ($1, 'github', 'mock-encrypted-key') RETURNING id`,
      [orgId]
    );
    integrationId = intRes.rows[0].id;

    console.log(`Created Org: ${orgId}`);
    console.log(`Created Integration: ${integrationId}\n`);

    // 2. Define the Mock Payload items
    // Item 1: Standard SKU (Actions Linux)
    const itemActionsLinux = {
      date: '2026-07-01',
      product: 'Actions',
      sku: 'Actions Linux',
      quantity: 100,
      unitType: 'minutes',
      netAmount: 0.80
    };

    // Item 2: Standard SKU (Copilot Seats)
    const itemCopilot = {
      date: '2026-07-01',
      product: 'Copilot',
      sku: 'Copilot Seats',
      quantity: 10,
      unitType: 'seats',
      netAmount: 190.00
    };

    // Item 3: Missing netAmount entirely
    const itemMissingCost = {
      date: '2026-07-01',
      product: 'Actions',
      sku: 'Actions Windows',
      quantity: 50,
      unitType: 'minutes'
      // netAmount is missing
    };

    // Item 4: Discount present (netAmount !== grossAmount)
    const itemDiscount = {
      date: '2026-07-01',
      product: 'Actions',
      sku: 'Actions macOS',
      quantity: 20,
      unitType: 'minutes',
      grossAmount: 1.60,
      discountAmount: 0.40,
      netAmount: 1.20
    };

    // Item 5: Quantity as a string
    const itemStringQty = {
      date: '2026-07-01',
      product: 'Packages',
      sku: 'Packages Standard',
      quantity: '15.5',
      unitType: 'GB',
      netAmount: 3.875
    };

    // Item 6: Unknown/Unexpected product SKU
    const itemUnknownProduct = {
      date: '2026-07-01',
      product: 'Mystery Widget',
      sku: 'X-Mystery-SKU',
      quantity: 1,
      unitType: 'widgets',
      netAmount: 5.00
    };

    mockPayload = [
      itemActionsLinux,
      itemCopilot,
      itemMissingCost,
      itemDiscount,
      itemStringQty,
      itemUnknownProduct
    ];

    // 3. Run Parser Logic
    console.log('Running pollGitHubUsage parser logic...');
    const parsedRows = await pollGitHub(
      'mocktoken',
      'Saascheck',
      orgId,
      integrationId,
      '2026-07-01',
      '2026-07-01'
    );

    console.log(`Parsed ${parsedRows.length} rows.\n`);

    // Helper to run assertions
    const assert = (caseNum, description, condition) => {
      if (condition) {
        console.log(`[PASS] Case ${caseNum}: ${description}`);
      } else {
        console.log(`[FAIL] Case ${caseNum}: ${description}`);
        testPassed = false;
      }
    };

    // Test Case 1: Multiple products/SKUs map to right resource_or_sku
    const rowLinux = parsedRows.find(r => r.resource_or_sku === 'Actions Linux');
    const rowCopilot = parsedRows.find(r => r.resource_or_sku === 'Copilot Seats');
    assert(1, 'Multiple products/SKUs mapped correct SkuNames', !!rowLinux && !!rowCopilot);

    // Test Case 2: Missing netAmount resolves to 0
    const rowMissing = parsedRows.find(r => r.resource_or_sku === 'Actions Windows');
    assert(2, 'Missing netAmount falls back to 0 cost', rowMissing && rowMissing.cost_usd === 0);

    // Test Case 3: Discount amount uses netAmount, not gross
    const rowDiscount = parsedRows.find(r => r.resource_or_sku === 'Actions macOS');
    assert(3, 'Discounted item uses netAmount ($1.20) rather than gross ($1.60)', rowDiscount && rowDiscount.cost_usd === 1.20);

    // Test Case 4: Quantity string coercion
    const rowStringQty = parsedRows.find(r => r.resource_or_sku === 'Packages Standard');
    assert(4, 'Quantity string "15.5" coerced to Number 15.5', rowStringQty && rowStringQty.quantity === 15.5);

    // Test Case 6: Unknown product inserts raw SKU
    const rowUnknown = parsedRows.find(r => r.resource_or_sku === 'X-Mystery-SKU');
    assert(6, 'Unknown product SKU mapped raw to resource_or_sku', rowUnknown && rowUnknown.resource_or_sku === 'X-Mystery-SKU');

    // 4. Test DB Insertion and Upserting
    console.log('\nInserting parsed rows into the database...');
    const insertRow = async (row) => {
      await pool.query(
        `INSERT INTO infra_usage (
           org_id, integration_id, provider, resource_or_sku, date_bucket, quantity, unit, cost_usd, raw_response_json
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (integration_id, resource_or_sku, date_bucket)
         DO UPDATE SET
           quantity = EXCLUDED.quantity,
           unit = EXCLUDED.unit,
           cost_usd = EXCLUDED.cost_usd,
           raw_response_json = EXCLUDED.raw_response_json,
           fetched_at = now()`,
        [
          row.org_id,
          row.integration_id,
          row.provider,
          row.resource_or_sku,
          row.date_bucket,
          row.quantity,
          row.unit,
          row.cost_usd,
          JSON.stringify(row.raw_response_json)
        ]
      );
    };

    for (const r of parsedRows) {
      await insertRow(r);
    }

    const countRes = await pool.query(
      "SELECT count(*) FROM infra_usage WHERE integration_id = $1",
      [integrationId]
    );
    assert('DB-1', 'Successfully inserted all 6 parsed rows into the DB', countRes.rows[0].count === '6');

    // Test Case 5: Duplicate dates (Upsert check)
    console.log('\nSimulating re-poll with updated values (Upsert test)...');
    const duplicateActionsLinux = {
      org_id: orgId,
      integration_id: integrationId,
      provider: 'github',
      resource_or_sku: 'Actions Linux',
      date_bucket: '2026-07-01',
      quantity: 150, // updated from 100
      unit: 'minutes',
      cost_usd: 1.20, // updated from 0.80
      raw_response_json: { updated: true }
    };

    await insertRow(duplicateActionsLinux);

    const countRes2 = await pool.query(
      "SELECT count(*) FROM infra_usage WHERE integration_id = $1",
      [integrationId]
    );
    assert(5, 'UPSERT does not create duplicate rows on re-poll', countRes2.rows[0].count === '6');

    const updatedRow = await pool.query(
      `SELECT quantity::numeric, cost_usd::numeric 
       FROM infra_usage 
       WHERE integration_id = $1 AND resource_or_sku = 'Actions Linux'`,
      [integrationId]
    );
    assert('DB-2', 'UPSERT correctly updates quantity (150) and cost ($1.20)', 
      Number(updatedRow.rows[0].quantity) === 150 && Number(updatedRow.rows[0].cost_usd) === 1.2);

  } catch (err) {
    console.error('Test execution error:', err.message);
    testPassed = false;
  } finally {
    // 5. Cleanup database cascade-teardown
    if (orgId) {
      console.log('\nCleaning up E2E test organization from DB...');
      try {
        await pool.query("DELETE FROM organizations WHERE id = $1", [orgId]);
        const finalCount = await pool.query(
          "SELECT count(*) FROM infra_usage WHERE org_id = $1",
          [orgId]
        );
        console.log(`Remaining test rows for org ${orgId}: ${finalCount.rows[0].count}`);
      } catch (err) {
        console.error('Teardown failed:', err.message);
      }
    }

    await pool.end();

    console.log('\n=========================================');
    if (testPassed) {
      console.log('ALL TESTS COMPLETED SUCCESSFULLY! ✓');
      process.exit(0);
    } else {
      console.error('SOME TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
