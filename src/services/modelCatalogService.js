import { query } from '../config/db.js';
import { decrypt } from '../config/encrypt.js';

let cachedCatalog = null;
let lastFetchTimestamp = 0;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours TTL

/**
 * Standard Bedrock Foundation Models fallback list when AWS creds are unconfigured or restricted.
 */
const DEFAULT_BEDROCK_MODELS = [
  { id: 'us.anthropic.claude-opus-5-20260723-v1:0', label: 'Claude Opus 5 (Bedrock Cross-Region)' },
  { id: 'anthropic.claude-opus-5-20260723-v1:0', label: 'Claude Opus 5 (Bedrock On-Demand)' },
  { id: 'us.anthropic.claude-opus-4-8-v1:0', label: 'Claude Opus 4.8 (Bedrock Cross-Region)' },
  { id: 'us.anthropic.claude-sonnet-4-5-v1:0', label: 'Claude 4.5 Sonnet (Bedrock Cross-Region)' },
  { id: 'us.anthropic.claude-3-5-sonnet-20241022-v2:0', label: 'Claude 3.5 Sonnet v2 (Bedrock Cross-Region)' },
  { id: 'anthropic.claude-3-5-sonnet-20241022-v2:0', label: 'Claude 3.5 Sonnet v2 (Bedrock On-Demand)' },
  { id: 'us.anthropic.claude-3-5-haiku-20241022-v1:0', label: 'Claude 3.5 Haiku (Bedrock Cross-Region)' },
  { id: 'us.amazon.nova-premier-v1:0', label: 'Amazon Nova Premier (Bedrock Cross-Region)' },
  { id: 'us.amazon.nova-pro-v1:0', label: 'Amazon Nova Pro (Bedrock Cross-Region)' },
  { id: 'us.amazon.nova-lite-v1:0', label: 'Amazon Nova Lite (Bedrock Cross-Region)' },
  { id: 'us.amazon.nova-micro-v1:0', label: 'Amazon Nova Micro (Bedrock Cross-Region)' },
  { id: 'meta.llama3-70b-instruct-v1:0', label: 'Meta Llama 3 70B Instruct (Bedrock)' },
  { id: 'mistral.mixtral-8x7b-instruct-v0:1', label: 'Mistral Mixtral 8x7B (Bedrock)' }
];

/**
 * Fetches live model lists directly from provider APIs.
 */
export async function fetchLiveModelCatalog() {
  console.log('[Model Catalog Service] Refreshing live model catalog from provider APIs...');

  const rawCatalog = {
    openai: [],
    anthropic: [],
    gemini: [],
    deepseek: [],
    moonshot: [],
    zhipu: [],
    bedrock: [],
    modal: [],
    openrouter: []
  };

  // 1. OpenRouter (Public endpoint, provides OpenRouter catalog + DeepSeek, Moonshot, Zhipu models)
  try {
    const res = await fetch('https://openrouter.ai/api/v1/models');
    if (res.ok) {
      const json = await res.json();
      const items = (json.data || []).map(m => ({
        ...m,
        id: m.id.replace(/^~/, '')
      }));
      rawCatalog.openrouter = items.map(m => ({
        id: m.id,
        label: `${m.name || m.id} ($${((m.pricing?.prompt || 0) * 1000000).toFixed(2)}/M in, $${((m.pricing?.completion || 0) * 1000000).toFixed(2)}/M out)`
      }));

      // Extract Moonshot (Kimi) models from OpenRouter
      const moonshotItems = items.filter(m => m.id.startsWith('moonshotai/') || m.id.includes('kimi'));
      rawCatalog.moonshot = moonshotItems.map(m => ({ id: m.id, label: m.name || m.id }));

      // Extract Zhipu (GLM) models from OpenRouter
      const zhipuItems = items.filter(m => m.id.startsWith('z-ai/') || m.id.includes('glm'));
      rawCatalog.zhipu = zhipuItems.map(m => ({ id: m.id, label: m.name || m.id }));

      // Extract DeepSeek models from OpenRouter
      const deepseekItems = items.filter(m => m.id.startsWith('deepseek/'));
      rawCatalog.deepseek = deepseekItems.map(m => ({ id: m.id, label: m.name || m.id }));
    }
  } catch (err) {
    console.warn('[Model Catalog] OpenRouter fetch failed:', err.message);
  }

  // 2. OpenAI Direct API (if key available)
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { 'Authorization': `Bearer ${openaiKey}` }
      });
      if (res.ok) {
        const json = await res.json();
        const chatModels = (json.data || []).filter(m => 
          m.id.startsWith('gpt-') || m.id.startsWith('o1') || m.id.startsWith('o3') || m.id.startsWith('o4')
        );
        rawCatalog.openai = chatModels.map(m => ({ id: m.id, label: m.id }));
      }
    } catch (err) {
      console.warn('[Model Catalog] OpenAI fetch failed:', err.message);
    }
  }

  // 3. Anthropic Direct API (if key available)
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (anthropicKey) {
    try {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: { 'x-api-key': anthropicKey, 'anthropic-version': '2023-06-01' }
      });
      if (res.ok) {
        const json = await res.json();
        rawCatalog.anthropic = (json.data || []).map(m => ({ id: m.id, label: m.display_name || m.id }));
      }
    } catch (err) {
      console.warn('[Model Catalog] Anthropic fetch failed:', err.message);
    }
  }

  // 4. Google Gemini API
  const geminiKey = (process.env.SAASCHECK_ANALYSIS_API_KEY_POOL || '').split(',')[0]?.trim() || process.env.SAASCHECK_ANALYSIS_API_KEY;
  if (geminiKey) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${geminiKey}`);
      if (res.ok) {
        const json = await res.json();
        const models = (json.models || []).filter(m => m.name && m.name.includes('gemini'));
        rawCatalog.gemini = models.map(m => {
          const cleanId = m.name.replace('models/', '');
          return { id: cleanId, label: `${m.displayName || cleanId} (${cleanId})` };
        });
      }
    } catch (err) {
      console.warn('[Model Catalog] Gemini fetch failed:', err.message);
    }
  }

  // 5. DeepSeek Direct API
  const deepseekKey = process.env.DEEPSEEK_API_KEY;
  if (deepseekKey) {
    try {
      const res = await fetch('https://api.deepseek.com/v1/models', {
        headers: { 'Authorization': `Bearer ${deepseekKey}` }
      });
      if (res.ok) {
        const json = await res.json();
        const directModels = (json.data || []).map(m => ({ id: m.id, label: m.id }));
        if (directModels.length > 0) {
          rawCatalog.deepseek = directModels;
        }
      }
    } catch (err) {
      console.warn('[Model Catalog] DeepSeek Direct fetch failed:', err.message);
    }
  }

  // 6. Moonshot (Kimi) Direct API
  const moonshotKey = process.env.MOONSHOT_API_KEY;
  if (moonshotKey) {
    try {
      const res = await fetch('https://api.moonshot.cn/v1/models', {
        headers: { 'Authorization': `Bearer ${moonshotKey}` }
      });
      if (res.ok) {
        const json = await res.json();
        const directModels = (json.data || []).map(m => ({ id: m.id, label: m.id }));
        if (directModels.length > 0) {
          rawCatalog.moonshot = directModels;
        }
      }
    } catch (err) {
      console.warn('[Model Catalog] Moonshot Direct fetch failed:', err.message);
    }
  }

  // 7. AWS Bedrock Foundation Models (queries DB credentials or REST endpoint)
  try {
    const dbRes = await query("SELECT encrypted_bearer_token, region FROM bedrock_credentials LIMIT 1");
    if (dbRes.rows.length > 0) {
      const { encrypted_bearer_token, region } = dbRes.rows[0];
      const token = decrypt(encrypted_bearer_token);
      const bedrockRegion = region || 'us-east-1';

      const bRes = await fetch(`https://bedrock.${bedrockRegion}.amazonaws.com/foundation-models`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (bRes.ok) {
        const bJson = await bRes.json();
        const summaries = bJson.modelSummaries || [];
        rawCatalog.bedrock = summaries.map(m => ({
          id: m.modelId,
          label: `${m.modelName || m.modelId} (${m.providerName || 'AWS Bedrock'})`
        }));
      }
    }
  } catch (err) {
    console.warn('[Model Catalog] AWS Bedrock fetch failed:', err.message);
  }

  if (!rawCatalog.bedrock || rawCatalog.bedrock.length === 0) {
    rawCatalog.bedrock = DEFAULT_BEDROCK_MODELS;
  }

  // Fallback defaults with confirmed active models and demoted legacy models
  if (rawCatalog.openai.length === 0) {
    rawCatalog.openai = [
      { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol (Flagship Reasoning & Coding)' },
      { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra (High-Throughput Reasoning)' },
      { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna (Lightweight Fast Tier)' },
      { id: 'gpt-4o', label: 'GPT-4o (Legacy Multimodal)' },
      { id: 'gpt-4o-mini', label: 'GPT-4o Mini (Legacy Cost-Efficient)' },
      { id: 'o3', label: 'o3 (Legacy Reasoning Benchmark)' }
    ];
  }
  if (rawCatalog.anthropic.length === 0) {
    rawCatalog.anthropic = [
      { id: 'claude-opus-5', label: 'Claude Opus 5 (Heavyweight Reasoning & Analysis)' },
      { id: 'claude-sonnet-5', label: 'Claude Sonnet 5 (Coding & Agentic Intelligence)' },
      { id: 'claude-3-5-sonnet', label: 'Claude 3.5 Sonnet (Legacy Coding)' },
      { id: 'claude-3-5-haiku', label: 'Claude 3.5 Haiku (Legacy Fast)' },
      { id: 'claude-3-opus', label: 'Claude 3 Opus (Legacy Analysis)' }
    ];
  }
  if (rawCatalog.gemini.length === 0) {
    rawCatalog.gemini = [
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview (Deep Reasoning)' },
      { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Fast Multimodal)' },
      { id: 'gemini-3.7-flash', label: 'Gemini 3.7 Flash (Low-Latency High-Efficiency)' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Legacy)' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Legacy)' }
    ];
  }
  if (rawCatalog.deepseek.length === 0) {
    rawCatalog.deepseek = [
      { id: 'deepseek-v4-pro', label: 'DeepSeek-V4 Pro (High-Tier Reasoning)' },
      { id: 'deepseek-v4-flash', label: 'DeepSeek-V4 Flash (Ultra-Fast MoE)' },
      { id: 'deepseek-chat', label: 'DeepSeek-Chat (General MoE)' },
      { id: 'deepseek-reasoner', label: 'DeepSeek-Reasoner (R1 Reasoning)' }
    ];
  }
  if (rawCatalog.zhipu.length === 0) {
    rawCatalog.zhipu = [
      { id: 'glm-5.2', label: 'GLM-5.2 (Flagship Bilingual & Coding)' },
      { id: 'glm-4.7-flash', label: 'GLM-4.7 Flash (Fast Bilingual)' }
    ];
  }
  if (rawCatalog.moonshot.length === 0) {
    rawCatalog.moonshot = [
      { id: 'kimi-k2.7-code', label: 'Kimi K2.7 Code (Coding Specialized)' },
      { id: 'kimi-k2.6', label: 'Kimi K2.6 (High-Context General)' },
      { id: 'moonshotai/Kimi-K3', label: 'Kimi K3 (Flagship Reasoning)' }
    ];
  }

  if (!rawCatalog.modal || rawCatalog.modal.length === 0) {
    // Modal hosts custom user-deployed and managed "Shared Endpoints". Only active deployed endpoint is listed.
    rawCatalog.modal = [
      { id: 'moonshotai/Kimi-K3', label: 'Kimi K3 (Modal Shared Endpoint)' }
    ];
  }

  // Assemble into normalized provider groups
  const groupedCatalog = [
    { provider: 'OpenAI', models: rawCatalog.openai },
    { provider: 'Anthropic', models: rawCatalog.anthropic },
    { provider: 'Google Gemini', models: rawCatalog.gemini },
    { provider: 'DeepSeek', models: rawCatalog.deepseek },
    { provider: 'Kimi (Moonshot)', models: rawCatalog.moonshot },
    { provider: 'GLM (Zhipu)', models: rawCatalog.zhipu },
    { provider: 'Amazon Bedrock', models: rawCatalog.bedrock },
    { provider: 'Modal.com', models: rawCatalog.modal },
    { provider: 'OpenRouter', models: rawCatalog.openrouter }
  ];

  cachedCatalog = groupedCatalog;
  lastFetchTimestamp = Date.now();
  return cachedCatalog;
}

/**
 * Returns cached model catalog with 12-hour TTL refresh.
 */
export async function getCachedModelCatalog() {
  if (cachedCatalog && (Date.now() - lastFetchTimestamp < CACHE_TTL_MS)) {
    return cachedCatalog;
  }
  return await fetchLiveModelCatalog();
}
