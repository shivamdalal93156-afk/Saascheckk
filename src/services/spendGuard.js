/**
 * Standalone Proof-of-Concept Module: Runaway Spend Guard (Phase 1).
 *
 * Scope: Investigation and working prototype tested against real historical data ONLY.
 * - NO changes to proxy.js
 * - NO live blocking logic
 * - NO production DB writes
 * - Nothing wired into the live request path
 * - Standalone file, real evidence, shadow-only
 */

import crypto from 'crypto';
import { query } from '../config/db.js';
import { getModelRates, loadModelPricing } from './modelPricingService.js';
import { calculateCost } from '../routes/proxy.js';
import { triggerTaskSpendAlertAsync } from './budgetAlertEmailService.js';

// Configuration Defaults & Thresholds
export const MIN_STABLE_SAMPLE_SIZE = 30; // Minimum task sessions required for non-parametric p95 stability
export const DEFAULT_P95_CAP_MULTIPLIER = 2.5; // 2.5x multiplier provides headroom for complex multi-turn turns while capping runaway loops
export const CONSERVATIVE_FLAT_FALLBACK_CAP_USD = 25.00; // Calibrated against heaviest observed single task ($16.47) + 50% safety cushion
export const DEFAULT_MAX_OUTPUT_TOKENS_ASSUMPTION = 2048; // Conservative output ceiling when client omits max_tokens

/**
 * Computes non-parametric percentiles (linear interpolation).
 *
 * @param {number[]} sortedArr - Ascending sorted numbers
 * @param {number} p - Percentile between 0 and 100
 * @returns {number}
 */
export function computePercentile(sortedArr, p) {
  if (!sortedArr || sortedArr.length === 0) return 0;
  if (sortedArr.length === 1) return sortedArr[0];
  const index = (p / 100) * (sortedArr.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  return sortedArr[lower] * (1 - weight) + sortedArr[upper] * weight;
}

/**
 * Analyzes distribution metrics for an array of cost values.
 *
 * @param {number[]} values
 * @returns {Object}
 */
export function computeDistributionStats(values) {
  if (!values || values.length === 0) {
    return {
      count: 0,
      sum: 0,
      mean: 0,
      min: 0,
      median: 0,
      p75: 0,
      p90: 0,
      p95: 0,
      p99: 0,
      max: 0,
      values: []
    };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / sorted.length;

  return {
    count: sorted.length,
    sum: Number(sum.toFixed(6)),
    mean: Number(mean.toFixed(6)),
    min: Number(sorted[0].toFixed(6)),
    median: Number(computePercentile(sorted, 50).toFixed(6)),
    p75: Number(computePercentile(sorted, 75).toFixed(6)),
    p90: Number(computePercentile(sorted, 90).toFixed(6)),
    p95: Number(computePercentile(sorted, 95).toFixed(6)),
    p99: Number(computePercentile(sorted, 99).toFixed(6)),
    max: Number(sorted[sorted.length - 1].toFixed(6)),
    values: sorted.map(v => Number(v.toFixed(6)))
  };
}

/**
 * Extracts the first user message text from a parsed messages array.
 */
export function extractRootUserMessage(parsedPrompt) {
  if (!Array.isArray(parsedPrompt)) return null;
  const userMsg = parsedPrompt.find(m => m.role === 'user');
  if (!userMsg) return null;
  const content = typeof userMsg.content === 'string' 
    ? userMsg.content 
    : JSON.stringify(userMsg.content || '');
  return content.trim();
}

/**
 * Normalizes text for reliable semantic matching across whitespace variations.
 */
export function normalizeTextSignature(text, maxLen = 120) {
  if (!text) return '';
  return text.replace(/\s+/g, ' ').slice(0, maxLen).trim();
}

/**
 * Evaluates whether prefixArray is an exact prefix of fullArray.
 */
export function isMessagePrefix(prefixArray, fullArray) {
  if (!Array.isArray(prefixArray) || !Array.isArray(fullArray)) return false;
  if (prefixArray.length === 0 || fullArray.length < prefixArray.length) return false;

  for (let i = 0; i < prefixArray.length; i++) {
    const p = prefixArray[i];
    const f = fullArray[i];
    if (p.role !== f.role) return false;
    const pContent = typeof p.content === 'string' ? p.content : JSON.stringify(p.content || '');
    const fContent = typeof f.content === 'string' ? f.content : JSON.stringify(f.content || '');
    if (pContent !== fContent) return false;
  }
  return true;
}

/**
 * Groups prompt logs by Conversation Continuity.
 *
 * Evaluates:
 * 1. Append-only Message History Prefix: Request B's prompt contains Request A's messages as a prefix.
 * 2. Root User Goal Alignment: First non-system user message matches between turns.
 * 3. Client Session ID continuity within rapid bursts (<= 5 min).
 *
 * Safely partitions distinct tasks when the prompt topic, developer key, or time gap exceeds limits.
 *
 * @param {Array} logs - Raw prompt_logs rows sorted ascending by created_at
 * @param {Object} [options]
 * @param {number} [options.maxGapHours=6]
 * @returns {Array} Array of aggregated task objects
 */
export function groupLogsByConversationContinuity(logs, options = {}) {
  const maxGapHours = options.maxGapHours || 6;
  const maxGapMs = maxGapHours * 60 * 60 * 1000;
  const maxPauseMinutes = options.maxPauseMinutes || 60; // Plausible single-sitting pause window (<= 60m)
  const maxPauseMs = maxPauseMinutes * 60 * 1000;
  const burstWindowMs = 5 * 60 * 1000; // Rapid burst window for background/utility turns
  const tasks = [];
  let currentTask = null;

  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];
    const time = new Date(log.created_at).getTime();
    const cost = Number(log.cost_usd) || 0;

    let parsedPrompt = null;
    try { parsedPrompt = JSON.parse(log.prompt_text); } catch (e) {}

    const rootUserMsg = extractRootUserMessage(parsedPrompt);
    const rootUserSig = normalizeTextSignature(rootUserMsg);

    if (!currentTask) {
      currentTask = {
        taskId: `task_0`,
        developerKeyId: log.developer_key_id,
        sessionIds: new Set([log.session_id]),
        lastSessionId: log.session_id,
        requestCount: 1,
        totalCostUsd: cost,
        startTime: time,
        lastTime: time,
        startDate: log.created_at,
        endDate: log.created_at,
        rootUserSignature: rootUserSig,
        rootUserPrompt: (rootUserMsg || '').slice(0, 100),
        lastPromptMessages: Array.isArray(parsedPrompt) ? parsedPrompt : null,
        logs: [log.id]
      };
      continue;
    }

    const timeDiffMs = time - currentTask.lastTime;
    const sameDevKey = log.developer_key_id === currentTask.developerKeyId;
    const sameExplicitSessionId = Boolean(log.session_id && currentTask.lastSessionId === log.session_id);

    // Continuity Signals:
    // 1. Strict Prefix Extension: Current prompt's messages array begins with previous turn's entire message array.
    // Allowed across session rotations up to maxGapMs (verified across 39 turns of db-health-check).
    const isPrefixContinuation = Boolean(currentTask.lastPromptMessages && 
      Array.isArray(parsedPrompt) && 
      isMessagePrefix(currentTask.lastPromptMessages, parsedPrompt));

    // 2. Root User Goal Match:
    // MUST NEVER single-handedly bridge a session_id change across a long gap (prevents false-merges
    // of distinct tasks sharing template opening prompts like "Write a unit test for...").
    // Only counts if:
    // - (a) Within the rapid burst window (<= 5 min), OR
    // - (b) Same explicit session within a plausible single-sitting pause (<= 60 min).
    const isSameRootGoal = Boolean(rootUserSig && 
      currentTask.rootUserSignature && 
      rootUserSig === currentTask.rootUserSignature);

    const isRootGoalContinuation = isSameRootGoal && (
      (timeDiffMs <= burstWindowMs) || 
      (sameExplicitSessionId && timeDiffMs <= maxPauseMs)
    );

    // 3. Client Session ID Match (e.g. background title generation or same-session turns within 5m)
    const isSameSessionBurst = sameExplicitSessionId && timeDiffMs <= burstWindowMs;

    // A request continues the current task IF:
    // - Same developer key AND within maxGapHours AND
    // - (Strict prefix extension OR Constrained root user goal OR Same explicit session burst)
    const isContinuous = sameDevKey && timeDiffMs <= maxGapMs && (
      isPrefixContinuation ||
      isRootGoalContinuation ||
      isSameSessionBurst
    );

    if (isContinuous) {
      currentTask.requestCount++;
      currentTask.totalCostUsd += cost;
      currentTask.lastTime = time;
      currentTask.endDate = log.created_at;
      if (log.session_id) {
        currentTask.sessionIds.add(log.session_id);
        currentTask.lastSessionId = log.session_id;
      }
      currentTask.logs.push(log.id);

      // Keep the longest prompt message history for subsequent prefix checking
      if (Array.isArray(parsedPrompt) && (!currentTask.lastPromptMessages || parsedPrompt.length >= currentTask.lastPromptMessages.length)) {
        currentTask.lastPromptMessages = parsedPrompt;
      }
      // If current task's rootUserSignature was from a utility call (e.g. title generator), update it to the substantive prompt
      if ((!currentTask.rootUserSignature || currentTask.rootUserSignature.toLowerCase().includes('title')) && rootUserSig && !rootUserSig.toLowerCase().includes('title')) {
        currentTask.rootUserSignature = rootUserSig;
        currentTask.rootUserPrompt = (rootUserMsg || '').slice(0, 100);
      }
    } else {
      tasks.push({
        taskId: currentTask.taskId,
        developerKeyId: currentTask.developerKeyId,
        sessionCount: currentTask.sessionIds.size,
        sessionIds: Array.from(currentTask.sessionIds),
        requestCount: currentTask.requestCount,
        totalCostUsd: Number(currentTask.totalCostUsd.toFixed(6)),
        startDate: currentTask.startDate,
        endDate: currentTask.endDate,
        durationMinutes: Number(((currentTask.lastTime - currentTask.startTime) / 60000).toFixed(1)),
        rootUserPrompt: currentTask.rootUserPrompt,
        logIds: currentTask.logs
      });

      currentTask = {
        taskId: `task_${tasks.length}`,
        developerKeyId: log.developer_key_id,
        sessionIds: new Set([log.session_id]),
        lastSessionId: log.session_id,
        requestCount: 1,
        totalCostUsd: cost,
        startTime: time,
        lastTime: time,
        startDate: log.created_at,
        endDate: log.created_at,
        rootUserSignature: rootUserSig,
        rootUserPrompt: (rootUserMsg || '').slice(0, 100),
        lastPromptMessages: Array.isArray(parsedPrompt) ? parsedPrompt : null,
        logs: [log.id]
      };
    }
  }

  if (currentTask) {
    tasks.push({
      taskId: currentTask.taskId,
      developerKeyId: currentTask.developerKeyId,
      sessionCount: currentTask.sessionIds.size,
      sessionIds: Array.from(currentTask.sessionIds),
      requestCount: currentTask.requestCount,
      totalCostUsd: Number(currentTask.totalCostUsd.toFixed(6)),
      startDate: currentTask.startDate,
      endDate: currentTask.endDate,
      durationMinutes: Number(((currentTask.lastTime - currentTask.startTime) / 60000).toFixed(1)),
      rootUserPrompt: currentTask.rootUserPrompt,
      logIds: currentTask.logs
    });
  }

  return tasks;
}

/**
 * Queries real prompt_logs for an organization and computes the task-level spend distribution.
 *
 * Supports three grouping strategies:
 * 1. 'conversation_continuity': (Default) Groups by growing message-history prefix and root user goal.
 * 2. 'session_id': Groups strictly by prompt_logs.session_id column.
 * 3. 'time_gap': Groups requests by developer_key_id with an inactivity gap heuristic (e.g. 30, 45, or 60 min).
 *
 * @param {string} orgId - UUID of the organization
 * @param {Object} [options]
 * @param {'conversation_continuity'|'session_id'|'time_gap'} [options.boundaryMode='conversation_continuity']
 * @param {number} [options.timeGapMinutes=45] - Gap window in minutes if using time_gap strategy
 * @returns {Promise<Object>}
 */
export async function calculateHistoricalTaskDistribution(orgId, options = {}) {
  const boundaryMode = options.boundaryMode || 'conversation_continuity';
  const timeGapMinutes = options.timeGapMinutes || 45;

  if (boundaryMode === 'conversation_continuity') {
    const logsRes = await query(`
      SELECT id, developer_key_id, session_id, cost_usd, prompt_text, created_at
      FROM public.prompt_logs
      WHERE org_id = $1
      ORDER BY created_at ASC;
    `, [orgId]);

    const tasks = groupLogsByConversationContinuity(logsRes.rows, options);
    const taskCosts = tasks.map(t => t.totalCostUsd);
    const stats = computeDistributionStats(taskCosts);

    return {
      orgId,
      boundaryMode: 'conversation_continuity',
      description: 'Grouped by conversation message-history continuity and root user goal',
      isDataThin: stats.count < MIN_STABLE_SAMPLE_SIZE,
      minRequiredSample: MIN_STABLE_SAMPLE_SIZE,
      sampleCount: stats.count,
      stats,
      tasks
    };
  }

  if (boundaryMode === 'session_id') {
    const res = await query(`
      SELECT 
        session_id,
        COUNT(*)::integer as request_count,
        SUM(cost_usd)::numeric as task_cost,
        MIN(created_at) as task_start,
        MAX(created_at) as task_end
      FROM public.prompt_logs
      WHERE org_id = $1 AND session_id IS NOT NULL
      GROUP BY session_id
      ORDER BY task_cost ASC;
    `, [orgId]);

    const taskCosts = res.rows.map(r => Number(r.task_cost));
    const stats = computeDistributionStats(taskCosts);

    return {
      orgId,
      boundaryMode: 'session_id',
      description: 'Grouped by stored prompt_logs.session_id',
      isDataThin: stats.count < MIN_STABLE_SAMPLE_SIZE,
      minRequiredSample: MIN_STABLE_SAMPLE_SIZE,
      sampleCount: stats.count,
      stats,
      tasks: res.rows.map(r => ({
        sessionId: r.session_id,
        requestCount: r.request_count,
        costUsd: Number(r.task_cost),
        start: r.task_start,
        end: r.task_end
      }))
    };
  }

  // Time-gap grouping strategy: Group requests from the same developer key within X minutes
  const logsRes = await query(`
    SELECT id, developer_key_id, session_id, cost_usd, created_at
    FROM public.prompt_logs
    WHERE org_id = $1
    ORDER BY created_at ASC;
  `, [orgId]);

  const gapMs = timeGapMinutes * 60 * 1000;
  const tasks = [];
  let currentTask = null;

  for (const row of logsRes.rows) {
    const time = new Date(row.created_at).getTime();
    const cost = Number(row.cost_usd) || 0;

    if (!currentTask) {
      currentTask = {
        developerKeyId: row.developer_key_id,
        requestCount: 1,
        costUsd: cost,
        start: row.created_at,
        end: row.created_at,
        lastTime: time,
        sessionIds: new Set([row.session_id])
      };
    } else {
      const diffMs = time - currentTask.lastTime;
      const sameKey = row.developer_key_id === currentTask.developerKeyId;

      if (sameKey && diffMs <= gapMs) {
        currentTask.requestCount++;
        currentTask.costUsd += cost;
        currentTask.end = row.created_at;
        currentTask.lastTime = time;
        if (row.session_id) currentTask.sessionIds.add(row.session_id);
      } else {
        tasks.push({
          developerKeyId: currentTask.developerKeyId,
          requestCount: currentTask.requestCount,
          costUsd: Number(currentTask.costUsd.toFixed(6)),
          start: currentTask.start,
          end: currentTask.end,
          sessionIds: Array.from(currentTask.sessionIds)
        });
        currentTask = {
          developerKeyId: row.developer_key_id,
          requestCount: 1,
          costUsd: cost,
          start: row.created_at,
          end: row.created_at,
          lastTime: time,
          sessionIds: new Set([row.session_id])
        };
      }
    }
  }

  if (currentTask) {
    tasks.push({
      developerKeyId: currentTask.developerKeyId,
      requestCount: currentTask.requestCount,
      costUsd: Number(currentTask.costUsd.toFixed(6)),
      start: currentTask.start,
      end: currentTask.end,
      sessionIds: Array.from(currentTask.sessionIds)
    });
  }

  const taskCosts = tasks.map(t => t.costUsd);
  const stats = computeDistributionStats(taskCosts);

  return {
    orgId,
    boundaryMode: 'time_gap',
    timeGapMinutes,
    description: `Grouped by developer_key with <= ${timeGapMinutes}min inactivity boundary`,
    isDataThin: stats.count < MIN_STABLE_SAMPLE_SIZE,
    minRequiredSample: MIN_STABLE_SAMPLE_SIZE,
    sampleCount: stats.count,
    stats,
    tasks
  };
}

/**
 * Calculates a proposed per-task default cap based on historical spend distribution.
 *
 * Rule:
 * - If history has sufficient samples (>= minSampleSize, default 30):
 *     cap = p95 * multiplier (default 2.5x).
 * - If history is thin (< minSampleSize):
 *     fall back to CONSERVATIVE_FLAT_FALLBACK_CAP_USD ($25.00).
 *
 * @param {Object} distributionResult - Output of calculateHistoricalTaskDistribution
 * @param {Object} [options]
 * @param {number} [options.multiplier=2.5]
 * @param {number} [options.flatFallbackUsd=25.00]
 * @returns {Object}
 */
export function deriveDefaultTaskCap(distributionResult, options = {}) {
  const multiplier = options.multiplier || DEFAULT_P95_CAP_MULTIPLIER;
  const flatFallbackUsd = options.flatFallbackUsd || CONSERVATIVE_FLAT_FALLBACK_CAP_USD;
  const minSampleSize = distributionResult?.minRequiredSample || MIN_STABLE_SAMPLE_SIZE;
  const sampleCount = distributionResult?.sampleCount || 0;
  const p95 = distributionResult?.stats?.p95 || 0;

  if (sampleCount >= minSampleSize && p95 > 0) {
    const derivedCap = Number((p95 * multiplier).toFixed(2));
    return {
      strategy: 'derived_from_p95',
      sampleCount,
      minRequiredSample: minSampleSize,
      p95SpendUsd: p95,
      multiplier,
      proposedCapUsd: derivedCap,
      isThinData: false,
      justification: `Derived as ${multiplier}x of historical 95th percentile ($${p95.toFixed(2)}). ` +
                     `Provides comfortable overhead for legitimate high-turn agent sessions while strictly bounding runaway loops.`
    };
  }

  return {
    strategy: 'flat_conservative_fallback',
    sampleCount,
    minRequiredSample: minSampleSize,
    p95SpendUsd: p95,
    multiplier,
    proposedCapUsd: flatFallbackUsd,
    isThinData: true,
    justification: `Insufficient historical task sessions (${sampleCount} observed < ${minSampleSize} minimum required). ` +
                   `Applied flat conservative default cap of $${flatFallbackUsd.toFixed(2)}. ` +
                   `Calibrated against the repository's heaviest observed single continuous task ($16.47 on Kimi-K3 across 39 turns) + 50% headroom.`
  };
}

/**
 * Pure Pre-Call Cost Reservation Math.
 *
 * Computes a conservative reservation estimate before forwarding a request to upstream providers.
 * Pure function: No DB writes, no side effects.
 *
 * Accounting Principles:
 * 1. Cold-Cache Assumption: Assumes 0 prompt cache hit discount (full base input rate applied).
 * 2. Conservative Output Tokens: Uses client's requested maxOutputTokens if provided; otherwise falls back
 *    to DEFAULT_MAX_OUTPUT_TOKENS_ASSUMPTION (2048 tokens).
 * 3. Time-of-day awareness: Evaluates peak vs off-peak rates for providers with dynamic pricing (e.g. DeepSeek).
 *
 * @param {Object} params
 * @param {string} params.model - Name of the model (e.g. 'gpt-4o', 'moonshotai/kimi-k3')
 * @param {string} [params.provider] - Provider hint (e.g. 'openai', 'anthropic', 'modal')
 * @param {number} params.estimatedInputTokens - Number of input prompt tokens
 * @param {number} [params.maxOutputTokens] - Configured max output tokens from request payload
 * @param {number|Date} [params.timestamp=Date.now()] - Timestamp for time-of-day rates
 * @param {number} [params.defaultOutputTokens=2048] - Fallback output tokens if maxOutputTokens is unset
 * @returns {Object}
 */
export function calculateCostReservation({
  model,
  provider,
  estimatedInputTokens,
  maxOutputTokens,
  timestamp = Date.now(),
  defaultOutputTokens = DEFAULT_MAX_OUTPUT_TOKENS_ASSUMPTION
}) {
  const inTokens = Math.max(0, Number(estimatedInputTokens) || 0);
  const outTokens = (maxOutputTokens !== undefined && maxOutputTokens !== null && Number(maxOutputTokens) > 0)
    ? Number(maxOutputTokens)
    : Number(defaultOutputTokens);

  // Retrieve published token rates from modelPricingService (or fallback catalog)
  const rates = getModelRates(model, provider, timestamp, '5m');

  const inputCost = inTokens * rates.inputRate;
  const maxOutputCost = outTokens * rates.outputRate;
  const totalReservedCost = inputCost + maxOutputCost;

  return {
    model,
    provider: provider || 'unknown',
    estimatedInputTokens: inTokens,
    assumedOutputTokens: outTokens,
    isMaxOutputConfigured: Boolean(maxOutputTokens && Number(maxOutputTokens) > 0),
    rates: {
      inputRatePer1M: Number((rates.inputRate * 1e6).toFixed(4)),
      outputRatePer1M: Number((rates.outputRate * 1e6).toFixed(4)),
      isFallbackRate: Boolean(rates.isFallbackRate),
      isPeak: Boolean(rates.isPeak)
    },
    inputCostUsd: Number(inputCost.toFixed(8)),
    outputCostUsd: Number(maxOutputCost.toFixed(8)),
    reservedCostUsd: Number(totalReservedCost.toFixed(8))
  };
}

/**
 * Audits real prompt_logs entries fresh against current model_pricing rates.
 *
 * Detects discrepancies between the stored cost_usd and the fresh recomputation.
 *
 * @param {Object} [options]
 * @param {string} [options.orgId] - Optional filter for specific org
 * @param {number} [options.limit=100] - Number of rows to inspect
 * @returns {Promise<Object>}
 */
export async function reconcilePromptLogsCosts(options = {}) {
  await loadModelPricing();

  let sql = `
    SELECT 
      pl.id,
      pl.org_id,
      o.name as org_name,
      pl.session_id,
      pl.provider,
      pl.model,
      pl.input_tokens,
      pl.output_tokens,
      pl.cache_read_tokens,
      pl.cache_creation_tokens,
      pl.cost_usd,
      pl.batch_warning,
      pl.cache_ttl,
      pl.created_at
    FROM public.prompt_logs pl
    LEFT JOIN public.organizations o ON o.id = pl.org_id
  `;
  const params = [];
  if (options.orgId) {
    params.push(options.orgId);
    sql += ` WHERE pl.org_id = $1`;
  }
  sql += ` ORDER BY pl.created_at ASC`;
  if (options.limit) {
    params.push(options.limit);
    sql += ` LIMIT $${params.length}`;
  }

  const res = await query(sql, params);

  let exactMatches = 0;
  let minorRoundingDiffs = 0;
  let substantialMismatches = 0;
  const discrepancies = [];

  for (const row of res.rows) {
    const inTok = Number(row.input_tokens) || 0;
    const outTok = Number(row.output_tokens) || 0;
    const readTok = Number(row.cache_read_tokens) || 0;
    const createTok = Number(row.cache_creation_tokens) || 0;
    const storedCost = Number(row.cost_usd) || 0;
    const cacheTtl = row.cache_ttl || '5m';

    const recomputed = calculateCost(
      row.model,
      inTok,
      outTok,
      readTok,
      createTok,
      row.provider,
      cacheTtl
    );

    const diff = Math.abs(recomputed - storedCost);
    const diffPct = storedCost > 0 ? (diff / storedCost) * 100 : (recomputed > 0 ? 100 : 0);

    if (diff < 1e-6) {
      exactMatches++;
    } else if (diffPct < 1.0) {
      minorRoundingDiffs++;
    } else {
      substantialMismatches++;
      const isTestOrg = (row.org_name || '').toLowerCase().includes('test') ||
                        (row.org_name || '').toLowerCase().includes('verification') ||
                        (row.org_name || '').toLowerCase().includes('telemetry');
      
      discrepancies.push({
        id: row.id,
        orgId: row.org_id,
        orgName: row.org_name,
        model: row.model,
        provider: row.provider,
        tokens: { in: inTok, out: outTok, read: readTok, create: createTok },
        storedCostUsd: storedCost,
        recomputedCostUsd: recomputed,
        diffUsd: Number(diff.toFixed(6)),
        diffPct: Number(diffPct.toFixed(2)),
        likelyCause: isTestOrg 
          ? 'synthetic_test_fixture_hardcoded_cost' 
          : 'rate_revision_or_missing_pricing_rule'
      });
    }
  }

  return {
    totalRowsAudited: res.rows.length,
    exactMatches,
    minorRoundingDiffs,
    substantialMismatches,
    discrepancies
  };
}

/**
 * Investigates session boundary fragmentation and thread persistence on real data.
 *
 * Checks whether conversations that went quiet and resumed were split into separate sessions
 * despite sharing the same root prompt task.
 *
 * @param {string} orgId
 * @returns {Promise<Object>}
 */
export async function auditSessionBoundaryContinuity(orgId) {
  const res = await query(`
    SELECT 
      id,
      session_id,
      developer_key_id,
      created_at,
      cost_usd,
      input_tokens,
      output_tokens,
      prompt_text
    FROM public.prompt_logs
    WHERE org_id = $1
    ORDER BY created_at ASC;
  `, [orgId]);

  const transitions = [];

  for (let i = 1; i < res.rows.length; i++) {
    const prev = res.rows[i - 1];
    const curr = res.rows[i];
    const prevTime = new Date(prev.created_at).getTime();
    const currTime = new Date(curr.created_at).getTime();
    const gapSeconds = Math.round((currTime - prevTime) / 1000);
    const gapMinutes = Number((gapSeconds / 60).toFixed(1));

    const isDifferentSession = prev.session_id !== curr.session_id;

    // Check if the underlying user message is continuing the same task
    let prevParsed = null;
    let currParsed = null;
    try { prevParsed = JSON.parse(prev.prompt_text); } catch (e) {}
    try { currParsed = JSON.parse(curr.prompt_text); } catch (e) {}

    const prevFirstUser = Array.isArray(prevParsed) ? prevParsed.find(m => m.role === 'user')?.content : null;
    const currFirstUser = Array.isArray(currParsed) ? currParsed.find(m => m.role === 'user')?.content : null;

    const isSameRootTask = Boolean(
      prevFirstUser && 
      currFirstUser && 
      (typeof prevFirstUser === 'string' && typeof currFirstUser === 'string') &&
      prevFirstUser.slice(0, 50) === currFirstUser.slice(0, 50)
    );

    if (isDifferentSession || gapMinutes >= 30) {
      transitions.push({
        fromLogId: prev.id.slice(0, 8),
        toLogId: curr.id.slice(0, 8),
        fromSessionId: prev.session_id ? prev.session_id.slice(0, 8) : null,
        toSessionId: curr.session_id ? curr.session_id.slice(0, 8) : null,
        gapMinutes,
        isDifferentSession,
        isSameRootTask,
        taskSnippet: (currFirstUser || '').slice(0, 60),
        implication: isSameRootTask && gapMinutes >= 30
          ? 'TASK_SPLIT_BY_TIME_GAP (Understates true per-task spend)'
          : isSameRootTask && isDifferentSession
          ? 'TASK_SPLIT_BY_CLIENT_SESSION_ROTATION'
          : 'DISTINCT_TASK_TRANSITION'
      });
    }
  }

  return {
    orgId,
    totalLogsAudited: res.rows.length,
    transitions
  };
}

// =============================================================================
// PHASE 2: INCREMENTAL TASK IDENTITY, ATOMIC RESERVATION & SETTLEMENT
// =============================================================================

const ORG_CAP_CACHE = new Map(); // 5-minute cache for derived org caps

/**
 * Computes a deterministic SHA-256 hash and message count of a messages array.
 * Enables exact prefix matching without storing massive JSON bodies in PostgreSQL (zero storage bloat).
 *
 * @param {Array} parsedPrompt - Array of message objects {role, content}
 * @returns {{ hash: string, count: number }}
 */
export function computeMessagesSignature(parsedPrompt) {
  if (!Array.isArray(parsedPrompt) || parsedPrompt.length === 0) {
    return { hash: '', count: 0 };
  }
  const normalized = parsedPrompt.map(m => ({
    role: m.role || '',
    content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '')
  }));
  const hash = crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  return { hash, count: parsedPrompt.length };
}

/**
 * Checks if incoming messages array begins with the exact prefix represented by lastMessagesHash & lastMsgCount.
 *
 * @param {string} lastMessagesHash
 * @param {number} lastMsgCount
 * @param {Array} incomingPrompt
 * @returns {boolean}
 */
export function isMessagePrefixMatch(lastMessagesHash, lastMsgCount, incomingPrompt) {
  if (!lastMessagesHash || !lastMsgCount || !Array.isArray(incomingPrompt)) return false;
  if (incomingPrompt.length < lastMsgCount) return false;
  const prefixSlice = incomingPrompt.slice(0, lastMsgCount);
  const { hash } = computeMessagesSignature(prefixSlice);
  return hash === lastMessagesHash;
}

/**
 * Invalidates the cached applicable task cap for an organization and/or developer key.
 * Used when a manual override is set or cleared.
 *
 * @param {string} [orgId]
 * @param {string} [developerKeyId]
 */
export function invalidateOrgCapCache(orgId, developerKeyId = null) {
  if (!orgId) {
    ORG_CAP_CACHE.clear();
    return;
  }
  if (developerKeyId) {
    ORG_CAP_CACHE.delete(`${orgId}:key:${developerKeyId}`);
  } else {
    // Purge all cache entries for this organization
    for (const k of ORG_CAP_CACHE.keys()) {
      if (k === orgId || k.startsWith(`${orgId}:`)) {
        ORG_CAP_CACHE.delete(k);
      }
    }
  }
}

/**
 * Retrieves the applicable task cap for a given organization and optional developer key.
 * Precedence Order:
 * 1. Developer Key Manual Override (developer_keys.manual_task_cap_usd): If set on the key, takes top priority.
 * 2. Organization Manual Override (organizations.manual_task_cap_usd): If set on org, acts as fallback.
 * 3. Percentile-Derived Cap (derived_from_p95 -> percentile_derived): If >= 30 historical tasks in org.
 * 4. Flat Conservative Fallback (flat_default): $25.00 safety cap.
 *
 * @param {string} orgId
 * @param {string|null} [developerKeyId]
 * @returns {Promise<Object>}
 */
export async function getApplicableTaskCap(orgId, developerKeyId = null) {
  const cacheKey = developerKeyId ? `${orgId}:key:${developerKeyId}` : `${orgId}:org`;
  const cached = ORG_CAP_CACHE.get(cacheKey);
  if (cached && cached.cap && Date.now() - cached.timestamp < 5 * 60 * 1000) {
    return cached.cap;
  }
  if (cached && cached.inFlight) {
    return await cached.inFlight;
  }

  const inFlightPromise = (async () => {
    // 1. Check Developer Key Manual Override first (Top Precedence)
    if (developerKeyId) {
      try {
        const keyRes = await query(
          'SELECT manual_task_cap_usd FROM public.developer_keys WHERE id = $1 AND org_id = $2',
          [developerKeyId, orgId]
        );
        const keyCap = keyRes.rows[0]?.manual_task_cap_usd;
        if (keyCap !== null && keyCap !== undefined && Number(keyCap) > 0) {
          const val = Number(Number(keyCap).toFixed(2));
          return {
            strategy: 'dev_key_override',
            proposedCapUsd: val,
            isManualOverride: true,
            scope: 'developer_key',
            developerKeyId,
            justification: `Developer key manual override configured ($${val.toFixed(2)})`
          };
        }
      } catch (err) {
        console.error('[SpendGuard] Error checking developer_keys.manual_task_cap_usd:', err.message);
      }
    }

    // 2. Check Organization Manual Override second (Fallback for all keys in org)
    try {
      const orgRes = await query(
        'SELECT manual_task_cap_usd FROM public.organizations WHERE id = $1',
        [orgId]
      );
      const orgCap = orgRes.rows[0]?.manual_task_cap_usd;
      if (orgCap !== null && orgCap !== undefined && Number(orgCap) > 0) {
        const val = Number(Number(orgCap).toFixed(2));
        return {
          strategy: 'org_override',
          proposedCapUsd: val,
          isManualOverride: true,
          scope: 'organization',
          justification: `Organization manual override configured ($${val.toFixed(2)})`
        };
      }
    } catch (err) {
      console.error('[SpendGuard] Error checking organizations.manual_task_cap_usd:', err.message);
    }

    // 3. Computed default (P95 vs Flat Conservative Fallback)
    try {
      const dist = await calculateHistoricalTaskDistribution(orgId, { boundaryMode: 'conversation_continuity' });
      const computed = deriveDefaultTaskCap(dist);
      return {
        ...computed,
        strategy: computed.strategy === 'derived_from_p95' ? 'percentile_derived' : 'flat_default',
        scope: 'system_computed'
      };
    } catch (err) {
      return {
        strategy: 'flat_default',
        proposedCapUsd: CONSERVATIVE_FLAT_FALLBACK_CAP_USD,
        isThinData: true,
        scope: 'system_fallback',
        justification: 'Error computing task distribution; defaulted to $25.00 safety cap.'
      };
    }
  })();

  ORG_CAP_CACHE.set(cacheKey, { inFlight: inFlightPromise, timestamp: Date.now() });
  const capInfo = await inFlightPromise;
  ORG_CAP_CACHE.set(cacheKey, { cap: capInfo, timestamp: Date.now() });
  return capInfo;
}

/**
 * Computes what the task cap would be strictly from the historical task distribution
 * (ignoring any developer manual overrides).
 *
 * @param {string} orgId
 * @returns {Promise<Object>}
 */
export async function getComputedDefaultCap(orgId) {
  try {
    const dist = await calculateHistoricalTaskDistribution(orgId, { boundaryMode: 'conversation_continuity' });
    const computed = deriveDefaultTaskCap(dist);
    return {
      proposedCapUsd: computed.proposedCapUsd,
      strategy: computed.strategy === 'derived_from_p95' ? 'percentile_derived' : 'flat_default',
      justification: computed.justification
    };
  } catch (err) {
    return {
      proposedCapUsd: CONSERVATIVE_FLAT_FALLBACK_CAP_USD,
      strategy: 'flat_default',
      justification: 'Error computing task distribution; defaulted to $25.00 safety cap.'
    };
  }
}

/**
 * Resolves task identity incrementally for a single incoming live request.
 *
 * Resolution Order:
 * 1. Explicit Header (`X-Task-ID` / `X-Run-ID`): Short-circuits heuristics immediately.
 * 2. Multi-Candidate Session & Prefix Evaluation: Evaluates recent active tasks for (org_id, developer_key_id)
 *    allowing concurrent interleaved conversations from the same developer key without interference.
 * 3. Fallback to fresh task creation.
 *
 * @param {Object} params
 * @returns {Promise<{ taskId: string, resolutionMethod: string, isNewTask: boolean }>}
 */
export async function resolveIncrementalTaskIdentity({
  orgId,
  developerKeyId,
  sessionId,
  headers = {},
  parsedPrompt
}) {
  // 1. Explicit Header Path (short-circuits heuristics)
  const explicitTaskId = headers['x-task-id'] || headers['x-run-id'] || headers['x-saascheck-task-id'];
  if (explicitTaskId && typeof explicitTaskId === 'string' && explicitTaskId.trim().length > 0) {
    return {
      taskId: explicitTaskId.trim(),
      resolutionMethod: 'explicit_header',
      isNewTask: false
    };
  }

  // 2. Primary Fallback Heuristic Path
  const rootUserMsg = extractRootUserMessage(parsedPrompt);
  const rootUserSig = normalizeTextSignature(rootUserMsg);

  // Fetch recent active tasks for this (org_id, developer_key_id) within the last 6 hours.
  // Querying multiple candidates enables multiple simultaneous sessions on the same key without crosstalk.
  let candidateTasks = [];
  try {
    const res = await query(
      `SELECT id, task_id, session_ids, last_session_id, root_user_signature,
              last_messages_hash, last_msg_count, updated_at
       FROM public.task_spend_ledger
       WHERE org_id = $1 AND developer_key_id = $2
         AND updated_at > NOW() - INTERVAL '6 hours'
       ORDER BY updated_at DESC
       LIMIT 10`,
      [orgId, developerKeyId]
    );
    candidateTasks = res.rows;
  } catch (err) {
    console.error('[SpendGuard] Error querying candidate tasks:', err.message);
  }

  const now = Date.now();

  // Candidate Match A: Session-affinity first (if session_id is already assigned to a task)
  if (sessionId) {
    for (const cand of candidateTasks) {
      const isKnownSession = cand.last_session_id === sessionId || 
        (Array.isArray(cand.session_ids) && cand.session_ids.includes(sessionId));

      if (isKnownSession) {
        const timeDiffMs = now - new Date(cand.updated_at).getTime();
        // If message prefix continues, lock in immediately
        if (cand.last_messages_hash && isMessagePrefixMatch(cand.last_messages_hash, cand.last_msg_count, parsedPrompt)) {
          return {
            taskId: cand.task_id,
            resolutionMethod: 'prefix_continuation',
            isNewTask: false
          };
        }
        // Same explicit session within plausible 60-min pause window
        if (timeDiffMs <= 60 * 60 * 1000) {
          return {
            taskId: cand.task_id,
            resolutionMethod: 'same_session',
            isNewTask: false
          };
        }
      }
    }
  }

  // Candidate Match B: Prefix Continuation Across Session Rotations
  for (const cand of candidateTasks) {
    if (cand.last_messages_hash && isMessagePrefixMatch(cand.last_messages_hash, cand.last_msg_count, parsedPrompt)) {
      return {
        taskId: cand.task_id,
        resolutionMethod: 'prefix_continuation',
        isNewTask: false
      };
    }
  }

  // Candidate Match C: Constrained Root-Goal Match (burst <= 5m)
  for (const cand of candidateTasks) {
    const timeDiffMs = now - new Date(cand.updated_at).getTime();
    const isSameRoot = Boolean(rootUserSig && cand.root_user_signature && rootUserSig === cand.root_user_signature);
    if (isSameRoot && timeDiffMs <= 5 * 60 * 1000) {
      return {
        taskId: cand.task_id,
        resolutionMethod: 'root_goal_burst',
        isNewTask: false
      };
    }
  }

  // Candidate Match D: Historical Seed (if ledger is cold, avoid breaking an active in-flight conversation)
  if (candidateTasks.length === 0) {
    try {
      const priorLogRes = await query(
        `SELECT session_id, prompt_text, created_at
         FROM public.prompt_logs
         WHERE org_id = $1 AND developer_key_id = $2
           AND created_at > NOW() - INTERVAL '6 hours'
         ORDER BY created_at DESC LIMIT 1`,
        [orgId, developerKeyId]
      );
      if (priorLogRes.rows.length > 0) {
        const lastLog = priorLogRes.rows[0];
        let priorParsed = null;
        try { priorParsed = JSON.parse(lastLog.prompt_text); } catch (e) {}
        if (Array.isArray(priorParsed) && Array.isArray(parsedPrompt) && isMessagePrefix(priorParsed, parsedPrompt)) {
          const seedTaskId = `task_${(lastLog.session_id || crypto.randomUUID()).slice(0, 12)}`;
          return {
            taskId: seedTaskId,
            resolutionMethod: 'prefix_continuation_historical_seed',
            isNewTask: false
          };
        }
      }
    } catch (e) {}
  }

  // No match -> Generate new distinct task
  const newTaskId = `task_${crypto.randomUUID().slice(0, 12)}`;
  return {
    taskId: newTaskId,
    resolutionMethod: 'new_task',
    isNewTask: true
  };
}

/**
 * Pre-call Atomic Reservation:
 * Performs server-side atomic check-and-increment via PostgreSQL ON CONFLICT ... DO UPDATE.
 * Prevents concurrency race conditions without external Redis.
 *
 * @param {Object} params
 * @returns {Promise<Object>}
 */
export async function reserveTaskSpendAsync({
  orgId,
  developerKeyId,
  taskId,
  sessionId,
  reservationCost,
  parsedPrompt
}) {
  const rootUserMsg = extractRootUserMessage(parsedPrompt);
  const rootUserSig = normalizeTextSignature(rootUserMsg);
  const { hash: messagesHash, count: msgCount } = computeMessagesSignature(parsedPrompt);
  const safeReservation = Number(reservationCost) || 0.000000;

  const capInfo = await getApplicableTaskCap(orgId, developerKeyId);
  const applicableCapUsd = capInfo.proposedCapUsd;
  const capSource = capInfo.strategy;

  const upsertRes = await query(
    `INSERT INTO public.task_spend_ledger (
      org_id, task_id, developer_key_id, session_ids, last_session_id,
      root_user_signature, last_messages_hash, last_msg_count,
      reserved_cost_usd, settled_cost_usd, request_count, updated_at,
      applicable_cap_usd, cap_source
    ) VALUES (
      $1, $2, $3, ARRAY[$4::text], $4,
      $5, $6, $7,
      $8, 0.000000, 1, NOW(),
      $9, $10
    )
    ON CONFLICT (org_id, task_id) DO UPDATE SET
      reserved_cost_usd = task_spend_ledger.reserved_cost_usd + EXCLUDED.reserved_cost_usd,
      request_count = task_spend_ledger.request_count + 1,
      last_session_id = EXCLUDED.last_session_id,
      session_ids = CASE 
        WHEN EXCLUDED.last_session_id = ANY(task_spend_ledger.session_ids) THEN task_spend_ledger.session_ids
        ELSE array_append(task_spend_ledger.session_ids, EXCLUDED.last_session_id)
      END,
      root_user_signature = COALESCE(task_spend_ledger.root_user_signature, EXCLUDED.root_user_signature),
      last_messages_hash = CASE 
        WHEN EXCLUDED.last_msg_count >= task_spend_ledger.last_msg_count THEN EXCLUDED.last_messages_hash
        ELSE task_spend_ledger.last_messages_hash
      END,
      last_msg_count = GREATEST(task_spend_ledger.last_msg_count, EXCLUDED.last_msg_count),
      applicable_cap_usd = EXCLUDED.applicable_cap_usd,
      cap_source = EXCLUDED.cap_source,
      updated_at = NOW()
    RETURNING (task_spend_ledger.reserved_cost_usd + task_spend_ledger.settled_cost_usd) AS total_exposure_usd,
              task_spend_ledger.reserved_cost_usd,
              task_spend_ledger.settled_cost_usd,
              task_spend_ledger.request_count,
              task_spend_ledger.applicable_cap_usd,
              task_spend_ledger.cap_source`,
    [
      orgId,
      taskId,
      developerKeyId,
      sessionId || 'default_session',
      rootUserSig || '',
      messagesHash,
      msgCount,
      safeReservation,
      applicableCapUsd,
      capSource
    ]
  );

  const row = upsertRes.rows[0];
  const totalExposureUsd = Number(row.total_exposure_usd);
  const reservedCostUsd = Number(row.reserved_cost_usd);
  const settledCostUsd = Number(row.settled_cost_usd);
  const requestCount = Number(row.request_count);

  const wouldBlock = totalExposureUsd > applicableCapUsd;
  const blockReason = wouldBlock 
    ? `Total exposure $${totalExposureUsd.toFixed(4)} exceeds task cap $${applicableCapUsd.toFixed(2)}` 
    : null;

  return {
    taskId,
    reservationCost: safeReservation,
    totalExposureUsd,
    reservedCostUsd,
    settledCostUsd,
    requestCount,
    applicableCapUsd,
    capSource,
    wouldBlock,
    blockReason
  };
}

/**
 * Post-call Settlement & Shadow Logging:
 * Releases reservation, commits actual cost, and logs out-of-band audit row.
 *
 * @param {Object} params
 * @returns {Promise<Object>}
 */
export async function settleTaskSpendAsync({
  orgId,
  developerKeyId,
  sessionId,
  taskId,
  reservationCost,
  actualCost,
  promptLogId,
  resolutionMethod,
  applicableCapUsd,
  capSource,
  wouldBlock,
  blockReason
}) {
  const safeReservation = Number(reservationCost) || 0.000000;
  const safeActualCost = Number(actualCost) || 0.000000;

  const capUsd = Number(applicableCapUsd) || CONSERVATIVE_FLAT_FALLBACK_CAP_USD;
  const effectiveCapSource = capSource || 'flat_default';

  const settleRes = await query(
    `UPDATE public.task_spend_ledger
     SET reserved_cost_usd = GREATEST(0, reserved_cost_usd - $3),
         settled_cost_usd = settled_cost_usd + $4,
         applicable_cap_usd = COALESCE($5, applicable_cap_usd),
         cap_source = COALESCE($6, cap_source),
         updated_at = NOW()
     WHERE org_id = $1 AND task_id = $2
     RETURNING (reserved_cost_usd + settled_cost_usd) AS running_task_spend_usd,
               reserved_cost_usd, settled_cost_usd, root_user_signature,
               applicable_cap_usd, cap_source`,
    [orgId, taskId, safeReservation, safeActualCost, capUsd, effectiveCapSource]
  );

  const row = settleRes.rows[0];
  const runningSpend = row ? Number(row.running_task_spend_usd) : safeActualCost;
  const isOverCap = Boolean(wouldBlock || runningSpend > capUsd);
  const effectiveReason = blockReason || (isOverCap ? `Running spend $${runningSpend.toFixed(4)} crossed cap $${capUsd.toFixed(2)}` : null);

  await query(
    `INSERT INTO public.shadow_spend_guard_log (
      org_id, developer_key_id, session_id, prompt_log_id, task_id,
      resolution_method, reserved_cost_usd, settled_cost_usd,
      running_task_spend_usd, applicable_cap_usd, cap_source,
      would_block, block_reason, created_at
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8,
      $9, $10, $11,
      $12, $13, NOW()
    )`,
    [
      orgId,
      developerKeyId,
      sessionId,
      promptLogId,
      taskId,
      resolutionMethod || 'heuristic',
      safeReservation,
      safeActualCost,
      runningSpend,
      capUsd,
      capSource || 'flat_fallback',
      isOverCap,
      effectiveReason
    ]
  );

  // Trigger out-of-band email and audit notification if task crossed its cap
  let alertDispatchPromise = null;
  if (isOverCap) {
    alertDispatchPromise = triggerTaskSpendAlertAsync({
      orgId,
      developerKeyId,
      taskId,
      currentSpend: runningSpend,
      applicableCap: capUsd,
      capSource: capSource || 'flat_fallback',
      rootGoal: row?.root_user_signature || ''
    });
  }

  return {
    taskId,
    runningTaskSpendUsd: runningSpend,
    reservedCostUsd: row?.reserved_cost_usd,
    settledCostUsd: row?.settled_cost_usd,
    wouldBlock: isOverCap,
    blockReason: effectiveReason,
    alertDispatchPromise
  };
}

/**
 * Releases an un-settled reservation when a request errors out or client aborts prematurely.
 *
 * @param {Object} params
 */
export async function releaseAbandonedReservationAsync({ orgId, taskId, reservationCost }) {
  if (!orgId || !taskId || !reservationCost) return;
  try {
    await query(
      `UPDATE public.task_spend_ledger
       SET reserved_cost_usd = GREATEST(0, reserved_cost_usd - $3),
           updated_at = NOW()
       WHERE org_id = $1 AND task_id = $2`,
      [orgId, taskId, Number(reservationCost) || 0]
    );
  } catch (err) {
    console.error('[SpendGuard] Error releasing reservation:', err.message);
  }
}

/**
 * Background TTL sweeper to clean orphaned reservations from hard crashes or dropped connections.
 *
 * @param {number} [ttlMinutes=15]
 */
export async function cleanStaleReservationsAsync(ttlMinutes = 15) {
  try {
    const res = await query(
      `UPDATE public.task_spend_ledger
       SET reserved_cost_usd = 0.000000,
           updated_at = NOW()
       WHERE reserved_cost_usd > 0
         AND updated_at < NOW() - ($1 || ' minutes')::interval
       RETURNING task_id, reserved_cost_usd`,
      [ttlMinutes]
    );
    return res.rows;
  } catch (err) {
    console.error('[SpendGuard] Error cleaning stale reservations:', err.message);
    return [];
  }
}

