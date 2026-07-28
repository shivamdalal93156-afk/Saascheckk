import { query } from '../config/db.js';
import { decrypt } from '../config/encrypt.js';
import { pollOpenAIUsage } from './openai.js';
import { pollAnthropicUsage } from './anthropic.js';
import { pollVercelUsage } from './vercel.js';
import { pollGitHubUsage } from './github.js';
import { pollTwilioUsage } from './twilio.js';
import { pollDatadogUsage } from './datadog.js';
import { pollMistralUsage } from './mistral.js';

/**
 * Runs a sync/polling routine for a single integration and upserts the parsed results.
 * 
 * @param {object} integration - DB row containing { id, org_id, provider, encrypted_api_key }
 * @param {string} startDate - Start date YYYY-MM-DD
 * @param {string} endDate - End date YYYY-MM-DD
 * @returns {Promise<number>} - Count of records inserted/updated
 */
export async function runIntegrationPoll(integration, startDate, endDate) {
  const decryptedKey = decrypt(integration.encrypted_api_key);
  let finalRows = [];

  if (integration.provider === 'openai') {
    finalRows = await pollOpenAIUsage(
      decryptedKey,
      integration.org_id,
      integration.id,
      startDate,
      endDate
    );
  } else if (integration.provider === 'anthropic') {
    finalRows = await pollAnthropicUsage(
      decryptedKey,
      integration.org_id,
      integration.id,
      startDate,
      endDate
    );
  } else if (integration.provider === 'vercel') {
    const credentials = JSON.parse(decryptedKey);
    finalRows = await pollVercelUsage(
      credentials.token,
      credentials.teamId,
      integration.org_id,
      integration.id,
      startDate,
      endDate
    );
  } else if (integration.provider === 'github') {
    const credentials = JSON.parse(decryptedKey);
    finalRows = await pollGitHubUsage(
      credentials.token,
      credentials.org,
      integration.org_id,
      integration.id,
      startDate,
      endDate
    );
  } else if (integration.provider === 'twilio') {
    const credentials = JSON.parse(decryptedKey);
    finalRows = await pollTwilioUsage(
      credentials.accountSid,
      credentials.authToken,
      integration.org_id,
      integration.id,
      startDate,
      endDate
    );
  } else if (integration.provider === 'datadog') {
    const credentials = JSON.parse(decryptedKey);
    finalRows = await pollDatadogUsage(
      credentials.apiKey,
      credentials.appKey,
      credentials.region,
      integration.org_id,
      integration.id,
      startDate,
      endDate
    );
  } else if (integration.provider === 'mistral') {
    finalRows = await pollMistralUsage(
      decryptedKey,
      integration.org_id,
      integration.id,
      startDate,
      endDate
    );
  }

  let upsertCount = 0;
  
  if (['vercel', 'github', 'twilio', 'datadog'].includes(integration.provider)) {
    for (const row of finalRows) {
      await query(
        `INSERT INTO infra_usage (
           org_id, integration_id, provider, resource_or_sku, date_bucket, quantity, unit, cost_usd, raw_response_json, cost_is_estimated
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (integration_id, resource_or_sku, date_bucket)
         DO UPDATE SET
           quantity = EXCLUDED.quantity,
           unit = EXCLUDED.unit,
           cost_usd = EXCLUDED.cost_usd,
           raw_response_json = EXCLUDED.raw_response_json,
           cost_is_estimated = EXCLUDED.cost_is_estimated,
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
          JSON.stringify(row.raw_response_json),
          row.cost_is_estimated ?? false
        ]
      );
      upsertCount++;
    }
  } else {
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
      upsertCount++;
    }
  }

  // Update integration timestamp
  await query('UPDATE integrations SET updated_at = now() WHERE id = $1', [integration.id]);

  return upsertCount;
}
