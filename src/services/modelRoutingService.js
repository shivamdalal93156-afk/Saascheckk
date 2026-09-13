import { query } from '../config/db.js';
import { getModelRates } from './modelPricingService.js';
import { classifyComplexity } from './taskClassifier.js';
import { getBenchmarkScoresCached, setBenchmarkScoresCached } from '../utils/backendCache.js';
import { extractCanonicalReasoning } from './schemaTranslationService.js';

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
      if (url.includes('google') || url.includes('gemini') || url.includes('generativelanguage')) {
        providers.add('google');
      }
    }

    return providers;
  } catch (err) {
    console.error('[Model Routing] Error fetching available providers for org:', err.message);
    return new Set(['openai']); // Default fallback
  }
}

/**
 * Single-sourced static fallback map of actual models to ordered list of active 2026 verified candidate models with provider tags.
 * Used whenever getBenchmarkAwareSuggestedModel has no benchmark score row for a category/model.
 * 
 * NOTE ON MOONSHOT EXCLUSION: kimi-k2.5 is permanently excluded from all fallback lists and model_benchmark_scores
 * due to its scheduled platform sunset on 2026-08-31 and account registration block for new Moonshot accounts.
 * Do NOT add kimi-k2.5 in future updates. Active fallback models for Moonshot are kimi-k2.7-code and kimi-k2.6.
 */
const CHEAPER_MODEL_CANDIDATES = {
  'claude-opus-5': [
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'claude-haiku-4.5', provider: 'anthropic' },
    { model: 'deepseek-v4-pro', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'claude-sonnet-5', provider: 'anthropic' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'gpt-5.6-sol': [
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'claude-haiku-4.5', provider: 'anthropic' },
    { model: 'deepseek-v4-pro', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'claude-sonnet-5', provider: 'anthropic' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'claude-sonnet-5': [
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'claude-haiku-4.5', provider: 'anthropic' },
    { model: 'deepseek-v4-pro', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'claude-3-5-sonnet': [
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'claude-haiku-4.5', provider: 'anthropic' },
    { model: 'deepseek-v4-pro', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'gpt-4o': [
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'deepseek-v4-pro', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'gemini-3.0-pro': [
    { model: 'gpt-4o-mini', provider: 'openai' },
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'claude-sonnet-5', provider: 'anthropic' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'gemini-1.5-pro': [
    { model: 'gpt-4o-mini', provider: 'openai' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'claude-sonnet-5', provider: 'anthropic' }
  ],
  'o1': [
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'deepseek-v4-pro', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'o3': [
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'deepseek-v4-pro', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'gemini-3.1-pro-preview': [
    { model: 'gemini-3.6-flash', provider: 'google' },
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'glm-5.2', provider: 'zhipu' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'moonshotai/kimi-k3': [
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ],
  'kimi-k3': [
    { model: 'kimi-k2.7-code', provider: 'moonshot' },
    { model: 'kimi-k2.6', provider: 'moonshot' },
    { model: 'deepseek-v4-flash', provider: 'deepseek' },
    { model: 'gpt-5.6-luna', provider: 'openai' }
  ]
};

/**
 * Helper to enforce schema shape compatibility between endpoint route mode
 * and upstream candidate model provider.
 * Prevents cross-provider schema failures until full translation layer is enabled.
 */
export function isModelShapeCompatible(candidateModel, compatibilityMode = 'openai-compatible') {
  const provider = getProviderForModel(candidateModel);

  if (compatibilityMode === 'openai-compatible') {
    const ALLOWED_OPENAI_SHAPE_PROVIDERS = new Set(['openai', 'deepseek', 'zhipu', 'moonshot', 'google', 'anthropic']);
    return ALLOWED_OPENAI_SHAPE_PROVIDERS.has(provider);
  }

  if (compatibilityMode === 'anthropic-compatible') {
    const ALLOWED_ANTHROPIC_SHAPE_PROVIDERS = new Set(['anthropic', 'openai', 'deepseek', 'zhipu', 'moonshot', 'google']);
    return ALLOWED_ANTHROPIC_SHAPE_PROVIDERS.has(provider);
  }

  if (compatibilityMode === 'gemini-compatible') {
    const ALLOWED_GEMINI_SHAPE_PROVIDERS = new Set(['google', 'openai', 'anthropic', 'deepseek', 'zhipu', 'moonshot']);
    return ALLOWED_GEMINI_SHAPE_PROVIDERS.has(provider);
  }

  return provider === 'openai' || provider === 'anthropic';
}

/**
 * Explicit, exact-match allow-lists of models supporting native reasoning/thinking parameters.
 * Citations:
 * - Anthropic: Extended thinking launched with Claude 3.7 Sonnet (2025-02) and Claude 4/5 (Claude Sonnet 5, Claude Opus 5).
 *   Claude 3.5 Sonnet, Claude 3.5 Haiku, Claude Haiku 4.5, and Claude 3 Opus do NOT support the thinking parameter.
 * - OpenAI: reasoning_effort parameter is only supported on o1, o3, gpt-5.6-sol, and gpt-5.6-luna.
 *   gpt-4o, gpt-4o-mini, gpt-4, and gpt-3.5-turbo reject reasoning_effort.
 * - Google: thinkingConfig is only supported on Gemini 2.0 Flash Thinking, Gemini 2.5 (Pro/Flash), and Gemini 3.x (Pro/Flash).
 *   Gemini 1.5 (Pro/Flash/Flash-8B), Gemini 2.0 Flash-Lite, and Gemini 1.0 Ultra do NOT support thinkingConfig.
 * - DeepSeek: Reasoning mode supported on deepseek-r1, deepseek-reasoner, and deepseek-v4-pro.
 *   deepseek-v4-flash and deepseek-chat are standard non-reasoning models.
 * - Moonshot: Reasoning mode supported on kimi-k3 and kimi-k2.7 / kimi-k2.7-code.
 *   kimi-k2.6 is standard non-reasoning.
 */
const REASONING_MODELS_ANTHROPIC = new Set([
  'claude-3-7-sonnet',
  'claude-3-7-sonnet-20250219',
  'claude-sonnet-5',
  'claude-opus-5'
]);

const REASONING_MODELS_OPENAI = new Set([
  'o1',
  'o1-2024-12-17',
  'o1-preview',
  'o1-mini',
  'o3',
  'o3-mini',
  'o3-mini-2025-01-31',
  'o3-pro',
  'gpt-5.6-sol',
  'gpt-5.6-luna'
]);

const REASONING_MODELS_GOOGLE = new Set([
  'gemini-2.0-flash-thinking-exp',
  'gemini-2.0-flash-thinking-exp-01-21',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-3.0-pro',
  'gemini-3.1-pro-preview',
  'gemini-3.6-flash'
]);

const REASONING_MODELS_DEEPSEEK = new Set([
  'deepseek-r1',
  'deepseek-reasoner',
  'deepseek-v4-pro'
]);

const REASONING_MODELS_MOONSHOT = new Set([
  'kimi-k3',
  'moonshotai/kimi-k3',
  'kimi-k2.7',
  'kimi-k2.7-code'
]);

/**
 * Valid canonical reasoning effort tiers:
 * 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
 */
export const CANONICAL_EFFORT_TIERS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

/**
 * Exact-match allow-list of valid reasoning tiers per model family.
 */
export function getModelSupportedEffortTiers(modelName) {
  if (!modelName || typeof modelName !== 'string') return new Set(['none']);
  const m = modelName.trim().toLowerCase().replace(/^google\//, '').replace(/^openai\//, '').replace(/^anthropic\//, '');

  if (REASONING_MODELS_ANTHROPIC.has(m)) return new Set(['low', 'medium', 'high', 'xhigh', 'max']);
  if (REASONING_MODELS_OPENAI.has(m)) return new Set(['low', 'medium', 'high', 'xhigh', 'max']);
  if (REASONING_MODELS_GOOGLE.has(m)) return new Set(['low', 'medium', 'high']);
  if (REASONING_MODELS_DEEPSEEK.has(m)) return new Set(['low', 'high', 'max']);
  if (REASONING_MODELS_MOONSHOT.has(m)) return new Set(['low', 'medium', 'high']);

  return new Set(['none']);
}

/**
 * Helper to identify if a model natively supports reasoning / thinking parameters.
 * Uses strict exact-match lookup against verified provider allow-lists.
 */
export function modelSupportsReasoning(modelName) {
  if (!modelName || typeof modelName !== 'string') return false;
  const m = modelName.trim().toLowerCase().replace(/^google\//, '').replace(/^openai\//, '').replace(/^anthropic\//, '');

  if (REASONING_MODELS_ANTHROPIC.has(m)) return true;
  if (REASONING_MODELS_OPENAI.has(m)) return true;
  if (REASONING_MODELS_GOOGLE.has(m)) return true;
  if (REASONING_MODELS_DEEPSEEK.has(m)) return true;
  if (REASONING_MODELS_MOONSHOT.has(m)) return true;

  return false;
}

/**
 * Resolves suggested cheaper model based on task complexity or category,
 * filtering strictly by configured providers for org and request shape compatibility mode.
 * When hasReasoningIntent is true, candidates without reasoning support are disqualified.
 */
export function getSuggestedModel(categoryOrComplexity, actualModel, configuredProviders, compatibilityMode = 'openai-compatible', hasReasoningIntent = false) {
  if (!actualModel || !configuredProviders || configuredProviders.size === 0) {
    return null;
  }

  // If complexity is high (4 or 5), do NOT auto-route to cheap models
  if (typeof categoryOrComplexity === 'number' && categoryOrComplexity >= 4) {
    return null;
  }

  const modelLower = actualModel.toLowerCase();

  // Exact match key lookup first
  let key = Object.keys(CHEAPER_MODEL_CANDIDATES).find(k => k === modelLower);

  if (!key) {
    const prov = getProviderForModel(modelLower);
    if (prov === 'anthropic') {
      if (modelLower.includes('opus')) key = 'claude-opus-5';
      else if (modelLower.includes('sonnet')) key = 'claude-sonnet-5';
    } else if (prov === 'openai') {
      if (modelLower.includes('sol')) key = 'gpt-5.6-sol';
      else if (modelLower === 'gpt-4o') key = 'gpt-4o';
      else if (modelLower === 'o1' || modelLower.startsWith('o1-preview')) key = 'o1';
    } else if (prov === 'moonshot') {
      if (modelLower.includes('kimi') || modelLower.includes('moonshot')) key = 'moonshotai/kimi-k3';
    } else if (prov === 'google') {
      if (modelLower.includes('gemini') && (modelLower.includes('pro') || modelLower.includes('ultra'))) key = 'gemini-3.0-pro';
    }
  }

  if (!key || !CHEAPER_MODEL_CANDIDATES[key]) {
    return null;
  }

  const candidates = CHEAPER_MODEL_CANDIDATES[key];

  // Filter candidates to ONLY providers configured for this org, excluding identical model, non-matching schema shape, and non-reasoning models when intent is requested
  const validCandidates = candidates.filter(c =>
    configuredProviders.has(c.provider) &&
    c.model !== actualModel &&
    isModelShapeCompatible(c.model, compatibilityMode) &&
    (!hasReasoningIntent || modelSupportsReasoning(c.model))
  );

  if (validCandidates.length === 0) {
    return null;
  }

  // Return the top (cheapest) candidate available to the org
  return validCandidates[0].model;
}

/**
 * Calculates estimated cost savings (USD and %) between actual and suggested models,
 * accounting for prompt cache discounts on the requested model vs cold cache state on cross-provider candidates.
 */
export function calculateSavings(actualModel, suggestedModel, inputTokens = 1000, outputTokens = 500, cacheReadTokens = 0, cacheCreationTokens = 0) {
  const actualRates = getModelRates(actualModel);
  const suggestedRates = getModelRates(suggestedModel);

  const readTokens = cacheReadTokens || 0;
  const createTokens = cacheCreationTokens || 0;
  const uncachedInput = Math.max(0, inputTokens - readTokens);

  // Actual cost accounts for existing warm prompt cache discount on actualModel
  const actualCost = (uncachedInput * actualRates.inputRate) +
    (readTokens * actualRates.cacheReadRate) +
    (createTokens * actualRates.cacheCreateRate) +
    (outputTokens * actualRates.outputRate);

  // Prompt cache is isolated per exact model (not just provider).
  // Any model switch produces a cold cache state on the candidate model.
  const isModelSwitch = (actualModel || '').toLowerCase() !== (suggestedModel || '').toLowerCase();
  const suggestedReadTokens = isModelSwitch ? 0 : readTokens;
  const suggestedUncachedInput = Math.max(0, inputTokens - suggestedReadTokens);

  const suggestedCost = (suggestedUncachedInput * suggestedRates.inputRate) +
    (suggestedReadTokens * suggestedRates.cacheReadRate) +
    (outputTokens * suggestedRates.outputRate);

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
 * Detects initial pre-stream refusal language or explicit upstream failure signals in initial chunk(s).
 */
export function detectInitialRefusalOrFailure(initialChunkText, statusCode = 200) {
  if (statusCode >= 400) {
    return { isRefusal: true, reason: `http_error_${statusCode}` };
  }

  if (!initialChunkText || typeof initialChunkText !== 'string') {
    return { isRefusal: true, reason: 'empty_initial_chunk' };
  }

  const clean = initialChunkText.trim().toLowerCase();

  if (clean.length === 0) {
    return { isRefusal: true, reason: 'empty_initial_chunk' };
  }

  const refusalRegex = /\b(cannot assist|unable to process|as an ai|i apologize, but i cannot|cannot fulfill|unsupported request|i cannot fulfill this|i am unable to help|sorry, but i cannot)\b/i;

  if (refusalRegex.test(clean)) {
    return { isRefusal: true, reason: 'pre_stream_refusal' };
  }

  return { isRefusal: false, reason: null };
}

/**
 * Post-hoc validation for routed completions after stream completion.
 * Checks for failures visible only at completion (malformed JSON, unexpected truncation).
 */
export function validatePostStreamOutput({ promptText, completionText, finishReason }) {
  if (!completionText || typeof completionText !== 'string') {
    return { isMiss: true, missReason: 'empty_completion' };
  }

  // 1. Truncation check
  if (finishReason === 'length') {
    return { isMiss: true, missReason: 'token_limit_truncated' };
  }

  // 2. Structured output JSON check
  const expectsJson = /\b(json|schema|format json|output json|return json)\b/i.test(promptText || '');
  if (expectsJson) {
    const firstBrace = completionText.indexOf('{');
    const lastBrace = completionText.lastIndexOf('}');
    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
      return { isMiss: true, missReason: 'malformed_json' };
    }
    try {
      JSON.parse(completionText.slice(firstBrace, lastBrace + 1));
    } catch (e) {
      return { isMiss: true, missReason: 'malformed_json' };
    }
  }

  return { isMiss: false, missReason: null };
}

/**
 * Helper to identify model provider string from model name.
 */
export function getProviderForModel(modelName) {
  if (!modelName) return 'openai';
  const lower = modelName.toLowerCase();
  if (lower.startsWith('us.amazon.') || lower.startsWith('amazon.') || lower.includes('nova-') || lower.includes('amazon.nova')) return 'amazon';
  if (lower.startsWith('meta.') || lower.startsWith('us.meta.') || lower.includes('llama')) return 'meta';
  if (lower.startsWith('mistral.') || lower.startsWith('us.mistral.') || lower.includes('mixtral') || lower.includes('mistral')) return 'mistral';
  if (lower.includes('deepseek')) return 'deepseek';
  if (lower.includes('claude') || lower.includes('haiku') || lower.includes('sonnet') || lower.includes('opus') || lower.includes('fable') || lower.startsWith('us.anthropic.') || lower.startsWith('anthropic.')) return 'anthropic';
  if (lower.includes('glm') || lower.includes('zhipu')) return 'zhipu';
  if (lower.includes('kimi') || lower.includes('moonshot')) return 'moonshot';
  if (lower.includes('modal')) return 'modal';
  if (lower.includes('gemini') || lower.includes('google')) return 'google';
  if (lower.startsWith('gpt-') || lower.startsWith('o1') || lower.startsWith('o3') || lower.startsWith('o4') || lower.includes('openai')) return 'openai';
  return 'openai';
}

/**
 * =========================================================================================
 * DESIGN SPECIFICATION: FUTURE CAPABILITY-TYPE MODEL SCORING ARCHITECTURE
 * Status: PROPOSED / DEFERRED (Sparse Independent Benchmark Coverage)
 * =========================================================================================
 * 
 * 1. OVERVIEW & CAPABILITY AXES:
 * Future routing engine iterations will evaluate models along dedicated capability axes:
 * - Agentic Tool-Use (Tool execution accuracy, multi-step agent trajectory completion)
 * - Deep Reasoning (Complex mathematics, multi-file architectural synthesis, formal logic)
 * - Long-Context Retrieval (Large 100k+ token context window comprehension & needle retrieval)
 * 
 * 2. PROPOSED SCHEMA EXTENSION (for public.model_benchmark_scores):
 * - capability_type TEXT ('coding', 'reasoning', 'agentic_tool_use', 'long_context')
 * - elo_pool_id TEXT NULL (e.g., 'AA-Briefcase', 'GDPval-AA-v2')
 * - context_length_tok INTEGER NULL (e.g., 128000, 200000, 1000000)
 * 
 * 3. STRICT ELO-POOL-ISOLATION RULE:
 * Model benchmark scores originating from different Elo pools (e.g., AA-Briefcase vs GDPval-AA v2)
 * MUST NEVER be compared or ranked against one another, even if both report numerical Elo scores.
 * The scoring engine must enforce exact matching on (capability_type, elo_pool_id) before applying quality floors.
 * 
 * 4. RATIONALE FOR DEFERRED ACTIVATION:
 * Independent-source benchmark coverage across active 2026 models is currently too sparse:
 * - Only two directly comparable model pairs exist for agentic tool-use, and they belong to non-comparable Elo pools.
 * - Only one current model has a verified long-context score.
 * - Zero models currently possess a deep-reasoning score from an allowed independent source.
 * Attempting capability-type ranking today would force invalid cross-pool comparisons or default to 100% static tiering.
 * Activation is intentionally deferred until independent evaluator coverage expands.
 * =========================================================================================
 */

/**
 * Benchmark-Aware Routing Engine:
 * Matches incoming task category against independently verified benchmark scores.
 * Considers real prompt-cache state, exact reasoning effort tiers, quality floor, and schema compatibility.
 */
export async function getBenchmarkAwareSuggestedModel({
  category = 'general',
  actualModel,
  configuredProviders,
  minQualityFloor = 40.0,
  complexityScore = 2,
  compatibilityMode = 'openai-compatible',
  hasReasoningIntent = false,
  reasoningEffort = null,
  inputTokens = 1000,
  outputTokens = 500,
  cacheReadTokens = 0,
  timestamp = Date.now()
}) {
  // Gate 3: If complexity score is high (4 or 5), do NOT route to cheap model
  if (typeof complexityScore === 'number' && complexityScore >= 4) {
    return { model: null, reasonCode: 'high_complexity_score', candidatePool: [], computedNetSavings: 0 };
  }

  // Gate 4: Provider configuration check
  if (!actualModel || !configuredProviders || configuredProviders.size === 0) {
    return { model: null, reasonCode: 'no_configured_providers', candidatePool: [], computedNetSavings: 0 };
  }

  const codingCategories = new Set(['debugging', 'database', 'api', 'frontend-ui']);
  let targetBenchmarkType = 'GPQA';
  if (codingCategories.has(category)) {
    targetBenchmarkType = 'SWE-bench Pro';
  } else if (category === 'general') {
    targetBenchmarkType = 'MMLU';
  } else {
    targetBenchmarkType = 'GPQA';
  }

  let allBenchmarkScores = getBenchmarkScoresCached();

  if (!allBenchmarkScores) {
    try {
      const res = await query(
        `SELECT model, task_category, benchmark_type, benchmark_score, benchmark_source, benchmark_source_url, reasoning_effort
         FROM public.model_benchmark_scores`
      );
      allBenchmarkScores = res.rows || [];
      setBenchmarkScoresCached(allBenchmarkScores);
    } catch (err) {
      console.error('[Model Routing Benchmark] DB fetch failed, falling back to static tier lookup:', err.message);
      allBenchmarkScores = [];
    }
  }

  const categoryScores = (allBenchmarkScores || []).filter(s =>
    s.task_category === category && s.benchmark_type === targetBenchmarkType
  );

  if (categoryScores.length === 0) {
    const staticModel = getSuggestedModel(complexityScore, actualModel, configuredProviders, compatibilityMode, hasReasoningIntent);
    if (staticModel && staticModel !== actualModel) {
      const savings = calculateSavings(actualModel, staticModel, inputTokens, outputTokens, cacheReadTokens);
      return {
        model: staticModel,
        isFallback: true,
        reasonCode: 'routed_successfully',
        candidatePool: [staticModel],
        computedNetSavings: savings.savingsUsd,
        savingsPct: savings.savingsPct,
        savingsUsd: savings.savingsUsd
      };
    }
    return { model: null, reasonCode: 'no_eligible_candidate_models', candidatePool: [], computedNetSavings: 0 };
  }

  const actualRates = getModelRates(actualModel, undefined, timestamp);
  const uncachedInput = Math.max(0, inputTokens - cacheReadTokens);
  const actualCost = (uncachedInput * actualRates.inputRate) +
    (cacheReadTokens * actualRates.cacheReadRate) +
    (outputTokens * actualRates.outputRate);

  // Group category scores by distinct model
  const scoresByModel = new Map();
  for (const s of categoryScores) {
    if (!scoresByModel.has(s.model)) {
      scoresByModel.set(s.model, []);
    }
    scoresByModel.get(s.model).push(s);
  }

  const candidatePool = Array.from(scoresByModel.keys()).filter(m => m !== actualModel);
  const eligibleCandidates = [];
  let providerPassedCount = 0;
  let failedSavingsCount = 0;
  let failedFloorCount = 0;
  let maxNegativeSavings = 0;
  let lowestFailedScore = null;

  // APPROXIMATION — not from official provider docs. When a client requests reasoning
  // without specifying an explicit effort tier, default to 'medium'. Different providers
  // default differently in production (e.g. Anthropic Opus 5 defaults to high, Gemini 3.x
  // defaults to high, OpenAI GPT-5.6 defaults to medium).
  const targetEffortTier = (reasoningEffort && typeof reasoningEffort === 'string')
    ? reasoningEffort.toLowerCase()
    : (hasReasoningIntent ? 'medium' : 'none');

  for (const [modelName, modelScores] of scoresByModel.entries()) {
    if (modelName === actualModel) continue;

    const provider = getProviderForModel(modelName);

    // Rule A: Must clear provider availability filter
    if (!configuredProviders.has(provider)) continue;

    // Rule A2: Must match schema shape compatibility mode for endpoint
    if (!isModelShapeCompatible(modelName, compatibilityMode)) continue;

    // Rule A3: If incoming request requires reasoning capability, candidate MUST support reasoning
    if (hasReasoningIntent && !modelSupportsReasoning(modelName)) continue;

    // Effort-tier matching with fallback to untiered baseline ('none' or null)
    let matchedRow = modelScores.find(s => s.reasoning_effort === targetEffortTier);

    if (!matchedRow) {
      // Fallback: Model has no score row for requested effort tier -> fall back to untiered baseline
      matchedRow = modelScores.find(s => s.reasoning_effort === 'none' || !s.reasoning_effort);
      if (matchedRow) {
        console.log(`[Model Routing Benchmark Effort Fallback] Model '${modelName}' in category '${category}' has no benchmark score for effort tier '${targetEffortTier}'. Falling back to untiered baseline score (${matchedRow.benchmark_score}%).`);
      } else {
        // Fallback to first available row if no 'none' row exists
        matchedRow = modelScores[0];
        console.log(`[Model Routing Benchmark Effort Fallback] Model '${modelName}' in category '${category}' has no benchmark score for effort tier '${targetEffortTier}'. Falling back to score (${matchedRow.benchmark_score}%).`);
      }
    }

    if (!matchedRow) continue;

    // Calculate candidate cost with forced cold cache on model switch (all input tokens billed at full cold rate)
    const candidateRates = getModelRates(modelName, provider, timestamp);
    const candidateCost = (inputTokens * candidateRates.inputRate) + (outputTokens * candidateRates.outputRate);

    // Gate 6: Must offer real net cost savings vs. requested model after accounting for prompt cache invalidation
    if (actualCost > 0 && candidateCost >= actualCost) {
      failedSavingsCount++;
      const netSavings = actualCost - candidateCost;
      if (netSavings < maxNegativeSavings) maxNegativeSavings = netSavings;
      continue;
    }

    providerPassedCount++;

    // Gate 7: Must clear category benchmark quality floor
    const scoreVal = parseFloat(matchedRow.benchmark_score);
    if (scoreVal < minQualityFloor) {
      failedFloorCount++;
      lowestFailedScore = scoreVal;
      continue;
    }

    const savingsUsd = actualCost > 0 ? actualCost - candidateCost : 0;
    const savingsPct = actualCost > 0 ? ((savingsUsd / actualCost) * 100) : 0;

    eligibleCandidates.push({
      model: modelName,
      provider,
      benchmarkScore: scoreVal,
      benchmarkType: matchedRow.benchmark_type,
      reasoningEffort: matchedRow.reasoning_effort,
      savingsPct: Number(savingsPct.toFixed(2)),
      savingsUsd: Number(savingsUsd.toFixed(6)),
      candidateCost
    });
  }

  if (eligibleCandidates.length === 0) {
    if (providerPassedCount > 0 && failedFloorCount > 0) {
      return { model: null, reasonCode: 'failed_quality_floor', candidatePool, computedNetSavings: lowestFailedScore };
    }
    if (failedSavingsCount > 0) {
      return { model: null, reasonCode: 'net_savings_negative_or_zero', candidatePool, computedNetSavings: maxNegativeSavings };
    }

    const staticModel = getSuggestedModel(complexityScore, actualModel, configuredProviders, compatibilityMode, hasReasoningIntent);
    if (staticModel && staticModel !== actualModel) {
      const savings = calculateSavings(actualModel, staticModel, inputTokens, outputTokens, cacheReadTokens);
      return {
        model: staticModel,
        isFallback: true,
        reasonCode: 'routed_successfully',
        candidatePool: candidatePool.length > 0 ? candidatePool : [staticModel],
        computedNetSavings: savings.savingsUsd,
        savingsPct: savings.savingsPct,
        savingsUsd: savings.savingsUsd
      };
    }
    return { model: null, reasonCode: 'no_eligible_candidate_models', candidatePool, computedNetSavings: 0 };
  }

  // Rule D: Rank eligible candidates clearing the benchmark floor by highest quality first, with dollar savings as tiebreaker
  eligibleCandidates.sort((a, b) => b.benchmarkScore - a.benchmarkScore || b.savingsUsd - a.savingsUsd);
  const selected = eligibleCandidates[0];
  return {
    ...selected,
    reasonCode: 'routed_successfully',
    candidatePool,
    computedNetSavings: selected.savingsUsd
  };
}

/**
 * Main evaluation entry point called before forwarding proxy requests.
 * Inspects model_routing_preferences, runs complexity & benchmark-aware scoring, and returns routing decision.
 */
export async function resolveModelRouting({
  orgId,
  developerKeyId,
  promptText,
  actualModel,
  options = {},
  compatibilityMode = 'openai-compatible'
}) {
  try {
    const activeMode = options.compatibilityMode || compatibilityMode || 'openai-compatible';

    // Gate 1: Session lookup timeout / error check
    if (options.sessionUsage && (options.sessionUsage.status === 'TIMEOUT' || options.sessionUsage.status === 'ERROR')) {
      console.log('[Model Routing Observability]', JSON.stringify({
        reason_code: 'session_lookup_timeout',
        category: null,
        candidate_pool: [],
        computed_net_savings: 0,
        actual_model: actualModel,
        target_model: actualModel,
        org_id: orgId,
        developer_key_id: developerKeyId
      }));
      return {
        shouldRoute: false,
        originalModel: actualModel,
        targetModel: actualModel,
        complexityScore: null,
        category: null,
        method: 'timeout-fallback-passthrough',
        reasonCode: 'session_lookup_timeout'
      };
    }

    // Gate 2: Routing preferences toggle check (with Org Fallback)
    const prefsRes = await query(
      `SELECT developer_key_id, enabled, shadow_enabled 
       FROM public.model_routing_preferences 
       WHERE org_id = $1 AND (developer_key_id = $2 OR developer_key_id IS NULL)
       ORDER BY developer_key_id NULLS LAST`,
      [orgId, developerKeyId]
    );

    let isEnabled = false;
    let isShadowEnabled = false;

    if (prefsRes.rows.length > 0) {
      const activePref = prefsRes.rows[0];
      isEnabled = Boolean(activePref.enabled);
      isShadowEnabled = Boolean(activePref.shadow_enabled);
    }

    if (!isEnabled && !isShadowEnabled) {
      console.log('[Model Routing Observability]', JSON.stringify({
        reason_code: 'routing_disabled_by_preference',
        category: null,
        candidate_pool: [],
        computed_net_savings: 0,
        actual_model: actualModel,
        target_model: actualModel,
        org_id: orgId,
        developer_key_id: developerKeyId
      }));
      return {
        shouldRoute: false,
        originalModel: actualModel,
        targetModel: actualModel,
        complexityScore: null,
        category: null,
        method: 'disabled',
        reasonCode: 'routing_disabled_by_preference'
      };
    }

    // Extract canonical reasoning object (preserves effort tier, budgetTokens, and intent)
    const canonicalReasoning = options.reqBody ? extractCanonicalReasoning(options.reqBody) : null;
    const hasReasoningIntent = options.hasReasoningIntent !== undefined
      ? Boolean(options.hasReasoningIntent)
      : Boolean(canonicalReasoning);
    const reasoningEffort = options.reasoningEffort || canonicalReasoning?.effort || null;

    // Shared routing timeout budget (max 250ms total across pipeline)
    const routingDeadline = options.routingDeadline || (Date.now() + 250);
    const classifierTimeoutMs = Math.max(20, routingDeadline - Date.now());

    // 1. Run complexity classifier (skip LLM judge in shadow mode for 0ms zero-network guarantee)
    const complexityRes = await classifyComplexity(promptText, {
      ...options,
      skipLlm: isShadowEnabled && !isEnabled ? true : options.skipLlm,
      timeoutMs: classifierTimeoutMs
    });

    // 2. Fetch active providers for org
    const configuredProviders = await getAvailableProvidersForOrg(orgId);

    // Resolve real token counts from prior turn's session usage state
    const inputTokens = options.sessionUsage?.lastInputTokens || 1000;
    const outputTokens = options.sessionUsage?.lastOutputTokens || 500;
    const cacheReadTokens = options.sessionUsage?.lastCacheReadTokens || 0;
    const requestTimestamp = options.timestamp || Date.now();

    // 3. Resolve benchmark-aware cheaper model target with real cache-aware gating and effort-tier awareness
    const benchmarkTarget = await getBenchmarkAwareSuggestedModel({
      category: complexityRes.category,
      actualModel,
      configuredProviders,
      minQualityFloor: options.minQualityFloor || 40.0,
      complexityScore: complexityRes.complexityScore,
      compatibilityMode: activeMode,
      hasReasoningIntent,
      reasoningEffort,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      timestamp: requestTimestamp
    });

    let targetModel = benchmarkTarget ? benchmarkTarget.model : null;
    let isBenchmarkRouted = Boolean(benchmarkTarget && !benchmarkTarget.isFallbackToStaticTier);
    let benchmarkScore = benchmarkTarget ? benchmarkTarget.benchmarkScore : null;
    let benchmarkType = benchmarkTarget ? benchmarkTarget.benchmarkType : null;
    let reasonCode = benchmarkTarget ? benchmarkTarget.reasonCode : 'suggested_same_as_actual';

    if (targetModel && targetModel === actualModel) {
      reasonCode = 'suggested_same_as_actual';
    }

    // Shadow Mode Branch: Routing is OFF for live traffic, but shadow_enabled = true
    if (!isEnabled && isShadowEnabled) {
      console.log('[Model Routing Shadow Observability]', JSON.stringify({
        reason_code: reasonCode,
        category: complexityRes.category,
        candidate_pool: benchmarkTarget?.candidatePool || [],
        computed_net_savings: benchmarkTarget?.computedNetSavings || 0,
        actual_model: actualModel,
        shadow_target_model: targetModel || actualModel,
        complexity_score: complexityRes.complexityScore,
        org_id: orgId,
        developer_key_id: developerKeyId,
        classification_method: 'heuristic_only',
        is_cache_aware: true
      }));

      return {
        shouldRoute: false, // NEVER MUTATE LIVE TARGET IN SHADOW MODE!
        isShadowMode: true,
        originalModel: actualModel,
        targetModel: actualModel,
        shadowTargetModel: targetModel || actualModel,
        complexityScore: complexityRes.complexityScore,
        category: complexityRes.category,
        method: 'shadow-mode-simulated',
        reasonCode,
        candidatePool: benchmarkTarget?.candidatePool || [],
        savingsPct: benchmarkTarget ? benchmarkTarget.savingsPct : 0,
        savingsUsd: benchmarkTarget ? benchmarkTarget.savingsUsd : 0
      };
    }

    console.log('[Model Routing Observability]', JSON.stringify({
      reason_code: reasonCode,
      category: complexityRes.category,
      candidate_pool: benchmarkTarget?.candidatePool || [],
      computed_net_savings: benchmarkTarget?.computedNetSavings || 0,
      actual_model: actualModel,
      target_model: targetModel || actualModel,
      complexity_score: complexityRes.complexityScore,
      org_id: orgId,
      developer_key_id: developerKeyId
    }));

    if (targetModel && targetModel !== actualModel) {
      return {
        shouldRoute: true,
        originalModel: actualModel,
        targetModel,
        complexityScore: complexityRes.complexityScore,
        category: complexityRes.category,
        method: isBenchmarkRouted ? `benchmark-aware-${benchmarkType}` : complexityRes.method,
        benchmarkScore,
        benchmarkType,
        savingsPct: benchmarkTarget ? benchmarkTarget.savingsPct : 0,
        savingsUsd: benchmarkTarget ? benchmarkTarget.savingsUsd : 0,
        reasonCode: 'routed_successfully',
        candidatePool: benchmarkTarget?.candidatePool || []
      };
    }

    return {
      shouldRoute: false,
      originalModel: actualModel,
      targetModel: actualModel,
      complexityScore: complexityRes.complexityScore,
      category: complexityRes.category,
      method: complexityRes.method,
      reasonCode,
      candidatePool: benchmarkTarget?.candidatePool || []
    };
  } catch (err) {
    console.error('[Model Routing] Pre-forward resolution error (falling back to passthrough):', err.message);
    console.log('[Model Routing Observability]', JSON.stringify({
      reason_code: 'routing_exception_error',
      category: null,
      candidate_pool: [],
      computed_net_savings: 0,
      actual_model: actualModel,
      target_model: actualModel,
      org_id: orgId,
      developer_key_id: developerKeyId,
      error: err.message
    }));
    return {
      shouldRoute: false,
      originalModel: actualModel,
      targetModel: actualModel,
      complexityScore: null,
      category: null,
      method: 'error-fallback',
      reasonCode: 'routing_exception_error'
    };
  }
}

/**
 * Asynchronous out-of-band logging for routing decisions and routing miss tracking.
 */
export async function logRoutingDecisionAsync({
  orgId,
  developerKeyId,
  sessionId,
  category,
  originalModel,
  finalModel,
  wasAutoRouted,
  complexityScore = 1,
  inputTokens = 1000,
  outputTokens = 500,
  routingMiss = false,
  escalatedToOriginal = false,
  missReason = null,
  wastedCheapCostUsd = 0.0,
  wastedCheapTokens = 0,
  reasonCode = 'routed_successfully'
}) {
  try {
    const { savingsPct, savingsUsd } = calculateSavings(originalModel, finalModel, inputTokens, outputTokens);

    await query(
      `INSERT INTO public.routing_suggestions_log (
        org_id, developer_key_id, session_id, category, actual_model, suggested_model,
        estimated_savings_pct, estimated_savings_usd, user_accepted, complexity_score,
        original_model, final_model, was_auto_routed, routing_miss, escalated_to_original,
        miss_reason, wasted_cheap_cost_usd, wasted_cheap_tokens
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
      [
        orgId,
        developerKeyId,
        sessionId,
        category || 'general',
        originalModel,
        finalModel,
        savingsPct,
        savingsUsd,
        wasAutoRouted,
        complexityScore,
        originalModel,
        finalModel,
        wasAutoRouted,
        routingMiss,
        escalatedToOriginal,
        missReason || reasonCode,
        wastedCheapCostUsd,
        wastedCheapTokens
      ]
    );
  } catch (err) {
    console.error('[Model Routing] Out-of-band decision logging ERROR:', err);
  }
}

/**
 * Asynchronous out-of-band logging for Shadow Routing mode decisions.
 * Computes exact estimated savings from actual response token counts using consolidated pricing service,
 * and inserts row into public.shadow_routing_log with full auditability fields.
 */
export async function logShadowRoutingAsync({
  orgId,
  developerKeyId,
  sessionId,
  promptLogId = null,
  reasonCode,
  actualModel,
  shadowTargetModel,
  inputTokens = 0,
  outputTokens = 0,
  cacheReadTokens = 0,
  requestTimestamp = Date.now()
}) {
  try {
    const { savingsUsd } = calculateSavings(
      actualModel,
      shadowTargetModel || actualModel,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      0,
      requestTimestamp
    );

    await query(
      `INSERT INTO public.shadow_routing_log (
        org_id, developer_key_id, session_id, prompt_log_id, reason_code,
        actual_model, shadow_target_model, input_tokens, output_tokens,
        cache_read_tokens, is_cache_aware, classification_method, estimated_savings_usd, timestamp
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())`,
      [
        orgId,
        developerKeyId,
        sessionId || null,
        promptLogId || null,
        reasonCode || 'suggested_same_as_actual',
        actualModel,
        shadowTargetModel || null,
        Number(inputTokens || 0),
        Number(outputTokens || 0),
        Number(cacheReadTokens || 0),
        true,
        'heuristic_only',
        savingsUsd || 0.0
      ]
    );
  } catch (err) {
    console.error('[Shadow Routing Log DB Error]', err.message, {
      orgId,
      developerKeyId,
      sessionId,
      reasonCode
    });
  }
}
