import crypto from 'crypto';
import { extractCanonicalReasoning } from './schemaTranslationService.js';
import { detectThinkingModeOverhead } from '../routes/proxy.js';

/**
 * Fast-tier / subagent / background model pattern matcher.
 * Detects if the client explicitly requested a lightweight/subagent model
 * (e.g. claude-3-5-haiku, gemini-2.5-flash, gpt-4o-mini, deepseek-v4-flash).
 */
export function isSubagentOrFastTierModel(clientTierHint) {
  if (!clientTierHint || typeof clientTierHint !== 'string') return false;
  const lower = clientTierHint.trim().toLowerCase();

  return /\b(haiku|flash|mini|lite|micro|nano|small|subagent)\b/i.test(lower) ||
         lower.includes('claude-3-haiku') ||
         lower.includes('claude-3-5-haiku') ||
         lower.includes('claude-haiku-4.5') ||
         lower.includes('gpt-4o-mini') ||
         lower.includes('gemini-2.0-flash') ||
         lower.includes('gemini-2.5-flash') ||
         lower.includes('deepseek-v4-flash');
}

/**
 * Reasoning-Effort Optimizer Service
 * 
 * Safely downgrades unneeded reasoning/thinking effort on low-complexity or subagent requests.
 * 
 * HARD RULES:
 * 1. ONLY reduces reasoning effort/budget from what was requested. NEVER increases effort.
 * 2. NEVER touches requests where client set no reasoning at all (returns unchanged).
 * 3. NEVER downgrades high-complexity requests (complexityScore >= 4 is safety floor).
 * 
 * @param {Object} params
 * @param {number} params.complexityScore Task complexity score (1 to 5)
 * @param {Object} [params.canonicalReasoning] Canonical reasoning config from extractCanonicalReasoning
 * @param {Object} [params.reqBody] Raw HTTP request body (for fallback parsing and thinking overhead check)
 * @param {string} [params.promptText] User prompt text
 * @param {string} [params.clientTierHint] Incoming model string (e.g., 'claude-3-5-haiku-20241022')
 * @returns {Object} Optimization decision { isOptimized, originalReasoning, optimizedReasoning, reasonCode, estimatedTokenSavings }
 */
export function getOptimizedReasoningEffort({
  complexityScore = 3,
  canonicalReasoning = null,
  reqBody = null,
  promptText = '',
  clientTierHint = null
}) {
  const score = typeof complexityScore === 'object' ? (complexityScore?.complexityScore || 3) : Number(complexityScore ?? 3);

  // 1. HARD RULE: Extract canonical reasoning. If client requested NO reasoning, PASS THROUGH UNTOUCHED.
  const reasoning = canonicalReasoning || (reqBody ? extractCanonicalReasoning(reqBody) : null);
  if (!reasoning) {
    return {
      isOptimized: false,
      originalReasoning: null,
      optimizedReasoning: null,
      reasonCode: 'no_reasoning_requested',
      estimatedTokenSavings: 0
    };
  }

  // 2. HARD RULE: High complexity (score >= 4) is safety floor -> PASS THROUGH UNTOUCHED
  if (typeof score === 'number' && score >= 4) {
    return {
      isOptimized: false,
      originalReasoning: reasoning,
      optimizedReasoning: reasoning,
      reasonCode: 'high_complexity_safety_floor',
      estimatedTokenSavings: 0
    };
  }

  const isFastTier = isSubagentOrFastTierModel(clientTierHint);
  const overheadCheck = reqBody ? detectThinkingModeOverhead(reqBody, promptText) : { isOverhead: false, reason: '' };

  const currentEffort = (reasoning.effort || 'medium').toLowerCase();
  const currentBudget = Number(reasoning.budgetTokens || 4096);

  let shouldDowngrade = false;
  let targetEffort = currentEffort;
  let targetBudget = currentBudget;
  let reasonCode = 'unmodified';

  // 3. Low Complexity (score <= 2) + High/Medium Effort Requested -> Downgrade candidate
  if (score <= 2) {
    if (currentEffort === 'high' || currentEffort === 'xhigh' || currentEffort === 'max' || currentBudget >= 8192) {
      shouldDowngrade = true;
      targetEffort = 'low';
      targetBudget = 2048;
      reasonCode = 'low_complexity_high_effort_downgraded';
    } else if (currentEffort === 'medium' || currentBudget >= 4096) {
      if (score === 1 || isFastTier || overheadCheck.isOverhead) {
        shouldDowngrade = true;
        targetEffort = 'low';
        targetBudget = 2048;
        reasonCode = isFastTier 
          ? 'fast_tier_low_complexity_downgraded' 
          : (overheadCheck.isOverhead ? 'short_prompt_overhead_downgraded' : 'trivial_complexity_downgraded');
      }
    }
  } 
  // 4. Medium Complexity (score === 3): Downgrade ONLY if explicitly requested via fast/subagent tier model AND overhead
  else if (score === 3 && isFastTier && overheadCheck.isOverhead) {
    if (currentEffort === 'high' || currentEffort === 'max' || currentBudget >= 16384) {
      shouldDowngrade = true;
      targetEffort = 'medium';
      targetBudget = 4096;
      reasonCode = 'subagent_tier_high_effort_capped';
    }
  }

  // 5. HARD RULE: Ensure downgraded budget is strictly LESS than original budget
  if (shouldDowngrade && (targetBudget >= currentBudget && targetEffort === currentEffort)) {
    shouldDowngrade = false;
  }

  if (!shouldDowngrade) {
    return {
      isOptimized: false,
      originalReasoning: reasoning,
      optimizedReasoning: reasoning,
      reasonCode: 'effort_matches_complexity',
      estimatedTokenSavings: 0
    };
  }

  const estimatedTokenSavings = Math.max(0, currentBudget - targetBudget);

  const optimizedReasoning = {
    ...reasoning,
    effort: targetEffort,
    budgetTokens: targetBudget,
    isOptimized: true,
    downgradeReason: reasonCode
  };

  return {
    isOptimized: true,
    originalReasoning: reasoning,
    optimizedReasoning,
    reasonCode,
    estimatedTokenSavings
  };
}

/**
 * Applies optimized reasoning configuration back to provider-native request payloads.
 * Produces exact, un-coerced provider-native request body for upstream dispatch.
 * 
 * @param {Object} reqBody Raw incoming request payload
 * @param {Object} optimizedReasoning Optimized reasoning object from getOptimizedReasoningEffort
 * @param {string} [targetProvider='openai'] Provider name ('openai', 'anthropic', 'google')
 * @returns {Object} Deep-cloned, provider-native outgoing payload
 */
export function applyOptimizedReasoningToPayload(reqBody, optimizedReasoning, targetProvider = 'openai') {
  if (!reqBody || typeof reqBody !== 'object') return reqBody;
  if (!optimizedReasoning) return JSON.parse(JSON.stringify(reqBody));

  const payload = JSON.parse(JSON.stringify(reqBody));
  const provider = (targetProvider || 'openai').toLowerCase();

  if (provider === 'openai') {
    payload.reasoning_effort = optimizedReasoning.effort;
    delete payload.thinking;
    delete payload.thinkingConfig;
    delete payload.thinking_config;
  } else if (provider === 'anthropic') {
    if (optimizedReasoning.adaptive || (reqBody.model || '').includes('opus-5-5')) {
      payload.thinking = {
        type: 'adaptive',
        effort: optimizedReasoning.effort
      };
    } else {
      payload.thinking = {
        type: 'enabled',
        budget_tokens: optimizedReasoning.budgetTokens
      };
    }
    payload.temperature = 1.0; // Required by Anthropic when thinking is enabled
    delete payload.reasoning_effort;
    delete payload.reasoningEffort;
  } else if (provider === 'google' || provider === 'gemini') {
    payload.generationConfig = payload.generationConfig || {};
    payload.generationConfig.thinkingConfig = {
      thinkingBudget: optimizedReasoning.budgetTokens
    };
    delete payload.reasoning_effort;
    delete payload.reasoningEffort;
    delete payload.thinking;
  }

  return payload;
}

// 120-second Canary Quality Feedback Tracking Store (Composite signature isolation: org_id:developer_key_id:client_ip)
const CANARY_TRACKING_WINDOW_MS = 120 * 1000;
const MAX_CANARY_TRACKER_ENTRIES = 5000; // Hard volume ceiling preventing heap exhaustion
const canaryTrackerStore = new Map();

/**
 * Generates low-overhead, deterministic crypto hashes of user prompt text for context verification.
 * Avoids storing raw prompt strings in memory.
 */
function computePromptHash(promptText) {
  const text = (promptText || '').trim();
  if (!text) return '';
  return crypto.createHash('sha256').update(text).digest('hex');
}

function computePrefixHash(promptText) {
  const text = (promptText || '').trim();
  if (!text) return '';
  return crypto.createHash('sha256').update(text.slice(0, 50)).digest('hex');
}

/**
 * Resets canary tracking store (for unit tests).
 */
export function resetCanaryTracker() {
  for (const entry of canaryTrackerStore.values()) {
    if (entry.cleanupTimer) clearTimeout(entry.cleanupTimer);
  }
  canaryTrackerStore.clear();
}

/**
 * Gets number of active tracking entries in canary store.
 */
export function getCanaryTrackerSize() {
  return canaryTrackerStore.size;
}

/**
 * Determines whether a request qualifies for the 5% live canary test.
 * Conditions:
 * 1. Task category MUST be 'general' (non-coding / non-critical).
 * 2. Exactly 5% canary selection (deterministic hash of sessionId or random).
 * 
 * @param {Object} params { taskCategory, sessionId, forceCanary }
 * @returns {boolean} isCanary
 */
export function isCanaryReasoningEligible({ taskCategory = 'general', sessionId = null, forceCanary = null } = {}) {
  if (forceCanary !== null && forceCanary !== undefined) {
    return Boolean(forceCanary);
  }

  // Non-coding, non-critical traffic only
  if (taskCategory !== 'general') {
    return false;
  }

  // Deterministic 5% hash partition if sessionId is present
  if (sessionId && typeof sessionId === 'string') {
    let hash = 0;
    for (let i = 0; i < sessionId.length; i++) {
      hash = (hash * 31 + sessionId.charCodeAt(i)) % 100;
    }
    return Math.abs(hash) < 5;
  }

  return Math.random() < 0.05;
}

/**
 * Registers an active canary downgrade event with 120-second tracking.
 * Isolated by composite signature: org_id + developer_key_id + client_ip.
 * Automatically purges via setTimeout and enforces 5,000 maximum entry LRU ceiling.
 * 
 * @param {Object} params { orgId, developerKeyId, clientIp, promptText, decision, sessionId }
 */
export function registerCanaryEvent({ orgId, developerKeyId, clientIp = '0.0.0.0', promptText = '', decision, sessionId }) {
  const trackingKey = `${orgId || 'no-org'}:${developerKeyId || 'no-key'}:${clientIp || '0.0.0.0'}`;

  // Enforce self-evicting LRU capacity bound of 5,000 entries
  while (canaryTrackerStore.size >= MAX_CANARY_TRACKER_ENTRIES) {
    const oldestKey = canaryTrackerStore.keys().next().value;
    if (!oldestKey) break;
    const stale = canaryTrackerStore.get(oldestKey);
    if (stale?.cleanupTimer) clearTimeout(stale.cleanupTimer);
    canaryTrackerStore.delete(oldestKey);
  }

  // Clear any existing timer for this composite key
  const existing = canaryTrackerStore.get(trackingKey);
  if (existing && existing.cleanupTimer) {
    clearTimeout(existing.cleanupTimer);
  }

  const timer = setTimeout(() => {
    canaryTrackerStore.delete(trackingKey);
  }, CANARY_TRACKING_WINDOW_MS);
  if (timer.unref) timer.unref();

  const entry = {
    trackingKey,
    orgId,
    developerKeyId,
    clientIp,
    sessionId,
    appliedAt: Date.now(),
    promptHash: computePromptHash(promptText),
    prefixHash: computePrefixHash(promptText),
    messageCount: 1,
    decision,
    cleanupTimer: timer
  };

  canaryTrackerStore.set(trackingKey, entry);
  return entry;
}

/**
 * Inspects subsequent user interaction within the 120-second window to detect quality degradation.
 * Signs of degradation:
 * - Immediate follow-up prompt with matching/retry context (<120s)
 * - IDE abort signal
 * - Short prompt loop
 * 
 * @param {Object} params { orgId, developerKeyId, clientIp, promptText, isAborted }
 * @returns {Object|null} degradationResult
 */
export function checkCanaryQualityFeedback({ orgId, developerKeyId, clientIp = '0.0.0.0', promptText = '', isAborted = false }) {
  const trackingKey = `${orgId || 'no-org'}:${developerKeyId || 'no-key'}:${clientIp || '0.0.0.0'}`;
  const tracked = canaryTrackerStore.get(trackingKey);
  if (!tracked) return null;

  const now = Date.now();
  const elapsedSec = (now - tracked.appliedAt) / 1000;
  if (elapsedSec > 120) {
    if (tracked.cleanupTimer) clearTimeout(tracked.cleanupTimer);
    canaryTrackerStore.delete(trackingKey);
    return null;
  }

  let failureReason = null;
  const currentPrompt = (promptText || '').trim();

  if (isAborted) {
    failureReason = 'ide_abort_signal';
  } else if (currentPrompt) {
    const currentHash = computePromptHash(currentPrompt);
    const currentPrefixHash = computePrefixHash(currentPrompt);
    if ((tracked.promptHash && currentHash === tracked.promptHash) || (tracked.prefixHash && currentPrefixHash === tracked.prefixHash)) {
      failureReason = 'rapid_context_retry_loop';
    }
  }

  if (failureReason) {
    console.warn(`🚨 [Canary Reasoning Optimizer Quality Degradation Alert] Key ${trackingKey} encountered quality failure '${failureReason}' within ${elapsedSec.toFixed(1)}s of reasoning downgrade.`);

    logCanaryQualityFailureAsync({
      orgId,
      developerKeyId,
      clientIp,
      sessionId: tracked.sessionId,
      failureReason,
      elapsedSeconds: elapsedSec,
      decision: tracked.decision
    });

    if (tracked.cleanupTimer) clearTimeout(tracked.cleanupTimer);
    canaryTrackerStore.delete(trackingKey);

    return {
      isDegradation: true,
      failureReason,
      elapsedSeconds: elapsedSec,
      trackingKey
    };
  }

  return null;
}

/**
 * Asynchronously logs quality failure alerts to shadow_reasoning_effort_log.
 */
export async function logCanaryQualityFailureAsync({
  orgId,
  developerKeyId,
  clientIp,
  sessionId,
  failureReason,
  elapsedSeconds,
  decision
}) {
  try {
    const isValidUuid = (str) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str || '');
    const safeOrgId = isValidUuid(orgId) ? orgId : null;
    const safeDevKeyId = isValidUuid(developerKeyId) ? developerKeyId : null;
    const safeSessionId = isValidUuid(sessionId) ? sessionId : null;

    if (!safeOrgId) return;

    const { query } = await import('../config/db.js');
    await query(
      `INSERT INTO public.shadow_reasoning_effort_log (
        org_id, developer_key_id, session_id,
        complexity_score, client_tier_hint,
        original_effort, original_budget_tokens,
        optimized_effort, optimized_budget_tokens,
        reason_code, estimated_tokens_saved, timestamp
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())`,
      [
        safeOrgId,
        safeDevKeyId,
        safeSessionId,
        1,
        `canary_degraded:${failureReason}`,
        decision?.originalReasoning?.effort || null,
        decision?.originalReasoning?.budgetTokens || null,
        decision?.optimizedReasoning?.effort || null,
        decision?.optimizedReasoning?.budgetTokens || null,
        `CANARY_QUALITY_FAILURE:${failureReason}:${Math.round(elapsedSeconds)}s`,
        0
      ]
    );
  } catch (err) {
    console.warn('[Canary Quality Failure Log Warning]', err.message);
  }
}

/**
 * Asynchronous out-of-band logging for Shadow Mode Reasoning-Effort Optimization decisions.
 * Mirrors the established Model Routing shadow-log pattern.
 */
export async function logShadowReasoningEffortAsync({
  orgId,
  developerKeyId,
  sessionId,
  promptLogId = null,
  complexityScore,
  clientTierHint,
  decision
}) {
  try {
    const isValidUuid = (str) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str || '');
    const safeOrgId = isValidUuid(orgId) ? orgId : null;
    const safeDevKeyId = isValidUuid(developerKeyId) ? developerKeyId : null;
    const safeSessionId = isValidUuid(sessionId) ? sessionId : null;
    const safePromptLogId = isValidUuid(promptLogId) ? promptLogId : null;
    const numericScore = typeof complexityScore === 'object' ? (complexityScore?.complexityScore || 2) : (Number(complexityScore) || 2);

    if (!safeOrgId) return;

    // We import query inline to avoid circular dependencies or massive imports if not needed at top
    const { query } = await import('../config/db.js');

    await query(
      `INSERT INTO public.shadow_reasoning_effort_log (
        org_id, developer_key_id, session_id, prompt_log_id,
        complexity_score, client_tier_hint,
        original_effort, original_budget_tokens,
        optimized_effort, optimized_budget_tokens,
        reason_code, estimated_tokens_saved, timestamp
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())`,
      [
        safeOrgId,
        safeDevKeyId,
        safeSessionId,
        safePromptLogId,
        numericScore,
        clientTierHint || null,
        decision.originalReasoning?.effort || null,
        decision.originalReasoning?.budgetTokens || null,
        decision.optimizedReasoning?.effort || null,
        decision.optimizedReasoning?.budgetTokens || null,
        decision.reasonCode || 'unmodified',
        decision.estimatedTokenSavings || 0
      ]
    );
  } catch (err) {
    console.error('[Shadow Reasoning Log DB Error]', err.message, {
      orgId,
      sessionId,
      reasonCode: decision?.reasonCode
    });
  }
}

