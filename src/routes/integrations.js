import express from 'express';
import { query } from '../config/db.js';
import { encrypt, decrypt } from '../config/encrypt.js';
import { validateOpenAIKey, pollOpenAIUsage } from '../services/openai.js';
import { validateAnthropicKey, pollAnthropicUsage } from '../services/anthropic.js';
import { validateVercelKey, pollVercelUsage } from '../services/vercel.js';
import { validateGitHubKey, pollGitHubUsage } from '../services/github.js';
import { validateTwilioKey, pollTwilioUsage } from '../services/twilio.js';
import { validateDatadogKey, pollDatadogUsage } from '../services/datadog.js';
import { validateMistralKey, pollMistralUsage } from '../services/mistral.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// POST /api/integrations - Validate key live and save for the authenticated organization
router.post('/integrations', requireAuth, requireAdmin, async (req, res) => {
  const { provider, api_key, team_id, github_org } = req.body;
  const org_id = req.user.orgId;

  const validProviders = ['openai', 'anthropic', 'vercel', 'github', 'twilio', 'datadog', 'mistral'];
  if (!provider || !validProviders.includes(provider)) {
    return res.status(400).json({ error: `Provider must be one of: ${validProviders.join(', ')}.` });
  }
  if (!api_key || typeof api_key !== 'string') {
    return res.status(400).json({ error: 'api_key is required.' });
  }

  // Parameter validation for compound credentials
  if (provider === 'vercel' && (!team_id || typeof team_id !== 'string')) {
    return res.status(400).json({ error: 'Vercel Team ID (team_id) is required.' });
  }
  if (provider === 'github' && (!github_org || typeof github_org !== 'string')) {
    return res.status(400).json({ error: 'GitHub Organization Name (github_org) is required.' });
  }
  if (provider === 'twilio' && (!req.body.twilio_sid || typeof req.body.twilio_sid !== 'string')) {
    return res.status(400).json({ error: 'Twilio Account SID (twilio_sid) is required.' });
  }
  if (provider === 'datadog' && (!req.body.datadog_api_key || typeof req.body.datadog_api_key !== 'string')) {
    return res.status(400).json({ error: 'Datadog API Key (datadog_api_key) is required.' });
  }

  try {
    // 2. Prepare credential payloads based on provider
    let credentialPayload = api_key;
    if (provider === 'vercel') {
      credentialPayload = JSON.stringify({ token: api_key, teamId: team_id });
    } else if (provider === 'github') {
      credentialPayload = JSON.stringify({ token: api_key, org: github_org });
    } else if (provider === 'twilio') {
      credentialPayload = JSON.stringify({ accountSid: req.body.twilio_sid, authToken: api_key });
    } else if (provider === 'datadog') {
      credentialPayload = JSON.stringify({ apiKey: req.body.datadog_api_key, appKey: api_key, region: req.body.datadog_region || 'us' });
    }

    // 3. Validate credentials live against provider API
    console.log(`[Integrations] Live-validating ${provider} credentials...`);
    let validationResult;
    if (provider === 'openai') {
      validationResult = await validateOpenAIKey(credentialPayload);
    } else if (provider === 'anthropic') {
      validationResult = await validateAnthropicKey(credentialPayload);
    } else if (provider === 'vercel') {
      validationResult = await validateVercelKey(credentialPayload);
    } else if (provider === 'github') {
      validationResult = await validateGitHubKey(credentialPayload);
    } else if (provider === 'twilio') {
      validationResult = await validateTwilioKey(credentialPayload);
    } else if (provider === 'datadog') {
      validationResult = await validateDatadogKey(credentialPayload);
    } else if (provider === 'mistral') {
      validationResult = await validateMistralKey(credentialPayload);
    }

    if (!validationResult.valid) {
      console.warn(`[Integrations] Validation failed for ${provider}: ${validationResult.error}`);
      return res.status(422).json({ error: `Credentials validation failed: ${validationResult.error}` });
    }

    // 4. Encrypt and save on success
    const encryptedKey = encrypt(credentialPayload);
    const insertRes = await query(
      `INSERT INTO integrations (org_id, provider, encrypted_api_key)
       VALUES ($1, $2, $3)
       ON CONFLICT (org_id, provider) 
       DO UPDATE SET encrypted_api_key = EXCLUDED.encrypted_api_key, updated_at = NOW()
       RETURNING id, provider, created_at, updated_at`,
      [org_id, provider, encryptedKey]
    );

    return res.status(200).json({
      id: insertRes.rows[0].id,
      provider: insertRes.rows[0].provider,
      message: 'Integration saved successfully.'
    });
  } catch (err) {
    console.error('Error saving integration:', err.stack || err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/integrations - List integrations for the authenticated organization
router.get('/integrations', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const dbRes = await query(
      `SELECT id, org_id, provider, created_at, updated_at 
       FROM integrations 
       WHERE org_id = $1 
       ORDER BY created_at DESC`,
      [org_id]
    );
    return res.json(dbRes.rows);
  } catch (err) {
    console.error('Error listing integrations:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/integrations/:id - Remove integration route (Admin Only)
router.delete('/integrations/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const checkRes = await query('SELECT id FROM integrations WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (checkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Integration not found.' });
    }

    await query('DELETE FROM integrations WHERE id = $1 AND org_id = $2', [id, org_id]);
    return res.json({ message: 'Integration deleted successfully.' });
  } catch (err) {
    console.error('Error deleting integration:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/integrations/:id/poll - Trigger a live poll for the authenticated organization
router.post('/integrations/:id/poll', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { start_date, end_date } = req.query;
  const org_id = req.user.orgId;

  // Resolve target date range (default to last 30 days)
  let resolvedStartDate = start_date;
  let resolvedEndDate = end_date;

  if (!resolvedStartDate || !resolvedEndDate) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 30);
    
    resolvedStartDate = start.toISOString().split('T')[0];
    resolvedEndDate = end.toISOString().split('T')[0];
  }

  try {
    // 1. Fetch integration details
    const integrationRes = await query(
      'SELECT id, org_id, provider, encrypted_api_key FROM integrations WHERE id = $1 AND org_id = $2',
      [id, org_id]
    );

    if (integrationRes.rows.length === 0) {
      return res.status(404).json({ error: 'Integration not found.' });
    }

    const integration = integrationRes.rows[0];
    const decryptedKey = decrypt(integration.encrypted_api_key);

    console.log(`[Integrations] Decrypted key and starting poll for ${integration.provider}...`);

    let finalRows = [];
    if (integration.provider === 'openai') {
      finalRows = await pollOpenAIUsage(
        decryptedKey,
        integration.org_id,
        integration.id,
        resolvedStartDate,
        resolvedEndDate
      );
    } else if (integration.provider === 'anthropic') {
      finalRows = await pollAnthropicUsage(
        decryptedKey,
        integration.org_id,
        integration.id,
        resolvedStartDate,
        resolvedEndDate
      );
    } else if (integration.provider === 'vercel') {
      const credentials = JSON.parse(decryptedKey);
      finalRows = await pollVercelUsage(
        credentials.token,
        credentials.teamId,
        integration.org_id,
        integration.id,
        resolvedStartDate,
        resolvedEndDate
      );
    } else if (integration.provider === 'github') {
      const credentials = JSON.parse(decryptedKey);
      finalRows = await pollGitHubUsage(
        credentials.token,
        credentials.org,
        integration.org_id,
        integration.id,
        resolvedStartDate,
        resolvedEndDate
      );
    } else if (integration.provider === 'twilio') {
      const credentials = JSON.parse(decryptedKey);
      finalRows = await pollTwilioUsage(
        credentials.accountSid,
        credentials.authToken,
        integration.org_id,
        integration.id,
        resolvedStartDate,
        resolvedEndDate
      );
    } else if (integration.provider === 'datadog') {
      const credentials = JSON.parse(decryptedKey);
      finalRows = await pollDatadogUsage(
        credentials.apiKey,
        credentials.appKey,
        credentials.region,
        integration.org_id,
        integration.id,
        resolvedStartDate,
        resolvedEndDate
      );
    } else if (integration.provider === 'mistral') {
      finalRows = await pollMistralUsage(
        decryptedKey,
        integration.org_id,
        integration.id,
        resolvedStartDate,
        resolvedEndDate
      );
    }

    console.log(`[Integrations] Poller returned ${finalRows.length} rows. Upserting into DB...`);

    let upsertCount = 0;
    
    // 2. Perform batch upsert based on provider category (infra vs provider tokens)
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

    // Update integration updated_at timestamp
    await query('UPDATE integrations SET updated_at = now() WHERE id = $1', [id]);

    return res.json({ inserted_or_updated: upsertCount });
  } catch (err) {
    console.error(`[Integrations] Poll failed:`, err.message);
    return res.status(500).json({ error: `Poll failed: ${err.message}` });
  }
});

export default router;
