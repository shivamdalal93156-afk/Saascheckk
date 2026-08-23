import { query } from '../config/db.js';
import { classifyTaskCategory } from './taskClassifier.js';
import { extractUserQueryText } from './exactCacheService.js';

// Default Portkey-compatible semantic cache token ceiling
export const DEFAULT_MAX_CACHE_TOKENS = 8000;

// In-memory cache for workspace eligibility checks (1-minute TTL to reduce DB queries)
const WORKSPACE_ELIGIBILITY_CACHE = new Map();
const WORKSPACE_CACHE_TTL_MS = 60 * 1000;

/**
 * Estimates token count for a request payload (1 token ~= 4 chars).
 * 
 * @param {Object} requestBody
 * @returns {number} estimatedTokens
 */
export function estimatePayloadTokens(requestBody) {
  if (!requestBody || typeof requestBody !== 'object') return 0;

  let totalChars = 0;
  if (Array.isArray(requestBody.messages)) {
    for (const msg of requestBody.messages) {
      if (!msg) continue;
      if (typeof msg.content === 'string') {
        totalChars += msg.content.length;
      } else if (Array.isArray(msg.content)) {
        totalChars += JSON.stringify(msg.content).length;
      }
    }
  }

  if (typeof requestBody.system === 'string') {
    totalChars += requestBody.system.length;
  } else if (Array.isArray(requestBody.system)) {
    totalChars += JSON.stringify(requestBody.system).length;
  }

  if (typeof requestBody.prompt === 'string') {
    totalChars += requestBody.prompt.length;
  }

  return Math.max(1, Math.ceil(totalChars / 4));
}

/**
 * Queries workspace cache eligibility from database (or in-memory TTL cache).
 * 
 * @param {string} workspaceId
 * @returns {Promise<boolean>} isEligible
 */
export async function getWorkspaceCacheEligible(workspaceId) {
  if (!workspaceId) return false;

  const now = Date.now();
  const cached = WORKSPACE_ELIGIBILITY_CACHE.get(workspaceId);
  if (cached && (now - cached.timestamp) < WORKSPACE_CACHE_TTL_MS) {
    return cached.eligible;
  }

  try {
    const res = await query(
      `SELECT cache_eligible FROM public.organizations WHERE id = $1 LIMIT 1`,
      [workspaceId]
    );

    const eligible = Boolean(res.rows[0]?.cache_eligible);
    WORKSPACE_ELIGIBILITY_CACHE.set(workspaceId, { eligible, timestamp: now });
    return eligible;
  } catch (err) {
    console.warn(`[Cache Eligibility DB Fail-Open] ${err.message}`);
    return false;
  }
}

/**
 * Detects if a request payload enables extended reasoning / thinking mode across any provider:
 * - Gemini: generationConfig.thinkingConfig, thinkingConfig, thinking_config, thinking_budget
 * - Anthropic: thinking { type: 'enabled' | 'autodetect', budget_tokens: N }
 * - OpenAI / DeepSeek: reasoning_effort ('low', 'medium', 'high'), reasoning { budgetTokens: N }
 * 
 * Excluded due to unreplayable cryptographic signatures and non-deterministic thoughtsTokenCount.
 * 
 * @param {Object} requestBody
 * @returns {boolean} hasReasoning
 */
export function hasReasoningOrThinkingEnabled(requestBody) {
  if (!requestBody || typeof requestBody !== 'object') return false;

  const thinking = requestBody.thinking;
  if (thinking) {
    if (thinking === true) return true;
    if (typeof thinking === 'object') {
      const type = (thinking.type || '').toLowerCase();
      if (type === 'enabled' || type === 'autodetect' || type === 'adaptive') return true;
      if (Number(thinking.budget_tokens || thinking.thinking_budget || 0) > 0) return true;
    }
  }

  const geminiThinking = requestBody.generationConfig?.thinkingConfig ||
                         requestBody.thinkingConfig ||
                         requestBody.thinking_config;

  if (geminiThinking && typeof geminiThinking === 'object') {
    const budget = Number(
      geminiThinking.thinkingBudget !== undefined
        ? geminiThinking.thinkingBudget
        : geminiThinking.thinking_budget
    );
    if (budget !== 0) return true;
  }

  if (Number(requestBody.thinking_budget || requestBody.thinkingBudget || 0) > 0) {
    return true;
  }

  const reasoningEffort = requestBody.reasoning_effort || requestBody.reasoningEffort;
  if (reasoningEffort && reasoningEffort !== 'none' && reasoningEffort !== 'off') {
    return true;
  }

  const reasoning = requestBody.reasoning;
  if (reasoning && typeof reasoning === 'object') {
    if (Number(reasoning.budgetTokens || reasoning.budget_tokens || 0) > 0) return true;
    if (reasoning.effort && reasoning.effort !== 'none' && reasoning.effort !== 'off') return true;
  }

  return false;
}

/**
 * Evaluates whether a request context is eligible for response caching.
 * Checked Exclusion Rules (all must pass):
 * 1. Workspace Opt-In: workspaces.cache_eligible === true in DB.
 * 2. Category Exclusion: classifyTaskCategory(promptText) === 'general' (coding/debugging/database/api/ui excluded).
 * 3. Message Count Exclusion: messages.length <= 4.
 * 4. Token Count Ceiling: total estimated tokens <= maxTokenCeiling (default 8000).
 * 5. Tool Definitions Exclusion: no tools/tool_choice/functions/function_call in requestBody.
 * 6. Tool Result Roles Exclusion: no 'tool'/'function'/'tool_result' roles or tool_use/tool_call blocks.
 * 7. Extended Reasoning / Thinking Mode Exclusion: no thinking/thinkingConfig/reasoning_effort parameters.
 * 
 * @param {Object} requestContext { workspaceId, requestBody, maxTokenCeiling, cacheEligibleOverride }
 * @returns {Promise<{ eligible: boolean, reason: string, category: string, tokenCount: number }>}
 */
export async function isCacheEligible(requestContext = {}) {
  const {
    workspaceId = null,
    requestBody = null,
    maxTokenCeiling = DEFAULT_MAX_CACHE_TOKENS,
    cacheEligibleOverride = null
  } = requestContext;

  if (!requestBody || typeof requestBody !== 'object') {
    return {
      eligible: false,
      reason: 'Invalid or missing request body',
      category: 'unknown',
      tokenCount: 0
    };
  }

  // 1. EXTENDED REASONING / THINKING MODE EXCLUSION RULE
  if (hasReasoningOrThinkingEnabled(requestBody)) {
    return {
      eligible: false,
      reason: 'Request enables extended reasoning/thinking mode (thinkingConfig/thinking/reasoning_effort present)',
      category: 'unknown',
      tokenCount: 0
    };
  }

  // 1. WORKSPACE OPT-IN / VALIDATION GATED RULE
  let isWorkspaceEligible = false;
  if (typeof cacheEligibleOverride === 'boolean') {
    isWorkspaceEligible = cacheEligibleOverride;
  } else if (workspaceId) {
    isWorkspaceEligible = await getWorkspaceCacheEligible(workspaceId);
  }

  if (!isWorkspaceEligible) {
    return {
      eligible: false,
      reason: 'Workspace is not opted into or validated for response caching (workspaces.cache_eligible = false)',
      category: 'unknown',
      tokenCount: 0
    };
  }

  // 2. TOOL DEFINITIONS EXCLUSION RULE
  const hasTools = (Array.isArray(requestBody.tools) && requestBody.tools.length > 0) ||
                   Boolean(requestBody.tool_choice) ||
                   (Array.isArray(requestBody.functions) && requestBody.functions.length > 0) ||
                   Boolean(requestBody.function_call);

  if (hasTools) {
    return {
      eligible: false,
      reason: 'Request includes tool or function definitions (tools/tool_choice/functions/function_call present)',
      category: 'unknown',
      tokenCount: 0
    };
  }

  // 3. TOOL RESULT / FUNCTION MESSAGE ROLES EXCLUSION RULE
  const messages = Array.isArray(requestBody.messages) ? requestBody.messages : [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg || typeof msg !== 'object') continue;

    const role = (msg.role || '').toLowerCase();
    if (role === 'tool' || role === 'function' || role === 'tool_result') {
      return {
        eligible: false,
        reason: `Message at index ${i} uses excluded tool/function role '${msg.role}'`,
        category: 'unknown',
        tokenCount: 0
      };
    }

    if (msg.tool_call_id || msg.tool_calls || msg.function_call) {
      return {
        eligible: false,
        reason: `Message at index ${i} contains tool_calls or tool_call_id fields`,
        category: 'unknown',
        tokenCount: 0
      };
    }

    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (block && typeof block === 'object') {
          const type = (block.type || '').toLowerCase();
          if (type === 'tool_result' || type === 'tool_use' || type === 'function_call') {
            return {
              eligible: false,
              reason: `Message at index ${i} content contains block type '${block.type}'`,
              category: 'unknown',
              tokenCount: 0
            };
          }
        }
      }
    }
  }

  // 4. MESSAGE COUNT EXCLUSION RULE
  if (messages.length > 4) {
    return {
      eligible: false,
      reason: `Message count (${messages.length}) exceeds maximum cacheable threshold of 4 messages`,
      category: 'unknown',
      tokenCount: 0
    };
  }

  // 5. TASK CATEGORY EXCLUSION RULE (Using existing taskClassifier.js)
  const promptText = extractUserQueryText(requestBody);
  const category = classifyTaskCategory(promptText);

  if (category !== 'general') {
    return {
      eligible: false,
      reason: `Task category '${category}' is excluded from response caching (only 'general' tasks are eligible)`,
      category,
      tokenCount: 0
    };
  }

  // 6. TOTAL TOKEN COUNT CEILING RULE
  const estimatedTokens = estimatePayloadTokens(requestBody);
  if (estimatedTokens > maxTokenCeiling) {
    return {
      eligible: false,
      reason: `Request token count (${estimatedTokens}) exceeds semantic cache ceiling of ${maxTokenCeiling} tokens`,
      category,
      tokenCount: estimatedTokens
    };
  }

  // ALL GATES PASSED
  return {
    eligible: true,
    reason: 'Request passes all cache eligibility rules (general task, <=4 messages, <=8000 tokens, no tools, workspace opted in)',
    category,
    tokenCount: estimatedTokens
  };
}

/**
 * Scans upstream response text for personalization / PII signals before writing to cache.
 * Excludes responses containing user-specific data (emails, currency/bill amounts, account/order IDs, proper names, transactional dates).
 * 
 * @param {string} responseText Upstream response completion text
 * @returns {{ excluded: boolean, reason: string, detectedSignals: Array<string> }}
 */
export function shouldExcludeFromCacheDueToPersonalization(responseText) {
  if (!responseText || typeof responseText !== 'string' || responseText.trim() === '') {
    return { excluded: false, reason: 'Empty response text', detectedSignals: [] };
  }

  const detectedSignals = [];

  // Personalization Cue Words (English + Hinglish romanized possessive pronouns and personal cues)
  // English: your, you, my, user's, customer's, balance, billed to, etc.
  // Hinglish: aapka, aapki, aapke, apka, apki, apke, tera, teri, tere, tumhara, tumhari, tumhare, mera, meri, mere, khata, paisa, paise
  // Note: "humara"/"hamara" (our) represents platform/company info, NOT customer PII.
  const hasPersonalCue = /\b(?:your|you|you're|my|user's|customer's|account balance|invoice balance|current balance|total owed|amount due|billed to|charged to|shipped to|delivered to|billing address|shipping address|home address|device|login|location|spouse|husband|wife|daughter|son|child|kid|mother|father|parent|brother|sister|aapka|aapki|aapke|apka|apki|apke|tera|teri|tere|tumhara|tumhari|tumhare|mera|meri|mere|khata|paisa|paise)\b/i.test(responseText);

  // 1. Email Address Detection (Always PII)
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/i;
  const emailMatch = responseText.match(emailRegex);
  if (emailMatch) {
    detectedSignals.push(`Email address (${emailMatch[0]})`);
  }

  // 2. Dollar / Currency Amounts Detection (Only when co-occurring with personalization cue words)
  const currencyRegex = /\$ ?\d+(?:,\d{3})*(?:\.\d{2})?\b|\b\d+(?:\.\d{2})?\s*(?:USD|EUR|GBP|INR|CAD|AUD|rupees|rs)\b/i;
  const currencyMatch = responseText.match(currencyRegex);
  if (currencyMatch && hasPersonalCue) {
    detectedSignals.push(`Personalized currency amount (${currencyMatch[0]})`);
  }

  // 3. Structured Account / Order / Invoice / Phone Numbers
  const accountIdRegex = /\b(?:inv|invoice|ord|order|sub|subscription|ticket|ref|reference)[-:\s#]*(?:[A-Za-z0-9]*\d+[A-Za-z0-9]*|[A-Z]{2,}-\d+)\b/i;
  const phoneRegex = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b|\+\d{10,13}\b/;
  const standaloneAccountNumRegex = /\b\d{8,}\b/;

  const acctMatch = responseText.match(accountIdRegex);
  const phoneMatch = responseText.match(phoneRegex);
  const acctNumMatch = responseText.match(standaloneAccountNumRegex);

  if (acctMatch) {
    detectedSignals.push(`Account/Order/Invoice ID (${acctMatch[0]})`);
  } else if (phoneMatch && (hasPersonalCue || /\b(?:phone|call|mobile|number|contact)\b/i.test(responseText))) {
    detectedSignals.push(`Phone number (${phoneMatch[0]})`);
  } else if (acctNumMatch && hasPersonalCue) {
    detectedSignals.push(`Personalized account number (${acctNumMatch[0]})`);
  }

  // 4. Proper Names (Greetings or Non-Greeting Full Names with Personal Cues)
  const greetingNameRegex = /\b(?:hi|hello|dear|welcome|hey|namaste)\s+([A-Z][a-z]{2,})\b/i;
  const fullNameCueRegex = /\b(?:your|my|user|account|member|customer|profile|owner|belongs to)\s+(?:name\s+is\s+)?([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/;
  const namePossessiveRegex = /\b([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})'s\s+(?:account|subscription|profile|order|invoice|device|card|billing)\b/;

  const greetingMatch = responseText.match(greetingNameRegex);
  const fullNameCueMatch = responseText.match(fullNameCueRegex);
  const namePossessiveMatch = responseText.match(namePossessiveRegex);

  if (greetingMatch && !['there', 'everyone', 'all', 'team', 'user', 'ji'].includes(greetingMatch[1].toLowerCase())) {
    detectedSignals.push(`Personalized greeting name (${greetingMatch[0]})`);
  } else if (namePossessiveMatch) {
    detectedSignals.push(`Full name possessive (${namePossessiveMatch[0]})`);
  } else if (fullNameCueMatch) {
    detectedSignals.push(`Full name with account cue (${fullNameCueMatch[0]})`);
  }

  // 5. Specific Transactional Dates (Requires transactional verbs + personalization cue)
  const transactionalDateRegex = /(?:\b(?:due|billed|charged|paid|renews|expir(?:es|ing)|created|updated|scheduled|process(?:ed)?)\b.*?\b(?:\d{1,2}[\/\.-]\d{1,2}[\/\.-]\d{2,4}|\d{4}[\/\.-]\d{1,2}[\/\.-]\d{1,2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)\b|\b(?:\d{1,2}[\/\.-]\d{1,2}[\/\.-]\d{2,4}|\d{4}[\/\.-]\d{1,2}[\/\.-]\d{1,2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)\s+(?:ko|pe|par)?\s*(?:due|billed|charged|paid|renews|expir(?:es|ing)|created|updated|scheduled|process(?:ed)?)\b)/i;
  const transDateMatch = responseText.match(transactionalDateRegex);
  if (transDateMatch && hasPersonalCue) {
    detectedSignals.push(`Transactional date reference (${transDateMatch[0]})`);
  }

  // 6. Physical Street Addresses (Personal Shipping / Billing / Delivery Phrase)
  const personalAddressPhraseRegex = /\b(?:shipped to|delivered to|billing address|shipping address|home address|your address|aapka address|aapke address)\b/i;
  if (personalAddressPhraseRegex.test(responseText)) {
    const addressMatch = responseText.match(/\b(?:shipped to|delivered to|billing address|shipping address|home address|your address|aapka address|aapke address)\s+(?:is\s+)?([0-9A-Za-z\s.,-]+)/i);
    detectedSignals.push(`Personal shipping/billing address (${addressMatch ? addressMatch[0].slice(0, 40) : 'address phrase'})`);
  }

  // 7. Free-Text Personal Relationship References (English + Hinglish code-mixed)
  // e.g. "your daughter's account", "aapki beti ka account", "aapke spouse ka plan"
  const relationshipRegex = /\b(?:your|my|aapka|aapki|aapke|apka|apki|apke|tera|teri|tere|tumhara|tumhari|tumhare|mera|meri|mere|humara|hamara)\s+(?:husband|wife|spouse|daughter|son|child|kid|partner|mother|father|parent|brother|sister|family member|biwi|patni|pati|beta|bete|beti|bhai|behen|bhen|parivar|pariwar)(?:'s|\s+ka|\s+ki|\s+ke)?\s+(?:account|subscription|profile|plan|order|ticket|billing|khata)\b/i;
  const relationshipMatch = responseText.match(relationshipRegex);
  if (relationshipMatch) {
    detectedSignals.push(`Personal relationship reference (${relationshipMatch[0]})`);
  }

  // 8. Physical / Geographic Identifiers Tied to a Person
  const personalGeoRegex = /\b(?:your|last|aapka|aapke)\s+(?:device|login|session|activity|access|ip address)\s+(?:in|from|at|pe|par)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/i;
  const personalGeoMatch = responseText.match(personalGeoRegex);
  if (personalGeoMatch) {
    detectedSignals.push(`Personal geographic identifier (${personalGeoMatch[0]})`);
  }

  // 9. Payment Method Fragments (e.g. "ending in 4242", "last 4 digits 1092")
  const paymentFragmentRegex = /\b(?:ending in|terminating in|last \d digits(?: are| of)?|card \*|par charge)[\s#]*\d{4}\b/i;
  const paymentFragmentMatch = responseText.match(paymentFragmentRegex);
  if (paymentFragmentMatch) {
    detectedSignals.push(`Payment method fragment (${paymentFragmentMatch[0]})`);
  }

  if (detectedSignals.length > 0) {
    return {
      excluded: true,
      reason: `Response contains personalization/PII signals: ${detectedSignals.join(', ')}`,
      detectedSignals
    };
  }

  return { excluded: false, reason: 'No personalization signals detected', detectedSignals: [] };
}
