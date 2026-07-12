import readline from 'readline';
import { query, pool } from '../src/config/db.js';
import { encrypt, decrypt } from '../src/config/encrypt.js';
import { validateOpenAIKey, pollOpenAIUsage } from '../src/services/openai.js';
import { validateAnthropicKey, pollAnthropicUsage } from '../src/services/anthropic.js';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const askQuestion = (q) => new Promise((resolve) => rl.question(q, resolve));

async function main() {
  console.log('=== SaaSCheck End-to-End Verification Tool ===\n');

  try {
    // 1. Choose Provider
    const providerInput = await askQuestion('Select Provider (openai/anthropic): ');
    const provider = providerInput.trim().toLowerCase();
    if (provider !== 'openai' && provider !== 'anthropic') {
      console.error('Error: Invalid provider selection.');
      process.exit(1);
    }

    // 2. Input Real API Key
    const apiKey = await askQuestion(`Paste your real ${provider === 'openai' ? 'OpenAI Admin Key (sk-admin-...)' : 'Anthropic Admin Key (sk-ant-admin-...)'}: `);
    if (!apiKey.trim()) {
      console.error('Error: API Key cannot be empty.');
      process.exit(1);
    }

    // 3. Date range
    const startDate = await askQuestion('Enter Start Date (YYYY-MM-DD, e.g. 2026-06-11): ');
    const endDate = await askQuestion('Enter End Date (YYYY-MM-DD, e.g. 2026-07-11): ');
    
    if (!startDate.trim() || !endDate.trim()) {
      console.error('Error: Dates are required.');
      process.exit(1);
    }

    console.log('\n--- Step 1: Creating Verification Organization ---');
    const orgRes = await query(
      "INSERT INTO organizations (name) VALUES ('SaaSCheck Verification Org') RETURNING id"
    );
    const orgId = orgRes.rows[0].id;
    console.log(`Created Organization ID: ${orgId}`);

    console.log('\n--- Step 2: Validating API Key Live against Provider API ---');
    let validationResult;
    if (provider === 'openai') {
      validationResult = await validateOpenAIKey(apiKey);
    } else {
      validationResult = await validateAnthropicKey(apiKey);
    }

    if (!validationResult.valid) {
      console.error(`Validation failed: ${validationResult.error}`);
      process.exit(1);
    }
    console.log('API Key is valid and has administrative permissions!');

    console.log('\n--- Step 3: Encrypting and Storing Integration in Database ---');
    const encryptedKey = encrypt(apiKey);
    const integrationRes = await query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key)
       VALUES ($1, $2, $3)
       RETURNING id, provider`,
      [orgId, provider, encryptedKey]
    );
    const integrationId = integrationRes.rows[0].id;
    console.log(`Created Integration ID: ${integrationId}`);

    console.log('\n--- Step 4: Polling Usage & Costs with Proportional Distribution ---');
    let finalRows = [];
    if (provider === 'openai') {
      finalRows = await pollOpenAIUsage(
        apiKey,
        orgId,
        integrationId,
        startDate.trim(),
        endDate.trim()
      );
    } else {
      finalRows = await pollAnthropicUsage(
        apiKey,
        orgId,
        integrationId,
        startDate.trim(),
        endDate.trim()
      );
    }

    console.log(`Poller returned ${finalRows.length} aggregated rows.`);

    console.log('\n--- Step 5: Upserting Rows into provider_usage ---');
    for (const row of finalRows) {
      await query(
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
    console.log('Upsert completed successfully!');

    console.log('\n--- Step 6: Fetching Rows from provider_usage ---');
    const dbRes = await query(
      `SELECT id, provider, provider_workspace_id, provider_key_id, model, date_bucket::text, input_tokens, output_tokens, cost_usd
       FROM provider_usage
       WHERE integration_id = $1
       ORDER BY date_bucket DESC, model ASC`,
      [integrationId]
    );

    console.log('\n================ RECORDED DATABASE ROWS ================');
    console.table(dbRes.rows);
    console.log('========================================================\n');
    console.log('Check the output table above and match cost_usd, input_tokens, and output_tokens with your developer dashboard for the same dates.');

  } catch (err) {
    console.error('Verification error:', err.message);
  } finally {
    rl.close();
    await pool.end();
  }
}

main();
