import { pool } from '../src/config/db.js';
import { pollTwilioUsage as pollTwilio } from '../src/services/twilio.js';

// Setup global mock for fetch to intercept requests
let mockRecords = [];
globalThis.fetch = async (url) => {
  console.log(`[Mock Fetch] Intercepted request to Twilio: ${url}`);
  return {
    ok: true,
    text: async () => JSON.stringify({ usage_records: mockRecords })
  };
};

async function main() {
  console.log('=== Twilio Poller Parser & Database Insertion Test ===\n');

  let orgId = '';
  let integrationId = '';
  let testPassed = true;

  try {
    // 1. Create temporary org and integration
    const orgRes = await pool.query(
      "INSERT INTO organizations (name) VALUES ('E2E Twilio Parser Org') RETURNING id"
    );
    orgId = orgRes.rows[0].id;

    const intRes = await pool.query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
       VALUES ($1, 'twilio', 'mock-encrypted-key') RETURNING id`,
      [orgId]
    );
    integrationId = intRes.rows[0].id;

    console.log(`Created Org: ${orgId}`);
    console.log(`Created Integration: ${integrationId}\n`);

    // 2. Define Mock Twilio Payload
    mockRecords = [
      {
        category: 'sms-outbound',
        usage: '150',
        usage_unit: 'messages',
        price: '1.1250',
        price_unit: 'usd',
        end_date: '2026-07-01'
      },
      {
        category: 'calls-inbound',
        usage: '45.5',
        usage_unit: 'minutes',
        price: '0.4550',
        price_unit: 'usd',
        end_date: '2026-07-01'
      },
      {
        category: 'zero-usage-category',
        usage: '0',
        usage_unit: 'units',
        price: '0.0000',
        price_unit: 'usd',
        end_date: '2026-07-01'
      }
    ];

    // 3. Run poller parser
    console.log('Running pollTwilioUsage...');
    const parsedRows = await pollTwilio(
      'mock-sid',
      'mock-token',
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

    // Assertions
    assert(1, 'Zero-usage, zero-cost records were filtered out', parsedRows.length === 2);
    
    const rowSms = parsedRows.find(r => r.resource_or_sku === 'sms-outbound');
    const rowCalls = parsedRows.find(r => r.resource_or_sku === 'calls-inbound');

    assert(2, 'SMS Outbound quantity parsed as Number (150)', rowSms && rowSms.quantity === 150);
    assert(3, 'Calls Inbound cost parsed as Number (0.455)', rowCalls && rowCalls.cost_usd === 0.455);
    assert(4, 'Mapped category to resource_or_sku', rowSms && rowSms.resource_or_sku === 'sms-outbound');
    assert(5, 'Correct date bucket assigned', rowSms && rowSms.date_bucket === '2026-07-01');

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
    assert('DB-1', 'Rows successfully inserted into database', countRes.rows[0].count === '2');

    // Test upsert duplicate
    console.log('\nTesting duplicate upsert (re-poll SMS Outbound)...');
    const updatedSms = {
      org_id: orgId,
      integration_id: integrationId,
      provider: 'twilio',
      resource_or_sku: 'sms-outbound',
      date_bucket: '2026-07-01',
      quantity: 200,
      unit: 'messages',
      cost_usd: 1.50,
      raw_response_json: { updated: true }
    };

    await insertRow(updatedSms);

    const countRes2 = await pool.query(
      "SELECT count(*) FROM infra_usage WHERE integration_id = $1",
      [integrationId]
    );
    assert(6, 'UPSERT handles conflicts by updating rather than creating duplicates', countRes2.rows[0].count === '2');

    const dbRow = await pool.query(
      "SELECT quantity::numeric, cost_usd::numeric FROM infra_usage WHERE integration_id = $1 AND resource_or_sku = 'sms-outbound'",
      [integrationId]
    );
    assert('DB-2', 'UPSERT updates values correctly in DB', 
      Number(dbRow.rows[0].quantity) === 200 && Number(dbRow.rows[0].cost_usd) === 1.5);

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
      console.log('ALL TWILIO TESTS COMPLETED SUCCESSFULLY! ✓');
      process.exit(0);
    } else {
      console.error('TWILIO TESTS FAILED! ✗');
      process.exit(1);
    }
  }
}

main();
