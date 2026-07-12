import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../src/config/db.js';
import { pollTwilioUsage } from '../src/services/twilio.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  console.log('=== Twilio Live API Verification & Logger ===\n');

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  let orgId = process.env.ORG_ID;

  if (!accountSid || !authToken) {
    console.error('Error: TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN environment variables must be set.');
    console.log('Usage: $env:TWILIO_ACCOUNT_SID="AC..."; $env:TWILIO_AUTH_TOKEN="..."; node scripts/verify-twilio-live.js');
    process.exit(1);
  }

  try {
    // 1. Create a verification-logs directory in the workspace root
    const logsDir = path.join(__dirname, '../verification-logs');
    if (!fs.existsSync(logsDir)) {
      fs.mkdirSync(logsDir);
      console.log(`Created directory: ${logsDir}`);
    }

    // 2. Resolve organization ID or fallback to creating a temporary one
    let tempOrgCreated = false;
    if (!orgId) {
      console.log('No ORG_ID specified, creating a temporary validation organization...');
      const orgRes = await pool.query(
        "INSERT INTO organizations (name) VALUES ('Twilio Live Verification Org') RETURNING id"
      );
      orgId = orgRes.rows[0].id;
      tempOrgCreated = true;
    }

    console.log(`Using Org ID: ${orgId}`);

    // Create a temporary integration
    const intRes = await pool.query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
       VALUES ($1, 'twilio', 'mock-encrypted-key') RETURNING id`,
      [orgId]
    );
    const integrationId = intRes.rows[0].id;
    console.log(`Using Integration ID: ${integrationId}`);

    // 3. Make real HTTP query to Twilio Usage Records
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 30);
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = new Date().toISOString().split('T')[0];

    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Usage/Records.json?StartDate=${startDateStr}&EndDate=${endDateStr}`;
    const authHeader = 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');

    console.log(`Querying Twilio Live URL: ${url}`);
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': authHeader,
        'Accept': 'application/json',
        'User-Agent': 'SaaSCheck-Agent'
      }
    });

    console.log(`Response Status: ${res.status} ${res.statusText}`);
    const rawBody = await res.text();

    if (!res.ok) {
      console.error(`Twilio Error Response: ${rawBody}`);
      process.exit(1);
    }

    // Parse and Log response trace to /verification-logs/
    const parsedData = JSON.parse(rawBody);
    const logFilePath = path.join(logsDir, 'twilio-200.json');
    
    // Save trace with metadata
    const logData = {
      timestamp: new Date().toISOString(),
      accountSid,
      status: res.status,
      response: parsedData
    };
    fs.writeFileSync(logFilePath, JSON.stringify(logData, null, 2), 'utf8');
    console.log(`Saved live 200 payload trace to: ${logFilePath}`);

    // 4. Test poller parsing and database upsert
    console.log('\nRunning poller logic against live response...');
    const parsedRows = await pollTwilioUsage(
      accountSid,
      authToken,
      orgId,
      integrationId,
      startDateStr,
      endDateStr
    );

    console.log(`Parsed ${parsedRows.length} active usage rows from live Twilio account.`);

    for (const row of parsedRows) {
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
    }

    console.log('Successfully upserted live data rows into database.');

    // 5. Clean up if temporary
    if (tempOrgCreated) {
      console.log('Cleaning up temporary validation organization...');
      await pool.query("DELETE FROM organizations WHERE id = $1", [orgId]);
    }

    console.log('\nLIVE TWILIO VERIFICATION COMPLETED SUCCESSFULLY! ✓');
  } catch (err) {
    console.error('Live Twilio verification failed:', err.message);
  } finally {
    await pool.end();
  }
}

main();
