import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { pool } from '../src/config/db.js';
import { pollOpenAIUsage } from '../src/services/openai.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  console.log('=== OpenAI Live API Verification & Logger ===\n');

  const apiKey = process.env.OPENAI_API_KEY;
  let orgId = process.env.ORG_ID;

  if (!apiKey) {
    console.error('Error: OPENAI_API_KEY environment variable must be set in .env file.');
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
        "INSERT INTO organizations (name) VALUES ('OpenAI Live Verification Org') RETURNING id"
      );
      orgId = orgRes.rows[0].id;
      tempOrgCreated = true;
    }

    console.log(`Using Org ID: ${orgId}`);

    // Create a temporary integration
    const intRes = await pool.query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key) 
       VALUES ($1, 'openai', 'mock-encrypted-key') RETURNING id`,
      [orgId]
    );
    const integrationId = intRes.rows[0].id;
    console.log(`Using Integration ID: ${integrationId}`);

    // 3. Make real HTTP query to OpenAI Completions and Costs endpoints
    const end = Math.floor(Date.now() / 1000);
    const start = end - 3 * 24 * 60 * 60; // last 3 days

    const usageUrl = `https://api.openai.com/v1/organization/usage/completions?start_time=${start}&end_time=${end}&bucket_width=1d`;
    console.log(`Querying OpenAI Live Usage URL: ${usageUrl}`);
    const usageRes = await fetch(usageUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Accept': 'application/json'
      }
    });

    console.log(`Usage Response Status: ${usageRes.status} ${usageRes.statusText}`);
    const usageRawBody = await usageRes.text();

    if (!usageRes.ok) {
      console.error(`OpenAI Usage Error Response: ${usageRawBody}`);
      process.exit(1);
    }

    const costUrl = `https://api.openai.com/v1/organization/costs?start_time=${start}&end_time=${end}`;
    console.log(`Querying OpenAI Live Costs URL: ${costUrl}`);
    const costRes = await fetch(costUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Accept': 'application/json'
      }
    });

    console.log(`Costs Response Status: ${costRes.status} ${costRes.statusText}`);
    const costRawBody = await costRes.text();

    if (!costRes.ok) {
      console.error(`OpenAI Costs Error Response: ${costRawBody}`);
      process.exit(1);
    }

    // Parse and Log response trace to /verification-logs/
    const parsedUsage = JSON.parse(usageRawBody);
    const parsedCosts = JSON.parse(costRawBody);
    const logFilePath = path.join(logsDir, 'openai-200.json');
    
    // Save trace with metadata
    const logData = {
      timestamp: new Date().toISOString(),
      status_usage: usageRes.status,
      status_costs: costRes.status,
      response_usage: parsedUsage,
      response_costs: parsedCosts
    };
    fs.writeFileSync(logFilePath, JSON.stringify(logData, null, 2), 'utf8');
    console.log(`Saved live 200 payload trace to: ${logFilePath}`);

    // 4. Test poller parsing and database upsert
    console.log('\nRunning poller logic against live response...');
    const today = new Date();
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(today.getDate() - 3);

    const startDateStr = threeDaysAgo.toISOString().split('T')[0];
    const endDateStr = today.toISOString().split('T')[0];

    const parsedRows = await pollOpenAIUsage(
      apiKey,
      orgId,
      integrationId,
      startDateStr,
      endDateStr
    );

    console.log(`Parsed ${parsedRows.length} active usage rows from live OpenAI account.`);

    for (const row of parsedRows) {
      await pool.query(
        `INSERT INTO provider_usage (
           org_id, integration_id, provider, provider_workspace_id, provider_key_id, model, date_bucket, input_tokens, output_tokens, cost_usd, raw_response_json
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (integration_id, provider_workspace_id, provider_key_id, model, date_bucket)
         DO UPDATE SET
           input_tokens = EXCLUDED.input_tokens,
           output_tokens = EXCLUDED.output_tokens,
           cost_usd = EXCLUDED.cost_usd,
           raw_response_json = EXCLUDED.raw_response_json,
           fetched_at = now()`,
        [
          row.org_id,
          row.integration_id,
          row.provider,
          row.provider_workspace_id,
          row.provider_key_id,
          row.model,
          row.date_bucket,
          row.input_tokens,
          row.output_tokens,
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

    console.log('\nLIVE OPENAI VERIFICATION COMPLETED SUCCESSFULLY! ✓');
  } catch (err) {
    console.error('Live OpenAI verification failed:', err.message);
  } finally {
    await pool.end();
  }
}

main();
