import { query } from '../config/db.js';
import { getModelRates } from './wasteLedgerService.js';
import { classifyTaskCategory } from './taskClassifier.js';

/**
 * Returns set of active provider identifiers configured for an organization.
 * Inspects `proxy_routes` table for non-empty `encrypted_upstream_api_key`.
 */
export async function getAvailableProvidersForOrg(orgId) {
  try {
    const routesRes = await query(
      `SELECT compatibility_mode, upstream_base_url
       FROM public.proxy_routes
       WHERE org_id = $1 AND encrypted_upstream_api_key IS NOT NULL AND TRIM(encrypted_upstream_api_key) != ''`,
      [orgId]
    );

    const providers = new Set();

    for (const r of routesRes.rows) {
      const mode = (r.compatibility_mode || '').toLowerCase();
      const url = (r.upstream_base_url || '').toLowerCase();

      if (mode.includes('anthropic') || url.includes('anthropic')) {
        providers.add('anthropic');
      }
      if (mode.includes('openai') || url.includes('openai')) {
        providers.add('openai');
      }
      if (url.includes('deepseek')) {
        providers.add('deepseek');
      }
      if (url.includes('moonshot') || url.includes('kimi')) {
        providers.add('moonshot');
      }
      if (url.includes('modal')) {
        providers.add('modal');
      }

      // Default OpenAI fallback if standard OpenAI-compatible route exists
      if (mode === 'openai-compatible') {
        providers.add('openai');
      }
    }

    return providers;
  } catch (err) {
    console.error('[Model Routing] Error fetching available providers for org:', err.message);
    return new Set(['openai']); // Default fallback
  }
}

/**
 * Map of actual models to ordered list of candidate cheaper alternatives with provider tags.
 */
const CHEAPER_MODEL_CANDIDATES = {
  'claude-3-5-sonnet': [
    { model: 'deepseek-chat', provider: 'deepseek' },
    { model: 'gpt-4o-mini', provider: 'openai' },
    { model: 'claude-3-5-haiku', provider: 'anthropic' }
  ],
  'gpt-4o': [
    { model: 'deepseek-chat', provider: 'deepseek' },
    { model: 'gpt-4o-mini', provider: 'openai' }
  ],
  'o1': [
    { model: 'deepseek-chat', provider: 'deepseek' },
    { model: 'gpt-4o-mini', provider: 'openai' },
    { model: 'gpt-4o', provider: 'openai' },
    { model: 'claude-3-5-sonnet', provider: 'anthropic' }
  ],
  'o3': [
    { model: 'deepseek-chat', provider: 'deepseek' },
    { model: 'gpt-4o-mini', provider: 'openai' },
    { model: 'gpt-4o', provider: 'openai' },
    { model: 'claude-3-5-sonnet', provider: 'anthropic' }
  ],
  'moonshotai/kimi-k3': [
    { model: 'deepseek-chat', provider: 'deepseek' },
    { model: 'gpt-4o-mini', provider: 'openai' },
    { model: 'claude-3-5-haiku', provider: 'anthropic' }
  ],
  'kimi-k3': [
    { model: 'deepseek-chat', provider: 'deepseek' },
    { model: 'gpt-4o-mini', provider: 'openai' },
    { model: 'claude-3-5-haiku', provider: 'anthropic' }
  ]
};

/**
 * Resolves suggested cheaper model, filtering strictly by configured providers for org.
 * Returns null if no cheaper candidate is available on the org's active providers.
 */
export function getSuggestedModel(category, actualModel, configuredProviders) {
  if (!actualModel || !configuredProviders || configuredProviders.size === 0) {
    return null;
  }

  const modelLower = actualModel.toLowerCase();
  let key = Object.keys(CHEAPER_MODEL_CANDIDATES).find(k => modelLower.includes(k));

  if (!key) {
    if (modelLower.includes('sonnet')) key = 'claude-3-5-sonnet';
    else if (modelLower.includes('gpt-4o') && !modelLower.includes('mini')) key = 'gpt-4o';
    else if (modelLower.startsWith('o1') || modelLower.startsWith('o3')) key = 'o1';
    else if (modelLower.includes('kimi') || modelLower.includes('modal')) key = 'moonshotai/kimi-k3';
  }

  if (!key || !CHEAPER_MODEL_CANDIDATES[key]) {
    return null;
  }

  const candidates = CHEAPER_MODEL_CANDIDATES[key];

  // Filter candidates to ONLY providers configured for this org
  const validCandidates = candidates.filter(c => configuredProviders.has(c.provider));

  if (validCandidates.length === 0) {
    return null;
  }

  // Return the top (cheapest) candidate available to the org
  return validCandidates[0].model;
}

/**
 * Calculates estimated cost savings (USD and %) between actual and suggested models.
 */
export function calculateSavings(actualModel, suggestedModel, inputTokens = 1000, outputTokens = 500) {
  const actualRates = getModelRates(actualModel);
  const suggestedRates = getModelRates(suggestedModel);

  const actualCost = (inputTokens * actualRates.inputRate) + (outputTokens * actualRates.outputRate);
  const suggestedCost = (inputTokens * suggestedRates.inputRate) + (outputTokens * suggestedRates.outputRate);

  if (actualCost <= 0 || suggestedCost >= actualCost) {
    return { savingsPct: 0, savingsUsd: 0, actualCost, suggestedCost };
  }

  const savingsUsd = actualCost - suggestedCost;
  const savingsPct = ((savingsUsd / actualCost) * 100);

  return {
    savingsPct: Number(savingsPct.toFixed(2)),
    savingsUsd: Number(savingsUsd.toFixed(6)),
    actualCost,
    suggestedCost
  };
}

/**
 * Non-blocking out-of-band evaluation for model routing suggestions.
 * Never adds synchronous latency to proxy request flow.
 */
export async function evaluateRoutingSuggestion({
  orgId,
  developerKeyId,
  sessionId,
  promptText,
  model: actualModel,
  inputTokens = 1000,
  outputTokens = 500
}) {
  try {
    // 1. Check if model routing is enabled for this developer key
    const prefRes = await query(
      `SELECT enabled, accepted_categories FROM public.model_routing_preferences WHERE developer_key_id = $1 AND org_id = $2`,
      [developerKeyId, orgId]
    );

    const isEnabled = prefRes.rows.length > 0 ? prefRes.rows[0].enabled : false;
    const acceptedCategories = prefRes.rows.length > 0 ? (prefRes.rows[0].accepted_categories || {}) : {};

    if (!isEnabled) {
      return null; // Routing disabled for this developer
    }

    // 2. Classify task category
    const category = classifyTaskCategory(promptText);

    // 3. Query active configured providers for org
    const configuredProviders = await getAvailableProvidersForOrg(orgId);

    // 4. Get suggested model filtered by active providers
    const suggestedModel = getSuggestedModel(category, actualModel, configuredProviders);

    if (!suggestedModel) {
      return null; // No cheaper model available on org's configured providers
    }

    // 5. Calculate estimated savings
    const { savingsPct, savingsUsd } = calculateSavings(actualModel, suggestedModel, inputTokens, outputTokens);

    if (savingsPct <= 0 || savingsUsd <= 0) {
      return null; // No cost benefit
    }

    const userAccepted = Boolean(acceptedCategories[category]);

    // 6. Log routing suggestion out-of-band
    await query(
      `INSERT INTO public.routing_suggestions_log (
        org_id, developer_key_id, session_id, category, actual_model, suggested_model,
        estimated_savings_pct, estimated_savings_usd, user_accepted
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        orgId,
        developerKeyId,
        sessionId,
        category,
        actualModel,
        suggestedModel,
        savingsPct,
        savingsUsd,
        userAccepted
      ]
    );

    return {
      category,
      actualModel,
      suggestedModel,
      savingsPct,
      savingsUsd,
      userAccepted
    };
  } catch (err) {
    console.error('[Model Routing] Non-blocking evaluation warning:', err.message);
    return null;
  }
}
