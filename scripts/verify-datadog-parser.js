import { pool } from '../src/config/db.js';
import { pollDatadogUsage as pollDatadog } from '../src/services/datadog.js';

// Setup global mock for fetch to intercept requests
let mockUsage = [];
globalThis.fetch = async (url) => {
  console.log(`[Mock Fetch] Intercepted request to Datadog: ${url}`);
  return {
    ok: true,
    text: async () => JSON.stringify({
      data: {
        type: 'usage_summary',
        attributes: {
          start_date: '2026-07-01T00:00:00+00:00',
          end_date: '2026-07-31T23:59:59+00:00',
          usage: mockUsage
        }
      }
    })
  };
};

async function main() {
  console.log('=== Datadog Poller Parser & Database Insertion Test ===\n');

  let orgId = '';
  let integrationId = '';
  let testPassed = true;

  try {
    // 1. Create temporary org and integration
    const orgRes = await pool.query(
      "INSERT INTO organizations (name) VALUES ('E2E Datadog Parser Org') RETURNING id"
    );
    orgId = orgRes.rows[0].id;

    const intRes = await pool.query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
       VALUES ($1, 'datadog', 'mock-encrypted-key') RETURNING id`,
      [orgId]
    );
    integrationId = intRes.rows[0].id;

    console.log(`Created Org: ${orgId}`);
    console.log(`Created Integration: ${integrationId}\n`);

    // 2. Define Mock Datadog daily summary response structure
    mockUsage = [
      {
        date: '2026-07-11T00:00:00+00:00',
        org_name: 'E2E Test Org',
        public_id: 'ab12cd34',
        infra_host_top99p: 12,
        apm_host_top99p: 8,
        indexed_events_count: 500000,
        zero_metric: 0
      }
    ];

    // 3. Run poller parser
    console.log('Running pollDatadogUsage...');
    const parsedRows = await pollDatadog(
      'mock-api-key',
      'mock-app-key',
      'us',
      orgId,
      integrationId,
      '2026-07-11',
      '2026-07-11'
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

    // Assertions
    assert(1, 'Zero-quantity metrics were filtered out', parsedRows.length === 3);

    const rowInfra = parsedRows.find(r => r.resource_or_sku === 'infra_host_top99p');
    const rowApm = parsedRows.find(r => r.resource_or_sku === 'apm_host_top99p');
    const rowLogs = parsedRows.find(r => r.resource_or_sku === 'indexed_events_count');

    assert(2, 'Infra Host quantity parsed correctly (12)', rowInfra && rowInfra.quantity === 12);
    assert(3, 'Apm Host units resolved to hosts', rowApm && rowApm.unit === 'hosts');
    assert(4, 'Logs count parsed as Number (500000)', rowLogs && rowLogs.quantity === 500000);
    assert(5, 'Correct daily date bucket assigned (2026-07-11)', rowInfra && rowInfra.date_bucket === '2026-07-11');
    assert(6, 'Cost is zero when cost API unavailable (zero synthetic multipliers)', rowInfra && rowInfra.cost_usd === 0 && rowInfra.cost_is_estimated === false);

    // 4. Test Database Insertion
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
    assert('DB-1', 'Rows successfully inserted into database', countRes.rows[0].count === '3');

    // Test upsert duplicate
    console.log('\nTesting duplicate upsert (re-poll APM Host)...');
    const updatedApm = {
      org_id: orgId,
      integration_id: integrationId,
      provider: 'datadog',
      resource_or_sku: 'apm_host_top99p',
      date_bucket: '2026-07-11',
      quantity: 15,
      unit: 'hosts',
      cost_usd: 7.50,
      raw_response_json: { updated: true }
    };

    await insertRow(updatedApm);

    const countRes2 = await pool.query(
      "SELECT count(*) FROM infra_usage WHERE integration_id = $1",
      [integrationId]
    );
    assert(7, 'UPSERT handles conflicts by updating rather than creating duplicates', countRes2.rows[0].count === '3');

    const dbRow = await pool.query(
      "SELECT quantity::numeric, cost_usd::numeric FROM infra_usage WHERE integration_id = $1 AND resource_or_sku = 'apm_host_top99p'",
      [integrationId]
    );
    assert('DB-2', 'UPSERT updates values correctly in DB', 
      Number(dbRow.rows[0].quantity) === 15 && Number(dbRow.rows[0].cost_usd) === 7.5);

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
      console.log('ALL DATADOG TESTS COMPLETED SUCCESSFULLY! ✓');
      process.exit(0);
    } else {
      console.error('DATADOG TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
