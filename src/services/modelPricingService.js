import { query } from '../config/db.js';

/**
 * Unified Model Pricing Service
 * Single source of truth for token, cache, and dynamic time-of-day rates across SaaSCheck.
 */

// In-memory cache of model pricing rows
let pricingCache = new Map();
let isInitialized = false;

// Fallback hardcoded rates to guarantee synchronous non-null safety at boot
const FALLBACK_PRICING = [
  // OpenAI (https://openai.com/api/pricing/)
  { model: 'gpt-6-astra', provider: 'openai', input_rate_per_1m: 10.0, output_rate_per_1m: 50.0, cache_read_rate_per_1m: 1.0, cache_create_rate_per_1m: 12.5, cache_create_1h_rate_per_1m: 12.5 },
  { model: 'gpt-5.6-sol', provider: 'openai', input_rate_per_1m: 5.0, output_rate_per_1m: 30.0, cache_read_rate_per_1m: 2.5, cache_create_rate_per_1m: 5.0, cache_create_1h_rate_per_1m: 5.0 },
  { model: 'gpt-4o', provider: 'openai', input_rate_per_1m: 2.5, output_rate_per_1m: 10.0, cache_read_rate_per_1m: 1.25, cache_create_rate_per_1m: 2.5, cache_create_1h_rate_per_1m: 2.5 },
  { model: 'gpt-4o-mini', provider: 'openai', input_rate_per_1m: 0.15, output_rate_per_1m: 0.6, cache_read_rate_per_1m: 0.075, cache_create_rate_per_1m: 0.15, cache_create_1h_rate_per_1m: 0.15 },
  { model: 'o3', provider: 'openai', input_rate_per_1m: 2.0, output_rate_per_1m: 8.0, cache_read_rate_per_1m: 1.0, cache_create_rate_per_1m: 2.0, cache_create_1h_rate_per_1m: 2.0 },
  { model: 'o1', provider: 'openai', input_rate_per_1m: 15.0, output_rate_per_1m: 60.0, cache_read_rate_per_1m: 7.5, cache_create_rate_per_1m: 15.0, cache_create_1h_rate_per_1m: 15.0 },

  // Anthropic (https://docs.anthropic.com/en/docs/about-claude/models)
  { model: 'claude-opus-5-5', provider: 'anthropic', input_rate_per_1m: 4.0, output_rate_per_1m: 20.0, cache_read_rate_per_1m: 0.20, cache_create_rate_per_1m: 5.0, cache_create_5m_rate_per_1m: 5.0, cache_create_1h_rate_per_1m: 8.0 },
  { model: 'claude-fable-5', provider: 'anthropic', input_rate_per_1m: 10.0, output_rate_per_1m: 50.0, cache_read_rate_per_1m: 1.0, cache_create_rate_per_1m: 12.5, cache_create_5m_rate_per_1m: 12.5, cache_create_1h_rate_per_1m: 20.0 },
  { model: 'claude-opus-5', provider: 'anthropic', input_rate_per_1m: 5.0, output_rate_per_1m: 25.0, cache_read_rate_per_1m: 0.5, cache_create_rate_per_1m: 6.25, cache_create_5m_rate_per_1m: 6.25, cache_create_1h_rate_per_1m: 10.0 },
  { model: 'claude-sonnet-5', provider: 'anthropic', input_rate_per_1m: 2.0, output_rate_per_1m: 10.0, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 2.5, cache_create_5m_rate_per_1m: 2.5, cache_create_1h_rate_per_1m: 4.0 },
  { model: 'claude-haiku-4.5', provider: 'anthropic', input_rate_per_1m: 1.0, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.1, cache_create_rate_per_1m: 1.25, cache_create_5m_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 2.0 },
  { model: 'claude-3-5-sonnet', provider: 'anthropic', input_rate_per_1m: 3.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 0.3, cache_create_rate_per_1m: 3.75, cache_create_5m_rate_per_1m: 3.75, cache_create_1h_rate_per_1m: 6.0 },
  { model: 'claude-3-5-haiku', provider: 'anthropic', input_rate_per_1m: 0.8, output_rate_per_1m: 4.0, cache_read_rate_per_1m: 0.08, cache_create_rate_per_1m: 1.0, cache_create_5m_rate_per_1m: 1.0, cache_create_1h_rate_per_1m: 1.6 },
  { model: 'claude-3-opus', provider: 'anthropic', input_rate_per_1m: 15.0, output_rate_per_1m: 75.0, cache_read_rate_per_1m: 1.5, cache_create_rate_per_1m: 18.75, cache_create_5m_rate_per_1m: 18.75, cache_create_1h_rate_per_1m: 30.0 },
  { model: 'claude-3-haiku', provider: 'anthropic', input_rate_per_1m: 0.25, output_rate_per_1m: 1.25, cache_read_rate_per_1m: 0.025, cache_create_rate_per_1m: 0.3125, cache_create_5m_rate_per_1m: 0.3125, cache_create_1h_rate_per_1m: 0.5 },

  // Google Gemini (https://ai.google.dev/gemini-api/docs/pricing)
  { model: 'gemini-3.1-pro-preview', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 1.25 },
  { model: 'gemini-3.6-flash', provider: 'google', input_rate_per_1m: 0.75, output_rate_per_1m: 3.75, cache_read_rate_per_1m: 0.1875, cache_create_rate_per_1m: 0.75, cache_create_1h_rate_per_1m: 0.75 },
  { model: 'gemini-2.5-pro', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 1.25 },
  { model: 'gemini-2.5-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075, cache_create_1h_rate_per_1m: 0.075 },
  { model: 'gemini-2.0-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075, cache_create_1h_rate_per_1m: 0.075 },
  { model: 'gemini-1.5-pro', provider: 'google', input_rate_per_1m: 1.25, output_rate_per_1m: 5.0, cache_read_rate_per_1m: 0.3125, cache_create_rate_per_1m: 1.25, cache_create_1h_rate_per_1m: 1.25 },
  { model: 'gemini-1.5-flash', provider: 'google', input_rate_per_1m: 0.075, output_rate_per_1m: 0.3, cache_read_rate_per_1m: 0.01875, cache_create_rate_per_1m: 0.075, cache_create_1h_rate_per_1m: 0.075 },

  // DeepSeek (https://api-docs.deepseek.com/quick_start/pricing)
  { 
    model: 'deepseek-v4-pro', 
    provider: 'deepseek', 
    input_rate_per_1m: 0.66, 
    output_rate_per_1m: 1.98, 
    cache_read_rate_per_1m: 0.022, 
    cache_create_rate_per_1m: 0.66,
    cache_create_1h_rate_per_1m: 0.66,
    input_rate_peak: 1.32,
    output_rate_peak: 3.96,
    cache_read_rate_peak: 0.044
  },
  { 
    model: 'deepseek-v4-flash', 
    provider: 'deepseek', 
    input_rate_per_1m: 0.22, 
    output_rate_per_1m: 0.66, 
    cache_read_rate_per_1m: 0.007, 
    cache_create_rate_per_1m: 0.22,
    cache_create_1h_rate_per_1m: 0.22,
    input_rate_peak: 0.44,
    output_rate_peak: 1.32,
    cache_read_rate_peak: 0.014
  },
  { 
    model: 'deepseek-v4-flash-vision-exp', 
    provider: 'deepseek', 
    input_rate_per_1m: 0.22, 
    output_rate_per_1m: 0.66, 
    cache_read_rate_per_1m: 0.007, 
    cache_create_rate_per_1m: 0.22,
    cache_create_1h_rate_per_1m: 0.22,
    input_rate_peak: 0.44,
    output_rate_peak: 1.32,
    cache_read_rate_peak: 0.014
  },

  // Zhipu AI (GLM) (https://open.bigmodel.cn/pricing)
  { model: 'glm-5.2', provider: 'zhipu', input_rate_per_1m: 1.4, output_rate_per_1m: 4.4, cache_read_rate_per_1m: 0.7, cache_create_rate_per_1m: 1.4, cache_create_1h_rate_per_1m: 1.4 },

  // Modal / Moonshot Kimi (https://platform.moonshot.cn/pricing)
  { model: 'moonshotai/kimi-k3', provider: 'modal', input_rate_per_1m: 5.0, output_rate_per_1m: 15.0, cache_read_rate_per_1m: 1.75, cache_create_rate_per_1m: 5.0, cache_create_1h_rate_per_1m: 5.0 },

  // AWS Bedrock (https://aws.amazon.com/bedrock/pricing/)
  { model: 'us.amazon.nova-pro-v1:0', provider: 'amazon', input_rate_per_1m: 0.8, output_rate_per_1m: 3.2, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 0.8, cache_create_1h_rate_per_1m: 0.8 },
  { model: 'amazon.nova-pro-v1:0', provider: 'amazon', input_rate_per_1m: 0.8, output_rate_per_1m: 3.2, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 0.8, cache_create_1h_rate_per_1m: 0.8 },
  { model: 'nova-pro', provider: 'amazon', input_rate_per_1m: 0.8, output_rate_per_1m: 3.2, cache_read_rate_per_1m: 0.2, cache_create_rate_per_1m: 0.8, cache_create_1h_rate_per_1m: 0.8 }
];

function populateFallbackPricing(targetMap) {
  for (const item of FALLBACK_PRICING) {
    const rate5m = item.cache_create_5m_rate_per_1m != null ? parseFloat(item.cache_create_5m_rate_per_1m) : parseFloat(item.cache_create_rate_per_1m);
    const rate1h = item.cache_create_1h_rate_per_1m != null 
      ? parseFloat(item.cache_create_1h_rate_per_1m) 
      : (item.provider === 'anthropic' ? parseFloat(item.input_rate_per_1m) * 2.0 : rate5m);

    targetMap.set(item.model.toLowerCase(), {
      model: item.model,
      provider: item.provider,
      input_rate_per_1m: parseFloat(item.input_rate_per_1m),
      output_rate_per_1m: parseFloat(item.output_rate_per_1m),
      cache_read_rate_per_1m: parseFloat(item.cache_read_rate_per_1m),
      cache_create_rate_per_1m: rate5m,
      cache_create_5m_rate_per_1m: rate5m,
      cache_create_1h_rate_per_1m: rate1h,
      input_rate_peak: item.input_rate_peak != null ? parseFloat(item.input_rate_peak) : null,
      output_rate_peak: item.output_rate_peak != null ? parseFloat(item.output_rate_peak) : null,
      cache_read_rate_peak: item.cache_read_rate_peak != null ? parseFloat(item.cache_read_rate_peak) : null
    });
  }
}

// Initialize with fallback rates immediately
populateFallbackPricing(pricingCache);

/**
 * Loads or refreshes the in-memory cache from public.model_pricing
 */
export async function loadModelPricing() {
  try {
    const res = await query(`
      SELECT model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m,
             COALESCE(cache_create_5m_rate_per_1m, cache_create_rate_per_1m) as cache_create_5m_rate_per_1m,
             COALESCE(cache_create_1h_rate_per_1m, cache_create_rate_per_1m) as cache_create_1h_rate_per_1m,
             input_rate_peak, output_rate_peak, cache_read_rate_peak
      FROM public.model_pricing
      WHERE effective_until IS NULL OR effective_until > NOW()
    `);
    if (res && res.rows && res.rows.length > 0) {
      const newCache = new Map();
      populateFallbackPricing(newCache);
      for (const row of res.rows) {
        const rate5m = row.cache_create_5m_rate_per_1m != null
          ? parseFloat(row.cache_create_5m_rate_per_1m)
          : parseFloat(row.cache_create_rate_per_1m);
        const rate1h = row.cache_create_1h_rate_per_1m != null
          ? parseFloat(row.cache_create_1h_rate_per_1m)
          : (row.provider === 'anthropic' ? parseFloat(row.input_rate_per_1m) * 2.0 : rate5m);

        newCache.set(row.model.toLowerCase(), {
          model: row.model,
          provider: row.provider,
          input_rate_per_1m: parseFloat(row.input_rate_per_1m),
          output_rate_per_1m: parseFloat(row.output_rate_per_1m),
          cache_read_rate_per_1m: parseFloat(row.cache_read_rate_per_1m),
          cache_create_rate_per_1m: rate5m,
          cache_create_5m_rate_per_1m: rate5m,
          cache_create_1h_rate_per_1m: rate1h,
          input_rate_peak: row.input_rate_peak != null ? parseFloat(row.input_rate_peak) : null,
          output_rate_peak: row.output_rate_peak != null ? parseFloat(row.output_rate_peak) : null,
          cache_read_rate_peak: row.cache_read_rate_peak != null ? parseFloat(row.cache_read_rate_peak) : null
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
 * Evaluates whether a given timestamp falls within DeepSeek's off-peak window.
 * Schedule: Beijing Time (UTC+8) 00:30–08:30 is off-peak -> UTC 16:30–00:30.
 *
 * @param {number|Date|string} [timestamp=Date.now()] - Timestamp to evaluate
 * @returns {boolean} True if off-peak, false if peak
 */
export function isDeepSeekOffPeak(timestamp = Date.now()) {
  const date = (typeof timestamp === 'number' || typeof timestamp === 'string')
    ? new Date(timestamp)
    : (timestamp instanceof Date ? timestamp : new Date());

  if (isNaN(date.getTime())) return false; // Fail safe to standard peak on invalid date

  const utcHours = date.getUTCHours();
  const utcMinutes = date.getUTCMinutes();
  const utcSeconds = date.getUTCSeconds();
  const totalUtcSeconds = (utcHours * 3600) + (utcMinutes * 60) + utcSeconds;

  // 16:30:00 UTC = 59,400 seconds (16 * 3600 + 30 * 60)
  // 00:30:00 UTC = 1,800 seconds  (0 * 3600 + 30 * 60)
  // Off-peak spans across midnight: [16:30:00 through 23:59:59] OR [00:00:00 through 00:30:00]
  return totalUtcSeconds >= 59400 || totalUtcSeconds <= 1800;
}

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
 * Supports dynamic peak / off-peak time-of-day billing when timestamp is provided.
 *
 * @param {string} model - Name or ID of the model
 * @param {string} [provider] - Optional provider hint
 * @param {number|Date|string} [timestamp=Date.now()] - Request timestamp for time-of-day rates
 * @returns {{ inputRate: number, cacheReadRate: number, cacheCreateRate: number, outputRate: number, isPeak?: boolean }}
 */
export function getModelRates(model, provider, timestamp = Date.now(), cacheTtl = '5m') {
  const m = (model || '').toLowerCase().trim();
  const prov = (provider || '').toLowerCase().trim();
  const is1h = (cacheTtl || '').toLowerCase().trim() === '1h';

  let matchedEntry = null;

  // 1. Direct exact match in pricing cache
  if (pricingCache.has(m)) {
    matchedEntry = pricingCache.get(m);
  } else {
    // 2. Exact match with provider prefix stripped (e.g. 'deepseek/deepseek-v4-pro' -> 'deepseek-v4-pro')
    const strippedModel = m.includes('/') ? m.split('/').slice(1).join('/') : m;
    if (pricingCache.has(strippedModel)) {
      matchedEntry = pricingCache.get(strippedModel);
    }
  }

  // 3. Fallback Provider-Scoped Family / Alias Matching if no direct key matched
  if (!matchedEntry) {
    // Resolve effective provider:
    // If model namespace explicitly declares provider (e.g. AWS Bedrock 'us.amazon.', 'meta.', 'mistral.', etc.), that overrides generic or mistaken provider hints
    let prov = (provider || '').toLowerCase().trim();
    if (m.startsWith('us.amazon.') || m.startsWith('amazon.') || m.includes('nova-') || m.includes('amazon.nova')) {
      prov = 'amazon';
    } else if (m.startsWith('us.anthropic.') || m.startsWith('anthropic.') || m.includes('claude-')) {
      prov = 'anthropic';
    } else if (m.startsWith('meta.') || m.startsWith('us.meta.') || m.includes('llama')) {
      prov = 'meta';
    } else if (m.startsWith('mistral.') || m.startsWith('us.mistral.') || m.includes('mixtral') || m.includes('mistral')) {
      prov = 'mistral';
    } else if (m.startsWith('gemini-') || m.includes('google/')) {
      prov = 'google';
    } else if (m.startsWith('deepseek-') || m.includes('deepseek/')) {
      prov = 'deepseek';
    } else if (!prov || prov === 'openai-compatible' || prov === 'anthropic-compatible' || prov === 'gemini-compatible' || prov === 'ai-gateway') {
      if (m.startsWith('gpt-') || m.startsWith('o1') || m.startsWith('o3') || m.startsWith('o4')) {
        prov = 'openai';
      } else if (m.includes('glm-') || m.includes('z-ai/')) {
        prov = 'zhipu';
      } else if (m.includes('kimi') || m.includes('moonshot')) {
        prov = 'moonshot';
      }
    }

    // PROVIDER-SCOPED MATCHING ONLY — PREVENTS CROSS-PROVIDER MATCHING
    if (prov === 'anthropic') {
      if ((/opus[-_.]?5[-_.]5(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('opus-5-5') || m.endsWith('opus-5.5')) 
          && !/opus[-_.]?5[-_.]5[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-5-5');
      } else if ((/opus[-_.]?5(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('opus-5')) 
                 && !/opus[-_.]?5[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-opus-5');
      } else if ((/sonnet[-_.]?5(?:-(?:20\d{6}|v\d+|preview|latest)|(?:\b|[^0-9.-]))/i.test(m) || m.endsWith('sonnet-5')) 
                 && !/sonnet[-_.]?5[-_.]\d{1,2}(?!\d)/i.test(m)) {
        matchedEntry = pricingCache.get('claude-sonnet-5');
      } else if (m.includes('fable-5')) {
        matchedEntry = pricingCache.get('claude-fable-5');
      } else if (m.includes('haiku-4.5') || m.includes('haiku-4-5')) {
        matchedEntry = pricingCache.get('claude-haiku-4.5');
      } else if (m.includes('3-5-sonnet') || m.includes('3.5-sonnet')) {
        matchedEntry = pricingCache.get('claude-3-5-sonnet');
      } else if (m.includes('3-5-haiku') || m.includes('3.5-haiku')) {
        matchedEntry = pricingCache.get('claude-3-5-haiku');
      } else if (m.includes('3-opus') || m.includes('3.0-opus')) {
        matchedEntry = pricingCache.get('claude-3-opus');
      } else if (m.includes('3-haiku') || m.includes('3.0-haiku')) {
        matchedEntry = pricingCache.get('claude-3-haiku');
      }
    } else if (prov === 'google') {
      if (m.includes('gemini-3.1-pro')) {
        matchedEntry = pricingCache.get('gemini-3.1-pro-preview');
      } else if (m.includes('gemini-3.6-flash')) {
        matchedEntry = pricingCache.get('gemini-3.6-flash');
      } else if (m.includes('gemini-2.5-pro') || m.includes('gemini-1.5-pro')) {
        matchedEntry = pricingCache.get('gemini-2.5-pro');
      } else if (m.includes('gemini-2.5-flash') || m.includes('gemini-2.0-flash') || m.includes('gemini-1.5-flash')) {
        matchedEntry = pricingCache.get('gemini-2.5-flash');
      }
    } else if (prov === 'openai') {
      if (m.includes('gpt-6-astra') || m.includes('astra')) {
        matchedEntry = pricingCache.get('gpt-6-astra');
      } else if (m.includes('gpt-5.6-sol') || m.includes('gpt-5.6-luna')) {
        matchedEntry = pricingCache.get('gpt-5.6-sol');
      } else if (m.includes('gpt-4o-mini')) {
        matchedEntry = pricingCache.get('gpt-4o-mini');
      } else if (m.includes('gpt-4o')) {
        matchedEntry = pricingCache.get('gpt-4o');
      } else if (m === 'o3' || m.startsWith('o3-') || m.includes('/o3')) {
        matchedEntry = pricingCache.get('o3');
      } else if (m === 'o1' || m.startsWith('o1-') || m.includes('/o1')) {
        matchedEntry = pricingCache.get('o1');
      }
    } else if (prov === 'amazon' || prov === 'bedrock') {
      if (m.includes('nova-pro')) {
        matchedEntry = pricingCache.get('us.amazon.nova-pro-v1:0') || pricingCache.get('nova-pro');
      }
    } else if (prov === 'deepseek') {
      if (m.includes('deepseek-v4-pro')) {
        matchedEntry = pricingCache.get('deepseek-v4-pro');
      } else if (m.includes('deepseek-v4-flash') || m.includes('deepseek-chat') || m.includes('deepseek-reasoner')) {
        matchedEntry = pricingCache.get('deepseek-v4-flash');
      }
    } else if (prov === 'zhipu') {
      if (m.includes('glm-5.2') || m.includes('glm')) {
        matchedEntry = pricingCache.get('glm-5.2');
      }
    } else if (prov === 'modal' || prov === 'moonshot') {
      if (m.includes('kimi-k3') || m.includes('kimi-k2.7') || m.includes('kimi-k2.6')) {
        matchedEntry = pricingCache.get('moonshotai/kimi-k3');
      }
    }
  }

  if (matchedEntry) {
    const rate1h = matchedEntry.cache_create_1h_rate_per_1m != null
      ? matchedEntry.cache_create_1h_rate_per_1m
      : (matchedEntry.provider === 'anthropic' ? matchedEntry.input_rate_per_1m * 2.0 : matchedEntry.cache_create_rate_per_1m);
    const rate5m = matchedEntry.cache_create_5m_rate_per_1m != null
      ? matchedEntry.cache_create_5m_rate_per_1m
      : matchedEntry.cache_create_rate_per_1m;
    const effectiveCreateRate1m = is1h ? rate1h : rate5m;

    // Check if model has dynamic peak pricing (e.g. DeepSeek Beijing time-of-day)
    if (matchedEntry.provider === 'deepseek' && matchedEntry.input_rate_peak != null) {
      const isOffPeak = isDeepSeekOffPeak(timestamp);
      if (!isOffPeak) {
        // Peak Time-of-Day Rates
        return {
          inputRate: matchedEntry.input_rate_peak / 1000000,
          outputRate: matchedEntry.output_rate_peak / 1000000,
          cacheReadRate: matchedEntry.cache_read_rate_peak / 1000000,
          cacheCreateRate: matchedEntry.input_rate_peak / 1000000,
          cacheCreateRate5m: matchedEntry.input_rate_peak / 1000000,
          cacheCreateRate1h: matchedEntry.input_rate_peak / 1000000,
          isPeak: true,
          isFallbackRate: false
        };
      }
    }

    // Standard Flat or Off-Peak Rates
    return {
      inputRate: matchedEntry.input_rate_per_1m / 1000000,
      outputRate: matchedEntry.output_rate_per_1m / 1000000,
      cacheReadRate: matchedEntry.cache_read_rate_per_1m / 1000000,
      cacheCreateRate: effectiveCreateRate1m / 1000000,
      cacheCreateRate5m: rate5m / 1000000,
      cacheCreateRate1h: rate1h / 1000000,
      isPeak: false,
      isFallbackRate: false
    };
  }

  // Default fallback (conservative GPT-4o tier)
  return {
    inputRate: 2.50 / 1000000,
    outputRate: 10.00 / 1000000,
    cacheReadRate: 1.25 / 1000000,
    cacheCreateRate: (is1h ? 5.00 : 2.50) / 1000000,
    cacheCreateRate5m: 2.50 / 1000000,
    cacheCreateRate1h: 5.00 / 1000000,
    isPeak: false,
    isFallbackRate: true
  };
}
