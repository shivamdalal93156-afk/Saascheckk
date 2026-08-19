import { query } from '../config/db.js';
import { calculateCost } from '../routes/proxy.js';

// In-memory cache for workspace eval gate & flag eligibility (5-minute TTL)
const ELIGIBILITY_CACHE = new Map();
const ELIGIBILITY_TTL_MS = 5 * 60 * 1000;

/**
 * Fast token estimator (1 token ~= 4 characters).
 */
export function estimateTokens(content) {
  if (!content) return 0;
  if (typeof content === 'string') {
    return Math.max(1, Math.ceil(content.length / 4));
  }
  return Math.max(1, Math.ceil(JSON.stringify(content).length / 4));
}

/**
 * Computes optimal prompt caching breakpoints for an Anthropic request.
 * Pure planning function — does not mutate requestBody.
 * 
 * @param {Object} sessionContext
 * @param {Object} requestBody
 * @returns {Array<Object>} breakpointPlan
 */
export function computeBreakpoints(sessionContext = {}, requestBody = {}) {
  if (!requestBody || typeof requestBody !== 'object') {
    return [];
  }

  const {
    sessionId = null,
    lastRequestAt = null,
    turnCount = 1,
    expectedTurns = null
  } = sessionContext;

  const candidates = [];

  // --- PRIORITY 1: System prompt & Tool definitions ---
  // System prompt is static across all turns in a session
  if (requestBody.system) {
    const sysTokens = estimateTokens(requestBody.system);
    // Anthropic requires >= 1024 tokens for cache breakpoint utility (Sonnet/Opus threshold)
    candidates.push({
      target: 'system',
      priority: 1,
      estimated_tokens: sysTokens,
      reason: 'Static system prompt instructions'
    });
  }

  // Tool definitions are static API specifications
  if (Array.isArray(requestBody.tools) && requestBody.tools.length > 0) {
    const toolsTokens = estimateTokens(requestBody.tools);
    candidates.push({
      target: 'tools',
      index: requestBody.tools.length - 1,
      priority: 1,
      estimated_tokens: toolsTokens,
      reason: 'Static tool schemas & function definitions'
    });
  }

  // --- PRIORITY 2 & 3: Message History Boundaries ---
  const messages = Array.isArray(requestBody.messages) ? requestBody.messages : [];
  
  if (messages.length > 0) {
    // Check if initial message contains extensive static project context / CLAUDE.md
    const firstMsg = messages[0];
    const firstMsgContent = typeof firstMsg.content === 'string' 
      ? firstMsg.content 
      : JSON.stringify(firstMsg.content || '');
    
    const isStaticDocOrSetup = firstMsgContent.length > 600 || 
      /CLAUDE\.md|project context|system rules|instructions:|repository overview/i.test(firstMsgContent);

    if (isStaticDocOrSetup) {
      candidates.push({
        target: 'messages',
        index: 0,
        priority: 2,
        estimated_tokens: estimateTokens(firstMsgContent),
        reason: 'Static project context / repository documentation'
      });
    }

    // Stable multi-turn prefix (History up to turn N-1)
    // In multi-turn chat, all messages prior to the latest user message form the reusable conversation prefix
    if (messages.length >= 2) {
      const stablePrefixIndex = messages.length - 2; // Last assistant turn
      
      // Calculate token span of conversation prefix up to N-1
      let prefixTokens = 0;
      for (let i = 0; i <= stablePrefixIndex; i++) {
        prefixTokens += estimateTokens(messages[i].content);
      }

      // Avoid duplicate if stablePrefixIndex == 0 and was already added as project context
      if (stablePrefixIndex > 0 || !isStaticDocOrSetup) {
        candidates.push({
          target: 'messages',
          index: stablePrefixIndex,
          priority: 3,
          estimated_tokens: prefixTokens,
          reason: `Stable conversation history prefix (Turns 1..${Math.ceil((stablePrefixIndex + 1) / 2)})`
        });
      }
    }
  }

  if (candidates.length === 0) {
    return [];
  }

  // --- TTL SELECTION LOGIC ---
  // Anthropic prompt cache TTLs:
  // - Default 5-min TTL: 1.25x write, 0.10x read (break-even = 1 cached read)
  // - 1-hour TTL: 2.0x write, 0.10x read (break-even = 2 cached reads)
  let timeGapSeconds = 0;
  if (lastRequestAt) {
    const lastTime = new Date(lastRequestAt).getTime();
    if (!isNaN(lastTime)) {
      timeGapSeconds = Math.max(0, Math.floor((Date.now() - lastTime) / 1000));
    }
  }

  let selectedTtl = '5m';
  let cacheControlObject = { type: 'ephemeral' };

  if (timeGapSeconds > 300) {
    // Gap > 5 minutes: consider 1-hour TTL only if session is likely to have >= 2 more turns
    const remainingTurnsEstimate = expectedTurns 
      ? Math.max(0, expectedTurns - turnCount) 
      : (turnCount <= 3 ? 2 : 0);

    if (remainingTurnsEstimate >= 2) {
      selectedTtl = '1h';
      cacheControlObject = { type: 'ephemeral', ttl: '1h' };
    }
  }

  // --- ENFORCE 4-BREAKPOINT HARD LIMIT ---
  // Anthropic strictly limits requests to a maximum of 4 explicit cache_control breakpoints.
  // Sort candidates by priority ascending (1 is highest), then by estimated_tokens descending
  const sorted = [...candidates].sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return b.estimated_tokens - a.estimated_tokens;
  });

  // Deduplicate by target and index
  const seen = new Set();
  const filtered = [];
  for (const c of sorted) {
    const key = `${c.target}:${c.index ?? 'default'}`;
    if (!seen.has(key)) {
      seen.add(key);
      filtered.push({
        target: c.target,
        index: c.index,
        ttl: selectedTtl,
        cacheControl: { ...cacheControlObject },
        estimated_tokens: c.estimated_tokens,
        reason: c.reason
      });
    }
  }

  // Truncate to maximum 4 breakpoints
  return filtered.slice(0, 4);
}

/**
 * Inserts cache_control blocks into an Anthropic request at computed positions.
 * Pure transformation — preserves message content, ordering, and structure.
 * 
 * @param {Object} requestBody
 * @param {Array<Object>} breakpointPlan
 * @returns {Object} clonedRequestBody
 */
export function applyBreakpoints(requestBody, breakpointPlan) {
  if (!requestBody || typeof requestBody !== 'object') {
    return requestBody;
  }

  if (!Array.isArray(breakpointPlan) || breakpointPlan.length === 0) {
    return JSON.parse(JSON.stringify(requestBody));
  }

  const clone = JSON.parse(JSON.stringify(requestBody));

  for (const bp of breakpointPlan) {
    try {
      if (bp.target === 'system' && clone.system) {
        if (typeof clone.system === 'string') {
          clone.system = [
            {
              type: 'text',
              text: clone.system,
              cache_control: bp.cacheControl
            }
          ];
        } else if (Array.isArray(clone.system) && clone.system.length > 0) {
          const lastIdx = clone.system.length - 1;
          clone.system[lastIdx].cache_control = bp.cacheControl;
        }
      } else if (bp.target === 'tools' && Array.isArray(clone.tools) && clone.tools.length > 0) {
        const targetIdx = typeof bp.index === 'number' && bp.index < clone.tools.length
          ? bp.index
          : clone.tools.length - 1;
        clone.tools[targetIdx].cache_control = bp.cacheControl;
      } else if (bp.target === 'messages' && Array.isArray(clone.messages)) {
        const targetIdx = typeof bp.index === 'number' ? bp.index : clone.messages.length - 1;
        if (targetIdx >= 0 && targetIdx < clone.messages.length) {
          const msg = clone.messages[targetIdx];
          if (typeof msg.content === 'string') {
            msg.content = [
              {
                type: 'text',
                text: msg.content,
                cache_control: bp.cacheControl
              }
            ];
          } else if (Array.isArray(msg.content) && msg.content.length > 0) {
            msg.content[msg.content.length - 1].cache_control = bp.cacheControl;
          }
        }
      }
    } catch (err) {
      console.warn('[Cache Breakpoint Apply Warning]:', err.message);
    }
  }

  return clone;
}

/**
 * Checks if workspace is eligible to activate Cache-Breakpoint Optimizer.
 * Strict gating requirement: Feature flag enabled AND passing Eval Harness verification.
 * 
 * @param {string} orgId
 * @param {string} developerKeyId
 * @returns {Promise<boolean>}
 */
export async function isWorkspaceOptimizerEligible(orgId, developerKeyId = null) {
  if (!orgId) return false;

  const cacheKey = `${orgId}:${developerKeyId || 'org'}:cache_optimizer_eligible`;
  const cached = ELIGIBILITY_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < ELIGIBILITY_TTL_MS) {
    return cached.eligible;
  }

  try {
    // 1. Check workspace / key feature flag
    const flagRes = await query(
      `SELECT o.cache_breakpoint_optimizer as org_flag, 
              dk.cache_breakpoint_optimizer as key_flag
       FROM public.organizations o
       LEFT JOIN public.developer_keys dk ON dk.id = $2
       WHERE o.id = $1`,
      [orgId, developerKeyId]
    );

    if (flagRes.rows.length === 0) {
      ELIGIBILITY_CACHE.set(cacheKey, { eligible: false, timestamp: Date.now() });
      return false;
    }

    const { org_flag, key_flag } = flagRes.rows[0];
    const flagEnabled = key_flag === true || (key_flag !== false && org_flag === true);

    if (!flagEnabled) {
      ELIGIBILITY_CACHE.set(cacheKey, { eligible: false, timestamp: Date.now() });
      return false;
    }

    // 2. Strict Eval Harness Gate: Must have a passing eval suite run for this workspace
    const evalRes = await query(
      `SELECT suite_run_id, 
              COUNT(*) FILTER (WHERE success = true)::float / GREATEST(COUNT(*), 1) as success_rate
       FROM public.eval_runs
       WHERE org_id = $1
         AND is_invalid = false 
         AND (status IS NULL OR status = 'COMPLETED')
         AND (optimization_flags->>'cacheBreakpointOptimizer') = 'true'
       GROUP BY suite_run_id, created_at
       HAVING COUNT(*) FILTER (WHERE success = true)::float / GREATEST(COUNT(*), 1) >= 0.95
       ORDER BY created_at DESC 
       LIMIT 1`,
      [orgId]
    );

    const hasPassingEval = evalRes.rows.length > 0;
    ELIGIBILITY_CACHE.set(cacheKey, { eligible: hasPassingEval, timestamp: Date.now() });

    if (!hasPassingEval) {
      console.warn(`[Cache Optimizer Gate] Org ${orgId} flag is ON but blocked: No verified passing Eval Harness run found.`);
    }

    return hasPassingEval;
  } catch (err) {
    console.error('[Cache Optimizer Eligibility Check Error]:', err.message);
    // Strict fail-open (disable optimization on check error, do not block proxy)
    return false;
  }
}

/**
 * Invalidates the in-memory eligibility cache for an org.
 */
export function invalidateOptimizerEligibilityCache(orgId) {
  for (const key of ELIGIBILITY_CACHE.keys()) {
    if (key.startsWith(orgId)) {
      ELIGIBILITY_CACHE.delete(key);
    }
  }
}

/**
 * Out-of-band telemetry logger for prompt caching breakpoints.
 */
export async function logCacheBreakpointTelemetry({
  orgId,
  developerKeyId,
  sessionId,
  model,
  provider = 'anthropic',
  breakpointPlan = [],
  ttlSelected = '5m',
  usage = {},
  timeGapSeconds = 0
}) {
  try {
    const rawInputTokens = usage.input_tokens || usage.prompt_tokens || 0;
    const rawOutputTokens = usage.output_tokens || usage.completion_tokens || 0;
    const cacheReadTokens = usage.cache_read_input_tokens || usage.prompt_tokens_details?.cached_tokens || 0;
    const cacheCreationTokens = usage.cache_creation_input_tokens || 0;

    const actualCost = calculateCost(model, rawInputTokens, rawOutputTokens, cacheReadTokens, cacheCreationTokens, provider);
    
    // Hypothetical uncached cost: all input tokens billed at standard base input rate
    const totalInputWithoutCache = rawInputTokens + cacheReadTokens + cacheCreationTokens;
    const hypotheticalCost = calculateCost(model, totalInputWithoutCache, rawOutputTokens, 0, 0, provider);
    const costSaved = Math.max(0, Number((hypotheticalCost - actualCost).toFixed(6)));

    await query(
      `INSERT INTO public.cache_breakpoint_telemetry (
        org_id, developer_key_id, session_id, model, provider,
        breakpoints_count, breakpoint_plan, ttl_selected,
        cache_creation_input_tokens, cache_read_input_tokens,
        input_tokens, output_tokens, actual_cost_usd,
        hypothetical_uncached_cost_usd, cost_saved_usd, time_gap_seconds
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        orgId,
        developerKeyId,
        sessionId,
        model,
        provider,
        breakpointPlan.length,
        JSON.stringify(breakpointPlan),
        ttlSelected,
        cacheCreationTokens,
        cacheReadTokens,
        rawInputTokens,
        rawOutputTokens,
        actualCost,
        hypotheticalCost,
        costSaved,
        timeGapSeconds
      ]
    );
  } catch (err) {
    console.error('[Cache Breakpoint Telemetry Log Error]:', err.message);
  }
}
