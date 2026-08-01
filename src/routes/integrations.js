import express from 'express';
import { query } from '../config/db.js';
import { encrypt, decrypt } from '../config/encrypt.js';
import { validateOpenAIKey } from '../services/openai.js';
import { validateAnthropicKey } from '../services/anthropic.js';
import { validateVercelKey } from '../services/vercel.js';
import { validateGitHubKey } from '../services/github.js';
import { validateTwilioKey } from '../services/twilio.js';
import { validateDatadogKey } from '../services/datadog.js';
import { validateMistralKey } from '../services/mistral.js';
import { runIntegrationPoll } from '../services/integrationSync.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { invalidateOrgCache } from '../utils/backendCache.js';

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

    const integration = {
      id: insertRes.rows[0].id,
      org_id: org_id,
      provider: provider,
      encrypted_api_key: encryptedKey
    };

    // Auto-trigger initial poll immediately (awaited with 5s timeout)
    let syncMessage = 'Integration saved successfully.';
    
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 30);
    const startDate = start.toISOString().split('T')[0];
    const endDate = end.toISOString().split('T')[0];

    const pollPromise = runIntegrationPoll(integration, startDate, endDate);
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Sync timeout')), 5000)
    );

    try {
      const count = await Promise.race([pollPromise, timeoutPromise]);
      syncMessage = `Integration saved successfully. Initial sync fetched ${count} records.`;
      console.log(`[Integrations] Auto-sync success on connect for integration ${integration.id}. Mapped ${count} records.`);
    } catch (syncErr) {
      console.warn(`[Integrations] Initial auto-sync timed out or failed for integration ${integration.id}:`, syncErr.message);
      syncMessage = `Integration saved successfully. Initial sync is running in the background (Status: ${syncErr.message}).`;
    }

    invalidateOrgCache(org_id);
    return res.status(200).json({
      id: integration.id,
      provider: integration.provider,
      message: syncMessage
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
    invalidateOrgCache(org_id);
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

    console.log(`[Integrations] Decrypted key and starting poll for ${integration.provider}...`);
    const upsertCount = await runIntegrationPoll(integration, resolvedStartDate, resolvedEndDate);
    console.log(`[Integrations] Poller finished. Upserted ${upsertCount} rows.`);

    invalidateOrgCache(org_id);
    return res.json({ inserted_or_updated: upsertCount });
  } catch (err) {
    console.error(`[Integrations] Poll failed:`, err.message);
    return res.status(500).json({ error: `Poll failed: ${err.message}` });
  }
});

export default router;
