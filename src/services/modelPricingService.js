import { query } from '../config/db.js';

/**
 * Unified Model Pricing Service
 * Single source of truth for token and cache rates across SaaSCheck.
 */

// In-memory cache of model pricing rows
let pricingCache = new Map();
let isInitialized = false;

// Fallback hardcoded rates to guarantee synchronous non-null safety at boot
const FALLBACK_PRICING = [
  // OpenAI
  { model: 'gpt-5.6-sol', provider: 'openai', input_rate_per_1m: 5.0, output_rate_per_1m: 30.0, cache_read_rate_per_1m: 2.5, cache_create_rate_per_1m: 5.0 },
  { model: 'gpt-4o', provider: 'openai', input_rate_per_1m: 2.5, output_rate_per_1m: 10.0, cache_read_rate_per_1m: 1.25, cache_create_rate_per_1m: 2.5 },
  { model: 'gpt-4o-mini', provider: 'openai', input_rate_per_1m: 0.15, output_rate_per_1m: 0.6, cache_read_rate_per_1m: 0.075, cache_create_rate_per_1m: 0.15 },
  { model: 'o3', provider: 'openai', input_rate_per_1m: 2.0, output_rate_per_1m: 8.0, cache_read_rate_per_1m: 1.0, cache_create_rate_per_1m: 2.0 },
  { model: 'o1', provider: 'openai', input_rate_per_1m: 15.0, output_rate_per_1m: 60.0, cache_read_rate_per_1m: 7.5, cache_create_rate_per_1m: 15.0 },

  // Anthropic
  { model: 'claude-opus-5', provider: 'anthropic', input_rate_per_1m: 5.0, output_rate_per_1m: 25.0, cache_read_rate_per_1m: 0.5, cache_create_rate_per_1m: 6.25 },
  { model: 'claude-sonnet-5', provider: 'anthropic', input_rate_per_1m: 2.0, output_rate_per_1m: 10.0, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 2.5 },
  { model: 'claude-3-5-sonnet', provider: 'anthropic', input_rate_per_1m: 3.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 0.3, cache_create_rate_per_1m: 3.75 },
  { model: 'claude-3-5-haiku', provider: 'anthropic', input_rate_per_1m: 0.8, output_rate_per_1m: 4.0, cache_read_rate_per_1m: 0.08, cache_create_rate_per_1m: 1.0 },
  { model: 'claude-3-opus', provider: 'anthropic', input_rate_per_1m: 15.0, output_rate_per_1m: 75.0, cache_read_rate_per_1m: 1.5, cache_create_rate_per_1m: 18.75 },
  { model: 'claude-3-haiku', provider: 'anthropic', input_rate_per_1m: 0.25, output_rate_per_1m: 1.25, cache_read_rate_per_1m: 0.025, cache_create_rate_per_1m: 0.3125 },

  // Google Gemini
  { model: 'gemini-3.1-pro-preview', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25 },
  { model: 'gemini-3.6-flash', provider: 'google', input_rate_per_1m: 0.75, output_rate_per_1m: 3.75, cache_read_rate_per_1m: 0.1875, cache_create_rate_per_1m: 0.75 },
  { model: 'gemini-2.5-pro', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25 },
  { model: 'gemini-2.5-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075 },
  { model: 'gemini-2.0-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075 },
  { model: 'gemini-1.5-pro', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25 },
  { model: 'gemini-1.5-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075 },

  // DeepSeek
  { model: 'deepseek-v4-pro', provider: 'deepseek', input_rate_per_1m: 0.435, output_rate_per_1m: 0.87, cache_read_rate_per_1m: 0.0435, cache_create_rate_per_1m: 0.435 },
  { model: 'deepseek-v4-flash', provider: 'deepseek', input_rate_per_1m: 0.14, output_rate_per_1m: 0.28, cache_read_rate_per_1m: 0.014, cache_create_rate_per_1m: 0.14 },

  // Zhipu AI (GLM)
  { model: 'glm-5.2', provider: 'zhipu', input_rate_per_1m: 1.4, output_rate_per_1m: 4.4, cache_read_rate_per_1m: 0.7, cache_create_rate_per_1m: 1.4 },

  // Modal / Moonshot
  { model: 'moonshotai/kimi-k3', provider: 'modal', input_rate_per_1m: 5.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 1.75, cache_create_rate_per_1m: 5.0 },
  { model: 'kimi-k2.7-code', provider: 'moonshot', input_rate_per_1m: 1.0, output_rate_per_1m: 3.0, cache_read_rate_per_1m: 0.1, cache_create_rate_per_1m: 1.0 },
  { model: 'kimi-k2.6', provider: 'moonshot', input_rate_per_1m: 0.6, output_rate_per_1m: 1.8, cache_read_rate_per_1m: 0.06, cache_create_rate_per_1m: 0.6 }
];

// Initialize with fallback rates immediately
for (const item of FALLBACK_PRICING) {
  pricingCache.set(item.model.toLowerCase(), {
    model: item.model,
    provider: item.provider,
    input_rate_per_1m: parseFloat(item.input_rate_per_1m),
    output_rate_per_1m: parseFloat(item.output_rate_per_1m),
    cache_read_rate_per_1m: parseFloat(item.cache_read_rate_per_1m),
    cache_create_rate_per_1m: parseFloat(item.cache_create_rate_per_1m)
  });
}

/**
 * Loads or refreshes the in-memory cache from public.model_pricing
 */
export async function loadModelPricing() {
  try {
    const res = await query(`
      SELECT model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m
      FROM public.model_pricing
      WHERE effective_until IS NULL OR effective_until > NOW()
    `);
    if (res && res.rows && res.rows.length > 0) {
      const newCache = new Map();
      for (const row of res.rows) {
        newCache.set(row.model.toLowerCase(), {
          model: row.model,
          provider: row.provider,
          input_rate_per_1m: parseFloat(row.input_rate_per_1m),
          output_rate_per_1m: parseFloat(row.output_rate_per_1m),
          cache_read_rate_per_1m: parseFloat(row.cache_read_rate_per_1m),
          cache_create_rate_per_1m: parseFloat(row.cache_create_rate_per_1m)
        });
      }
      pricingCache = newCache;
      isInitialized = true;
    }
  } catch (err) {
    console.warn('[ModelPricingService] Failed to load model pricing from DB, using fallback cache:', err.message);
  }
}

// Trigger initial load asynchronously
loadModelPricing().catch(() => {});

/**
 * Returns all active model pricing records
 */
export function getAllModelPricing() {
  return Array.from(pricingCache.values());
}

/**
 * Force reload pricing from DB
 */
export async function reloadPricingCache() {
  await loadModelPricing();
  return getAllModelPricing();
}

/**
 * Canonical pricing function used across the entire application.
 * Returns rates per individual token (i.e. rate_per_1m / 1,000,000).
 *
 * @param {string} model - Name or ID of the model
 * @param {string} [provider] - Optional provider hint
 * @returns {{ inputRate: number, cacheReadRate: number, cacheCreateRate: number, outputRate: number }}
 */
export function getModelRates(model, provider) {
  const m = (model || '').toLowerCase().trim();
  const prov = (provider || '').toLowerCase().trim();

  // 1. Direct exact match in pricing cache
  if (pricingCache.has(m)) {
    const entry = pricingCache.get(m);
    return {
      inputRate: entry.input_rate_per_1m / 1000000,
      outputRate: entry.output_rate_per_1m / 1000000,
      cacheReadRate: entry.cache_read_rate_per_1m / 1000000,
      cacheCreateRate: entry.cache_create_rate_per_1m / 1000000
    };
  }

  // 2. Exact match with provider prefix stripped (e.g. 'openai/gpt-5.6-sol' -> 'gpt-5.6-sol')
  const strippedModel = m.includes('/') ? m.split('/').slice(1).join('/') : m;
  if (pricingCache.has(strippedModel)) {
    const entry = pricingCache.get(strippedModel);
    return {
      inputRate: entry.input_rate_per_1m / 1000000,
      outputRate: entry.output_rate_per_1m / 1000000,
      cacheReadRate: entry.cache_read_rate_per_1m / 1000000,
      cacheCreateRate: entry.cache_create_rate_per_1m / 1000000
    };
  }

  // 3. Fallback Substring / Alias Matching
  let matchedEntry = null;

  if (m.includes('sonnet-5') || m.includes('sonnet5')) {
    matchedEntry = pricingCache.get('claude-sonnet-5');
  } else if (m.includes('opus-5') || m.includes('opus5')) {
    matchedEntry = pricingCache.get('claude-opus-5');
  } else if (m.includes('3-5-sonnet') || m.includes('3.5-sonnet')) {
    matchedEntry = pricingCache.get('claude-3-5-sonnet');
  } else if (m.includes('3-5-haiku') || m.includes('3.5-haiku')) {
    matchedEntry = pricingCache.get('claude-3-5-haiku');
  } else if (m.includes('opus')) {
    matchedEntry = pricingCache.get('claude-3-opus');
  } else if (m.includes('sonnet')) {
    matchedEntry = pricingCache.get('claude-3-5-sonnet');
  } else if (m.includes('haiku')) {
    matchedEntry = pricingCache.get('claude-3-haiku');
  } else if (m.includes('gpt-5.6') || m.includes('sol')) {
    matchedEntry = pricingCache.get('gpt-5.6-sol');
  } else if (m.includes('gpt-4o-mini')) {
    matchedEntry = pricingCache.get('gpt-4o-mini');
  } else if (m.includes('gpt-4o')) {
    matchedEntry = pricingCache.get('gpt-4o');
  } else if (m.includes('o3')) {
    matchedEntry = pricingCache.get('o3');
  } else if (m.includes('o1')) {
    matchedEntry = pricingCache.get('o1');
  } else if (m.includes('gemini-3.1-pro') || m.includes('gemini-3.1-pro-preview')) {
    matchedEntry = pricingCache.get('gemini-3.1-pro-preview');
  } else if (m.includes('gemini-3.6-flash')) {
    matchedEntry = pricingCache.get('gemini-3.6-flash');
  } else if (m.includes('gemini-2.5-pro') || m.includes('gemini-1.5-pro') || m.includes('pro')) {
    matchedEntry = pricingCache.get('gemini-2.5-pro');
  } else if (m.includes('gemini-2.5-flash') || m.includes('gemini-2.0-flash') || m.includes('gemini-1.5-flash') || m.includes('gemini') || m.includes('flash')) {
    matchedEntry = pricingCache.get('gemini-2.5-flash');
  } else if (m.includes('deepseek-v4-pro')) {
    matchedEntry = pricingCache.get('deepseek-v4-pro');
  } else if (m.includes('deepseek')) {
    matchedEntry = pricingCache.get('deepseek-v4-flash');
  } else if (m.includes('glm') || m.includes('z-ai')) {
    matchedEntry = pricingCache.get('glm-5.2');
  } else if (prov === 'modal' || m.includes('modal') || m.includes('kimi')) {
    matchedEntry = pricingCache.get('moonshotai/kimi-k3');
  }

  if (matchedEntry) {
    return {
      inputRate: matchedEntry.input_rate_per_1m / 1000000,
      outputRate: matchedEntry.output_rate_per_1m / 1000000,
      cacheReadRate: matchedEntry.cache_read_rate_per_1m / 1000000,
      cacheCreateRate: matchedEntry.cache_create_rate_per_1m / 1000000
    };
  }

  // Default fallback (conservative GPT-4o tier)
  return {
    inputRate: 2.50 / 1000000,
    outputRate: 10.00 / 1000000,
    cacheReadRate: 1.25 / 1000000,
    cacheCreateRate: 2.50 / 1000000
  };
}
