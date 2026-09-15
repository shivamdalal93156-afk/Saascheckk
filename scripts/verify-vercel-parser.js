import { pool } from '../src/config/db.js';
import { pollVercelUsage as pollVercel } from '../src/services/vercel.js';
import { MOCK_VERCEL_FOCUS_FIXTURE } from '../src/services/fixtures/connectorMocks.js';

// Setup global mock for fetch to intercept requests
globalThis.fetch = async (url) => {
  console.log(`[Mock Fetch] Intercepted request to Vercel: ${url}`);
  return {
    ok: true,
    text: async () => MOCK_VERCEL_FOCUS_FIXTURE
  };
};

async function main() {
  console.log('=== Vercel Poller Parser & Database Insertion Test ===\n');

  let orgId = '';
  let integrationId = '';
  let testPassed = true;

  try {
    // 1. Create temporary org and integration
    const orgRes = await pool.query(
      "INSERT INTO organizations (name) VALUES ('E2E Vercel Parser Org') RETURNING id"
    );
    orgId = orgRes.rows[0].id;

    const intRes = await pool.query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
       VALUES ($1, 'vercel', 'mock-encrypted-key') RETURNING id`,
      [orgId]
    );
    integrationId = intRes.rows[0].id;

    console.log(`Created Org: ${orgId}`);
    console.log(`Created Integration: ${integrationId}\n`);

    // 2. Run poller parser (which yields records from our internal FOCUS v1.3 mock fixture)
    console.log('Running pollVercelUsage...');
    const parsedRows = await pollVercel(
      'mock-token',
      'mock-team-id',
      orgId,
      integrationId,
      '2026-07-01',
      '2026-07-01'
    );

    console.log(`Parsed ${parsedRows.length} rows.`);

    const assert = (caseNum, description, condition) => {
      if (condition) {
        console.log(`[PASS] Case ${caseNum}: ${description}`);
      } else {
        console.log(`[FAIL] Case ${caseNum}: ${description}`);
        testPassed = false;
      }
    };

    // Assertions based on MOCK_VERCEL_FOCUS_FIXTURE:
    // It contains 4 items for 2026-07-01 (Functions, Edge Middleware, Cache, Bandwidth)
    assert(1, 'All 4 mock records parsed from the JSONL fixture', parsedRows.length === 4);

    const rowFunctions = parsedRows.find(r => r.resource_or_sku === 'Serverless Functions CPU');
    const rowMiddleware = parsedRows.find(r => r.resource_or_sku === 'Edge Middleware Requests');

    assert(2, 'Serverless Functions quantity parsed correctly', rowFunctions && rowFunctions.quantity === 62);
    assert(3, 'Serverless Functions cost parsed correctly ($15.5)', rowFunctions && rowFunctions.cost_usd === 15.5);
    assert(4, 'Edge Middleware unit parsed as requests', rowMiddleware && rowMiddleware.unit === 'requests');
    assert(5, 'Correct daily date bucket assigned (2026-07-01)', rowFunctions && rowFunctions.date_bucket === '2026-07-01');

    // 3. Test Database Insertion
    console.log('\nInserting rows into infra_usage table...');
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
    assert('DB-1', 'Rows successfully inserted into database', countRes.rows[0].count === '4');

    // Test upsert duplicate
    console.log('\nTesting duplicate upsert (re-poll Serverless Functions CPU)...');
    const updatedFunctions = {
      org_id: orgId,
      integration_id: integrationId,
      provider: 'vercel',
      resource_or_sku: 'Serverless Functions CPU',
      date_bucket: '2026-07-01',
      quantity: 80,
      unit: 'GB-Hours',
      cost_usd: 20.00,
      raw_response_json: { updated: true }
    };

    await insertRow(updatedFunctions);

    const countRes2 = await pool.query(
      "SELECT count(*) FROM infra_usage WHERE integration_id = $1",
      [integrationId]
    );
    assert(6, 'UPSERT handles conflicts by updating rather than creating duplicates', countRes2.rows[0].count === '4');

    const dbRow = await pool.query(
      "SELECT quantity::numeric, cost_usd::numeric FROM infra_usage WHERE integration_id = $1 AND resource_or_sku = 'Serverless Functions CPU'",
      [integrationId]
    );
    assert('DB-2', 'UPSERT updates values correctly in DB', 
      Number(dbRow.rows[0].quantity) === 80 && Number(dbRow.rows[0].cost_usd) === 20.0);

  } catch (err) {
    console.error('Test execution failed:', err.message);
    testPassed = false;
  } finally {
    if (orgId) {
      console.log('\nPerforming cascade-teardown of test organization...');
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
      console.log('ALL VERCEL TESTS COMPLETED SUCCESSFULLY! ✓');
      process.exit(0);
    } else {
      console.error('VERCEL TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
