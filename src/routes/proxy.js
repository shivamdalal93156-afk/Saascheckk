import express from 'express';
import { Readable } from 'stream';
import { query, pool } from '../config/db.js';
import { encrypt, decrypt } from '../config/encrypt.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import crypto from 'crypto';
import { extractLatestUserMessage } from '../services/loopDetector.js';
import { 
  getCachedData, 
  setCachedData, 
  invalidateOrgCache,
  getDevKeyAuthCached,
  setDevKeyAuthCached,
  invalidateDevKeyCache,
  getOrgBudgetBlockedCached,
  setOrgBudgetBlockedCached,
  invalidateOrgBudgetCache,
  getSessionUsageWithTimeout,
  setSessionUsageCached
} from '../utils/backendCache.js';
import { generateManualStuckResolution } from '../services/suggestionGenerator.js';
import { getCachedModelCatalog } from '../services/modelCatalogService.js';
import { resolveModelRouting, logRoutingDecisionAsync, logShadowRoutingAsync, detectInitialRefusalOrFailure, validatePostStreamOutput, getProviderForModel, modelSupportsReasoning } from '../services/modelRoutingService.js';
import { 
  getOptimizedReasoningEffort, 
  applyOptimizedReasoningToPayload,
  isCanaryReasoningEligible,
  registerCanaryEvent,
  checkCanaryQualityFeedback,
  logShadowReasoningEffortAsync 
} from '../services/reasoningEffortOptimizer.js';
import { fetchModelRoutingSummary, redactSecrets } from '../services/weeklyDigestService.js';
import { getModelRates } from '../services/modelPricingService.js';
import { isBatchSupportedProvider, createBatchJobRecord, getBatchJobStatus, pollBatchJobsAndEnforceSla } from '../services/batchApiService.js';
import { calculateTotalSaved } from '../services/wasteLedgerService.js';
import {
  extractCanonicalReasoning,
  anthropicRequestToHub,
  hubRequestToAnthropic,
  geminiRequestToHub,
  hubRequestToGemini,
  anthropicResponseToHub,
  hubResponseToAnthropic,
  geminiResponseToHub,
  hubResponseToGemini,
  AnthropicToHubSseTransform,
  GeminiToHubSseTransform,
  HubToAnthropicSseTransform,
  HubToGeminiSseTransform
} from '../services/schemaTranslationService.js';
import {
  computeBreakpoints,
  applyBreakpoints,
  isWorkspaceOptimizerEligible,
  logCacheBreakpointTelemetry
} from '../services/cacheBreakpointOptimizer.js';
import {
  reconstructDiffContext,
  isDiffOptimizerEligible,
  logDiffContextTelemetry
} from '../services/diffContextService.js';
import {
  compactSessionContext,
  isCompactionEligible,
  logContextCompactionTelemetry
} from '../services/contextCompactionService.js';
import { isCacheEligible } from '../services/cacheEligibilityService.js';
import {
  checkExactCache,
  checkSemanticCache,
  writeExactCache,
  writeSemanticCache
} from '../services/exactCacheService.js';
import { emitCachedResponse } from '../services/cacheStreamEmitter.js';
import { checkOrgRateLimit, recordActualTokenUsage } from '../middleware/rateLimiter.js';
import { classifyComplexityHeuristic, classifyTaskCategory } from '../services/taskClassifier.js';
import { triggerEmployeeBudgetAlertAsync, triggerOrgBudgetAlertAsync } from '../services/budgetAlertEmailService.js';

const router = express.Router();

/**
 * Evaluates response cache (Exact & 0.83 Static Semantic) for proxy requests.
 * Evaluates workspace.cache_eligible eval-gate and cache eligibility rules first.
 */
export async function tryServeFromResponseCache(req, res, { orgId, model, provider, category }) {
  try {
    const wsRes = await query(
      'SELECT cache_eligible FROM public.organizations WHERE id = $1',
      [orgId]
    );

    const isWsEligible = wsRes.rows[0]?.cache_eligible === true;
    if (!isWsEligible) {
      return { hit: false, isEligible: false };
    }

    const eligCheck = await isCacheEligible({
      workspaceId: orgId,
      requestBody: req.body,
      cacheEligibleOverride: isWsEligible
    });

    if (!eligCheck.eligible) {
      console.log(`[Response Cache Ineligible] Workspace ${orgId}: ${eligCheck.reason}`);
      return { hit: false, isEligible: false, reason: eligCheck.reason };
    }

    // Tier 1: Check Exact Match Cache
    let cachedRow = await checkExactCache(orgId, req.body);
    let cacheHitType = null;
    let semSimilarityScore = null;

    if (cachedRow) {
      cacheHitType = 'exact';
    } else {
      // Tier 2: Check Semantic Match Cache (Static 0.83 Threshold, LLM Judge Bypassed)
      const systemMsg = (req.body?.messages || []).find(m => m.role === 'system');
      const systemPromptText = systemMsg ? (typeof systemMsg.content === 'string' ? systemMsg.content : JSON.stringify(systemMsg.content)) : '';
      const systemPromptHash = crypto.createHash('sha256').update(systemPromptText).digest('hex');

      const userMsg = (req.body?.messages || []).slice().reverse().find(m => m.role === 'user');
      const userQueryText = userMsg ? (typeof userMsg.content === 'string' ? userMsg.content : JSON.stringify(userMsg.content)) : '';

      const semResult = await checkSemanticCache(orgId, systemPromptHash, userQueryText, 0.83);
      if (semResult && semResult.row) {
        cachedRow = semResult.row;
        cacheHitType = 'semantic';
        semSimilarityScore = semResult.similarityScore;
      }
    }

    if (cachedRow) {
      const fullCost = calculateCost(
        model || cachedRow.model || 'gpt-4o',
        cachedRow.token_count_saved || 50,
        cachedRow.token_count_saved || 50,
        0, 0,
        provider || 'openai'
      );

      const embeddingCost = 0.0;
      const lookupCost = 0.0;
      const savedCostUsd = Math.max(0, fullCost - (embeddingCost + lookupCost));

      console.log(`[Response Cache HIT] Type: ${cacheHitType.toUpperCase()} MATCH | Workspace: ${orgId} | Saved Cost: $${savedCostUsd.toFixed(6)} | Saved Tokens: ${cachedRow.token_count_saved}${semSimilarityScore ? ` | Similarity: ${semSimilarityScore.toFixed(4)}` : ''}`);

      res.set('x-saascheck-cache-hit', cacheHitType);
      if (semSimilarityScore !== null) {
        res.set('x-saascheck-cache-similarity', String(semSimilarityScore.toFixed(4)));
      }
      res.set('x-saascheck-cache-saved-usd', String(savedCostUsd));
      res.set('x-saascheck-cache-saved-tokens', String(cachedRow.token_count_saved));

      await emitCachedResponse(res, cachedRow, { stream: Boolean(req.body.stream) });
      return { hit: true, isEligible: true, cacheHitType, savedCostUsd, savedTokens: cachedRow.token_count_saved };
    }

    return { hit: false, isEligible: true };
  } catch (err) {
    console.warn(`[Response Cache Fail-Open] Workspace ${orgId}: ${err.message}`);
    return { hit: false, isEligible: false };
  }
}

/**
 * Stores successful proxy completions into exact & semantic response_cache (fail-open async write).
 */
export async function saveCompletionToResponseCache(orgId, reqBody, responseData, totalTokens) {
  console.log(`[Response Cache Save Initiated] Workspace: ${orgId}`);
  if (!orgId || !reqBody || !responseData) {
    console.warn(`[Response Cache Save Skipped] Missing parameters: orgId=${Boolean(orgId)}, reqBody=${Boolean(reqBody)}, responseData=${Boolean(responseData)}`);
    return;
  }
  (async () => {
    try {
      const row1 = await writeExactCache(orgId, reqBody, responseData, totalTokens);
      console.log(`[Response Cache Saved Exact] Workspace ${orgId} Row ID: ${row1?.id || 'null'}`);
      const row2 = await writeSemanticCache(orgId, reqBody, responseData, totalTokens);
      console.log(`[Response Cache Saved Semantic] Workspace ${orgId} Row ID: ${row2?.id || 'null'}`);
    } catch (err) {
      console.warn(`[Response Cache Async Write Fail-Open] Workspace ${orgId}: ${err.message}`);
    }
  })();
}

// Helper to calculate exact invoice token cost accounting for provider prompt caching
export function calculateCost(
  model, 
  inputTokens, 
  outputTokens, 
  cacheReadTokens = 0, 
  cacheCreationTokens = 0, 
  provider = 'openai', 
  cacheTtl = '5m',
  cache1hTokens = 0
) {
  const { inputRate, outputRate, cacheReadRate, cacheCreateRate, cacheCreateRate5m, cacheCreateRate1h } = getModelRates(model, provider, Date.now(), cacheTtl);
  const prov = (provider || '').toLowerCase();

  // Calculate uncached base prompt tokens
  // Anthropic's input_tokens response field already excludes cached tokens, while OpenAI includes them.
  const isAnthropic = prov === 'anthropic';
  const totalRawInputTokens = Number(inputTokens) || 0;
  const totalRawOutputTokens = Number(outputTokens) || 0;
  const readTokens = Number(cacheReadTokens) || 0;

  // Separate 5m and 1h cache creation tokens
  let tokens5m = 0;
  let tokens1h = 0;

  if (typeof cacheCreationTokens === 'object' && cacheCreationTokens !== null) {
    tokens5m = Number(
      cacheCreationTokens.ephemeral_5m_input_tokens ?? 
      cacheCreationTokens.cache5mTokens ?? 
      cacheCreationTokens['5m'] ?? 
      0
    ) || 0;
    tokens1h = Number(
      cacheCreationTokens.ephemeral_1h_input_tokens ?? 
      cacheCreationTokens.cache1hTokens ?? 
      cacheCreationTokens['1h'] ?? 
      0
    ) || 0;
  } else {
    const rawTokens = Number(cacheCreationTokens) || 0;
    const extra1h = Number(cache1hTokens) || 0;
    if (extra1h > 0) {
      tokens5m = rawTokens;
      tokens1h = extra1h;
    } else if (String(cacheTtl).toLowerCase() === '1h') {
      tokens1h = rawTokens;
      tokens5m = 0;
    } else {
      tokens5m = rawTokens;
      tokens1h = 0;
    }
  }

  const baseInputTokens = isAnthropic 
    ? totalRawInputTokens 
    : Math.max(0, totalRawInputTokens - readTokens);

  const rate5m = cacheCreateRate5m != null ? cacheCreateRate5m : (cacheCreateRate ?? inputRate * 1.25);
  const rate1h = cacheCreateRate1h != null ? cacheCreateRate1h : (isAnthropic ? inputRate * 2.0 : rate5m);

  const cost = (baseInputTokens * inputRate) +
               (totalRawOutputTokens * outputRate) +
               (readTokens * cacheReadRate) +
               (tokens5m * rate5m) +
               (tokens1h * rate1h);

  return Number(cost.toFixed(8));
}

/**
 * Detects if a request enables extended reasoning/thinking mode on a non-complex prompt.
 * Pre-forward WARNING ONLY — Never blocks, never modifies request payload.
 */
export function detectThinkingModeOverhead(reqBody, promptText) {
  if (!reqBody) return { isOverhead: false, reason: '' };

  const modelLower = (reqBody.model || '').toLowerCase();
  const reasoningEffort = reqBody.reasoning_effort || reqBody.reasoningEffort;
  const thinkingParam = reqBody.thinking || reqBody.thinking_config || reqBody.thinkingConfig;
  const isReasoningParamEnabled =
    (thinkingParam && (thinkingParam.type === 'enabled' || thinkingParam.thinking_budget > 0 || thinkingParam === true)) ||
    (reasoningEffort && typeof reasoningEffort === 'string') ||
    reqBody.reasoning === true ||
    reqBody.thinking_budget > 0 ||
    modelLower.includes('reasoner') ||
    modelLower.includes('r1') ||
    modelLower.includes('k3') ||
    modelLower.startsWith('o1') ||
    modelLower.startsWith('o3');

  if (!isReasoningParamEnabled) {
    return { isOverhead: false, reason: '' };
  }

  const text = (promptText || '').trim();
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const hasCode = text.includes('```') || /function|const |class |import |def |return /i.test(text);
  const hasErrorTrace = /Error:|Exception|traceback|at line|npm ERR!/i.test(text);

  if (wordCount < 50 && !hasCode && !hasErrorTrace) {
    return {
      isOverhead: true,
      reason: `Reasoning mode enabled on short non-technical prompt (${wordCount} words). Flagged for review.`
    };
  }

  return { isOverhead: false, reason: '' };
}

// POST /api/proxy-routes - Provision a new proxy route (Admin Only)
router.post('/proxy-routes', requireAuth, requireAdmin, async (req, res) => {
  const { label, upstream_base_url, upstream_api_key, compatibility_mode } = req.body;
  const org_id = req.user.orgId;

  if (!label || typeof label !== 'string' || label.trim() === '') {
    return res.status(400).json({ error: 'label is required.' });
  }
  if (!upstream_base_url || typeof upstream_base_url !== 'string' || upstream_base_url.trim() === '') {
    return res.status(400).json({ error: 'upstream_base_url is required.' });
  }
  if (!upstream_api_key || typeof upstream_api_key !== 'string' || upstream_api_key.trim() === '') {
    return res.status(400).json({ error: 'upstream_api_key is required.' });
  }
  if (!compatibility_mode || !['openai-compatible', 'anthropic-compatible', 'gemini-compatible'].includes(compatibility_mode)) {
    return res.status(400).json({ error: 'compatibility_mode must be "openai-compatible", "anthropic-compatible", or "gemini-compatible".' });
  }

  try {
    const encryptedKey = encrypt(upstream_api_key.trim());
    const routeRes = await query(
      `INSERT INTO proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, label, upstream_base_url, compatibility_mode, created_at`,
      [org_id, label.trim(), upstream_base_url.trim(), encryptedKey, compatibility_mode]
    );
    invalidateOrgCache(org_id);
    return res.status(201).json({ proxy_route: routeRes.rows[0] });
  } catch (err) {
    console.error('[Proxy Route Provisioning Error]:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/loop-resolutions/summary - Aggregated loop resolution metrics (Admin Only)
router.get('/loop-resolutions/summary', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const summaryRes = await query(
      `SELECT 
         COALESCE(SUM(wl.loop_waste_usd), 0.0)::numeric as estimated_cost_saved_total,
         COALESCE(SUM(wl.loop_waste_tokens), 0)::integer as estimated_tokens_saved_total,
         COUNT(*) FILTER (WHERE lr.status = 'pending')::integer as active_loops_count
       FROM public.loop_resolutions lr
       LEFT JOIN public.waste_ledger wl ON lr.session_id = wl.session_id AND lr.org_id = wl.org_id
       WHERE lr.org_id = $1 AND lr.status != 'dismissed'`,
      [org_id]
    );

    return res.json(summaryRes.rows[0]);
  } catch (err) {
    console.error('Error fetching loop resolutions summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/proxy-routes - List proxy routes for organization (Admin Only)
router.get('/proxy-routes', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const routesRes = await query(
      `SELECT pr.id, pr.label, pr.compatibility_mode, pr.upstream_base_url, pr.created_at,
              COUNT(dk.id)::integer as developer_keys_count
       FROM proxy_routes pr
       LEFT JOIN developer_keys dk ON pr.id = dk.proxy_route_id
       WHERE pr.org_id = $1
       GROUP BY pr.id
       ORDER BY pr.created_at DESC`,
      [org_id]
    );

    return res.json(routesRes.rows);
  } catch (err) {
    console.error('Error listing proxy routes:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/proxy-routes/:id - Edit proxy route (Admin Only)
router.patch('/proxy-routes/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { label, upstream_base_url, upstream_api_key } = req.body;

  try {
    const routeCheck = await query('SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (routeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Proxy route not found.' });
    }

    let updateQuery = `UPDATE proxy_routes SET `;
    const queryParams = [];
    const setClauses = [];

    if (label !== undefined && typeof label === 'string' && label.trim() !== '') {
      queryParams.push(label.trim());
      setClauses.push(`label = $${queryParams.length}`);
    }

    if (upstream_base_url !== undefined && typeof upstream_base_url === 'string' && upstream_base_url.trim() !== '') {
      queryParams.push(upstream_base_url.trim());
      setClauses.push(`upstream_base_url = $${queryParams.length}`);
    }

    if (upstream_api_key !== undefined && typeof upstream_api_key === 'string' && upstream_api_key.trim() !== '') {
      const encryptedKey = encrypt(upstream_api_key.trim());
      queryParams.push(encryptedKey);
      setClauses.push(`encrypted_upstream_api_key = $${queryParams.length}`);
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'No valid fields provided for update.' });
    }

    queryParams.push(id, org_id);
    updateQuery += setClauses.join(', ') + ` WHERE id = $${queryParams.length - 1} AND org_id = $${queryParams.length} RETURNING id, label, compatibility_mode, upstream_base_url, created_at`;

    const updateRes = await query(updateQuery, queryParams);
    invalidateOrgCache(org_id);
    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating proxy route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/proxy-routes/:id - Delete proxy route (Admin Only)
router.delete('/proxy-routes/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const routeCheck = await query('SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (routeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Proxy route not found.' });
    }

    const keysCheck = await query('SELECT COUNT(*)::integer as key_count FROM developer_keys WHERE proxy_route_id = $1', [id]);
    if (keysCheck.rows[0].key_count > 0) {
      return res.status(400).json({
        error: 'Cannot delete route while developer keys are still linked to it. Reassign or remove those keys first.'
      });
    }

    await query('DELETE FROM proxy_routes WHERE id = $1 AND org_id = $2', [id, org_id]);
    invalidateOrgCache(org_id);
    return res.json({ message: 'Proxy route deleted successfully.' });
  } catch (err) {
    console.error('Error deleting proxy route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/developer-keys - List developer keys for organization (Admin Only)
router.get('/developer-keys', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  try {
    const keysRes = await query(
      `SELECT dk.id, u.email as developer_email, dk.api_key, dk.key_label, dk.status, dk.revoked_at, dk.revoked_by, dk.created_at, dk.proxy_route_id,
              pr.label as proxy_route_label
       FROM developer_keys dk
       JOIN auth.users u ON dk.user_id = u.id
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.org_id = $1
       ORDER BY dk.created_at DESC`,
      [org_id]
    );

    const maskedKeys = keysRes.rows.map(row => {
      const key = row.api_key;
      let maskedKey = 'sk-sc-dev-xxxx...';
      if (key && key.length > 15) {
        maskedKey = key.slice(0, 14) + 'xxxx...' + key.slice(-4);
      }
      return { ...row, api_key: maskedKey, status: row.status || 'active' };
    });

    return res.json(maskedKeys);
  } catch (err) {
    console.error('Error listing developer keys:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/developer-keys/:id/reassign - Reassign key to a different proxy route (Admin Only)
router.patch('/developer-keys/:id/reassign', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { proxy_route_id } = req.body;

  if (!proxy_route_id) {
    return res.status(400).json({ error: 'proxy_route_id is required.' });
  }

  try {
    const keyCheck = await query('SELECT id FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    const routeCheck = await query('SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2', [proxy_route_id, org_id]);
    if (routeCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid proxy_route_id for this organization.' });
    }

    const reassignRes = await query(
      `UPDATE developer_keys
       SET proxy_route_id = $1
       WHERE id = $2 AND org_id = $3
       RETURNING id, user_id, proxy_route_id`,
      [proxy_route_id, id, org_id]
    );

    invalidateOrgCache(org_id);
    return res.json(reassignRes.rows[0]);
  } catch (err) {
    console.error('Error reassigning developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer-keys - Create developer key (Admin Only)
router.post('/developer-keys', requireAuth, requireAdmin, async (req, res) => {
  const { user_id, proxy_route_id } = req.body;
  const org_id = req.user.orgId;

  if (!user_id) {
    return res.status(400).json({ error: 'user_id is required.' });
  }
  if (!proxy_route_id) {
    return res.status(400).json({ error: 'proxy_route_id is required.' });
  }

  try {
    const routeCheck = await query('SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2', [proxy_route_id, org_id]);
    if (routeCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid proxy_route_id for this organization.' });
    }

    const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');
    const devKeyRes = await query(
      `INSERT INTO developer_keys (org_id, user_id, api_key, proxy_route_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, user_id, api_key, created_at, proxy_route_id`,
      [org_id, user_id, virtualKey, proxy_route_id]
    );

    await query(
      `INSERT INTO public.model_routing_preferences (org_id, developer_key_id, enabled)
       VALUES ($1, $2, true)`,
      [org_id, devKeyRes.rows[0].id]
    );

    invalidateOrgCache(org_id);
    return res.status(201).json(devKeyRes.rows[0]);
  } catch (err) {
    console.error('Error creating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer-keys/:id/rotate - Rotate developer key (Admin Only)
router.post('/developer-keys/:id/rotate', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const keyCheck = await query('SELECT id FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');
    const rotateRes = await query(
      `UPDATE developer_keys
       SET api_key = $1
       WHERE id = $2 AND org_id = $3
       RETURNING id, user_id, api_key, created_at, proxy_route_id`,
      [virtualKey, id, org_id]
    );

    invalidateOrgCache(org_id);
    return res.json(rotateRes.rows[0]);
  } catch (err) {
    console.error('Error rotating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer-keys/:id/revoke - Soft-revoke developer key (Admin Only)
router.post('/developer-keys/:id/revoke', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const adminUserId = req.user.userId;

  try {
    const keyCheck = await query('SELECT id, api_key, status FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    const devKey = keyCheck.rows[0];
    if (devKey.status === 'revoked') {
      return res.status(400).json({ error: 'Developer API key is already revoked.' });
    }

    const revokeRes = await query(
      `UPDATE developer_keys
       SET status = 'revoked', revoked_at = NOW(), revoked_by = $1
       WHERE id = $2 AND org_id = $3
       RETURNING id, key_label, api_key, status, revoked_at, revoked_by`,
      [adminUserId, id, org_id]
    );

    invalidateDevKeyCache(devKey.api_key);
    invalidateOrgCache(org_id);

    const updated = revokeRes.rows[0];
    return res.json({
      message: 'Developer API key has been revoked successfully.',
      key: {
        ...updated,
        api_key: updated.api_key.slice(0, 14) + 'xxxx...' + updated.api_key.slice(-4)
      }
    });
  } catch (err) {
    console.error('Error revoking developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer-keys/:id/reactivate - Reactivate a revoked developer key (Admin Only)
router.post('/developer-keys/:id/reactivate', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const keyCheck = await query('SELECT id, api_key, status FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    const devKey = keyCheck.rows[0];
    if (devKey.status === 'active') {
      return res.status(400).json({ error: 'Developer API key is already active.' });
    }

    const reactivateRes = await query(
      `UPDATE developer_keys
       SET status = 'active', revoked_at = NULL, revoked_by = NULL
       WHERE id = $1 AND org_id = $2
       RETURNING id, key_label, api_key, status`,
      [id, org_id]
    );

    invalidateDevKeyCache(devKey.api_key);
    invalidateOrgCache(org_id);

    const updated = reactivateRes.rows[0];
    return res.json({
      message: 'Developer API key has been reactivated successfully.',
      key: {
        ...updated,
        api_key: updated.api_key.slice(0, 14) + 'xxxx...' + updated.api_key.slice(-4)
      }
    });
  } catch (err) {
    console.error('Error reactivating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/developer-keys/:id - Soft-revoke developer key (Admin Only)
router.delete('/developer-keys/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const adminUserId = req.user.userId;

  try {
    const keyCheck = await query('SELECT id, api_key, status FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    const devKey = keyCheck.rows[0];
    await query(
      `UPDATE developer_keys
       SET status = 'revoked', revoked_at = NOW(), revoked_by = $1
       WHERE id = $2 AND org_id = $3`,
      [adminUserId, id, org_id]
    );
    invalidateDevKeyCache(devKey.api_key);
    invalidateOrgCache(org_id);
    return res.json({ message: 'Developer key revoked successfully.' });
  } catch (err) {
    console.error('Error revoking developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/teams - Create team (Admin Only)
router.post('/teams', requireAuth, requireAdmin, async (req, res) => {
  const { name } = req.body;
  const org_id = req.user.orgId;

  if (!name || typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'Team name is required.' });
  }

  try {
    const teamRes = await query(
      `INSERT INTO teams (org_id, name)
       VALUES ($1, $2)
       RETURNING id, org_id, name, created_at`,
      [org_id, name.trim()]
    );
    invalidateOrgCache(org_id);
    return res.status(201).json(teamRes.rows[0]);
  } catch (err) {
    console.error('Error creating team:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/teams - Teams overview (Admin Only)
router.get('/teams', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const teamsRes = await query(
      `SELECT t.id as team_id, t.name as team_name, t.created_at,
              COUNT(DISTINCT dk.id)::integer as member_count
       FROM teams t
       LEFT JOIN developer_keys dk ON t.id = dk.team_id
       WHERE t.org_id = $1
       GROUP BY t.id, t.name, t.created_at
       ORDER BY t.name ASC`,
      [org_id]
    );

    return res.json(teamsRes.rows);
  } catch (err) {
    console.error('Error listing teams:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/teams/:id/members - Team members directory (Admin Only)
router.get('/teams/:id/members', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const membersRes = await query(
      `SELECT dk.id as developer_key_id, u.email as developer_email, dk.api_key,
              pr.label as proxy_route_label
       FROM developer_keys dk
       JOIN auth.users u ON dk.user_id = u.id
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.team_id = $1 AND dk.org_id = $2`,
      [id, org_id]
    );

    return res.json({ team_id: id, members: membersRes.rows });
  } catch (err) {
    console.error('Error fetching team members:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/team-routes - Assign route to team (Admin Only)
router.post('/team-routes', requireAuth, requireAdmin, async (req, res) => {
  const { team_id, proxy_route_id } = req.body;

  if (!team_id || !proxy_route_id) {
    return res.status(400).json({ error: 'team_id and proxy_route_id are required.' });
  }

  try {
    await query(
      `INSERT INTO team_routes (team_id, proxy_route_id)
       VALUES ($1, $2)
       ON CONFLICT (team_id, proxy_route_id) DO NOTHING`,
      [team_id, proxy_route_id]
    );
    invalidateOrgCache(req.user.orgId);
    return res.status(201).json({ message: 'Route assigned to team.' });
  } catch (err) {
    console.error('Error assigning team route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/team-routes - Unassign route from team (Admin Only)
router.delete('/team-routes', requireAuth, requireAdmin, async (req, res) => {
  const { team_id, proxy_route_id } = req.body;

  if (!team_id || !proxy_route_id) {
    return res.status(400).json({ error: 'team_id and proxy_route_id are required.' });
  }

  try {
    await query(
      `DELETE FROM team_routes WHERE team_id = $1 AND proxy_route_id = $2`,
      [team_id, proxy_route_id]
    );
    invalidateOrgCache(req.user.orgId);
    return res.json({ message: 'Route unassigned from team.' });
  } catch (err) {
    console.error('Error unassigning team route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/team-usage-summary - Usage metrics aggregated per key (Admin Only)
router.get('/team-usage-summary', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const summaryRes = await query(
      `SELECT dk.id as developer_key_id, u.email as developer_email,
              COALESCE(SUM(pl.input_tokens + pl.output_tokens), 0)::bigint as tokens_used
       FROM developer_keys dk
       JOIN auth.users u ON dk.user_id = u.id
       LEFT JOIN prompt_logs pl ON dk.id = pl.developer_key_id
       WHERE dk.org_id = $1
       GROUP BY dk.id, u.email`,
      [org_id]
    );

    return res.json(summaryRes.rows);
  } catch (err) {
    console.error('Error fetching team usage summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/loop-resolutions - List loop resolutions (Admin Only) - Disabled/Paused
router.get('/loop-resolutions', requireAuth, requireAdmin, async (req, res) => {
  return res.json([]);
});

// PATCH /api/loop-resolutions/:id - Dismiss loop resolution (Admin Only)
router.patch('/loop-resolutions/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { status } = req.body;

  if (status !== 'dismissed') {
    return res.status(400).json({ error: 'Invalid status update. Only "dismissed" is allowed.' });
  }

  try {
    const updateRes = await query(
      `UPDATE loop_resolutions SET status = $1 WHERE id = $2 AND org_id = $3 RETURNING id, status`,
      [status, id, org_id]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'Loop resolution not found.' });
    }

    invalidateOrgCache(org_id);
    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating loop resolution status:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/org-settings/budget-threshold - Fetch budget threshold (Admin Only)
router.get('/org-settings/budget-threshold', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  try {
    const orgRes = await query('SELECT budget_threshold_usd::numeric as budget_threshold_usd, enforcement_mode FROM organizations WHERE id = $1', [org_id]);
    if (orgRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }
    return res.json(orgRes.rows[0]);
  } catch (err) {
    console.error('Error fetching budget threshold:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/org-settings/budget-threshold - Update budget threshold (Admin Only)
router.post('/org-settings/budget-threshold', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  const { budget_threshold_usd, enforcement_mode } = req.body;

  if (budget_threshold_usd === undefined || isNaN(parseFloat(budget_threshold_usd))) {
    return res.status(400).json({ error: 'budget_threshold_usd is required and must be a number.' });
  }
  if (enforcement_mode !== undefined && !['alert_only', 'block'].includes(enforcement_mode)) {
    return res.status(400).json({ error: 'enforcement_mode must be either "alert_only" or "block".' });
  }

  try {
    const updateRes = await query(
      `UPDATE organizations 
       SET budget_threshold_usd = $1, 
           enforcement_mode = COALESCE($2, enforcement_mode),
           last_budget_alert_sent_at = NULL
       WHERE id = $3 
       RETURNING id, budget_threshold_usd::numeric as budget_threshold_usd, enforcement_mode`,
      [parseFloat(budget_threshold_usd), enforcement_mode, org_id]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    invalidateOrgCache(org_id);
    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating budget threshold:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/dashboard/total-spend - Minimal endpoint computing org-wide total spend only (Admin Only)
router.get('/dashboard/total-spend', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user?.orgId || req.user?.org_id;
  const timeframe = req.query.timeframe || 'all';
  const cacheKey = `${org_id}:dashboard:total-spend:${timeframe}`;
  const cached = getCachedData(cacheKey);
  if (cached) return res.json(cached);

  try {
    let infraTimeframeClause = '';
    let manualTimeframeClause = '';
    let proxyTimeframeClause = '';

    if (timeframe === 'today' || timeframe === '1d') {
      infraTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '1 day')::date";
      manualTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '1 day')::date";
      proxyTimeframeClause = " AND created_at >= NOW() - INTERVAL '1 day'";
    } else if (timeframe === 'week' || timeframe === '7d') {
      infraTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date";
      manualTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date";
      proxyTimeframeClause = " AND created_at >= NOW() - INTERVAL '7 days'";
    } else if (timeframe === 'month' || timeframe === '30d') {
      infraTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '30 days')::date";
      manualTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '30 days')::date";
      proxyTimeframeClause = " AND created_at >= NOW() - INTERVAL '30 days'";
    }

    const spendRes = await query(
      `WITH 
         infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1 ${infraTimeframeClause}),
         manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1 ${manualTimeframeClause}),
         proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1 ${proxyTimeframeClause})
       SELECT 
         infra.plane1_spend,
         manual.manual_spend,
         proxy.plane2_spend
       FROM infra, manual, proxy`,
      [org_id]
    );

    const row = spendRes.rows[0];
    const saasSpend = Number(row.manual_spend || 0);
    const apiSpend = Number(row.plane2_spend || 0) + Number(row.plane1_spend || 0);
    const totalSpend = saasSpend + apiSpend;

    const result = {
      total_spend: Number(totalSpend.toFixed(6)),
      saas_spend: Number(saasSpend.toFixed(6)),
      api_spend: Number(apiSpend.toFixed(6)),
      plane1_spend: Number(Number(row.plane1_spend || 0).toFixed(6)),
      plane2_spend: Number(Number(row.plane2_spend || 0).toFixed(6)),
      timeframe: timeframe
    };

    setCachedData(cacheKey, result);
    return res.json(result);
  } catch (err) {
    console.error('Error fetching total spend:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/dashboard/rollup - Org-wide spend rollup (Admin Only)
router.get('/dashboard/rollup', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user?.orgId || req.user?.org_id;
  const timeframe = req.query.timeframe || 'all';
  const cacheKey = `${org_id}:dashboard:rollup:${timeframe}`;
  const cached = getCachedData(cacheKey);
  if (cached) return res.json(cached);

  try {
    let infraTimeframeClause = '';
    let manualTimeframeClause = '';
    let proxyTimeframeClause = '';
    let days = 3650;

    if (timeframe === 'today' || timeframe === '1d') {
      infraTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '1 day')::date";
      manualTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '1 day')::date";
      proxyTimeframeClause = " AND created_at >= NOW() - INTERVAL '1 day'";
      days = 1;
    } else if (timeframe === 'week' || timeframe === '7d') {
      infraTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date";
      manualTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date";
      proxyTimeframeClause = " AND created_at >= NOW() - INTERVAL '7 days'";
      days = 7;
    } else if (timeframe === 'month' || timeframe === '30d') {
      infraTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '30 days')::date";
      manualTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '30 days')::date";
      proxyTimeframeClause = " AND created_at >= NOW() - INTERVAL '30 days'";
      days = 30;
    }

    const rollupRes = await query(
      `WITH 
         infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1 ${infraTimeframeClause}),
         manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1 ${manualTimeframeClause}),
         proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend, COUNT(*)::integer as request_count FROM prompt_logs WHERE org_id = $1 ${proxyTimeframeClause}),
         routes AS (SELECT COUNT(*)::integer as routes_count FROM proxy_routes WHERE org_id = $1),
         teams AS (SELECT COUNT(*)::integer as teams_count FROM teams WHERE org_id = $1)
       SELECT 
         infra.plane1_spend,
         manual.manual_spend,
         proxy.plane2_spend,
         proxy.request_count,
         routes.routes_count,
         teams.teams_count
       FROM infra, manual, proxy, routes, teams`,
      [org_id]
    );

    const row = rollupRes.rows[0];

    const saasSpend = Number(row.manual_spend || 0);
    const apiSpend = Number(row.plane2_spend || 0) + Number(row.plane1_spend || 0);
    const totalSpend = saasSpend + apiSpend;

    const routingSummaryPromise = fetchModelRoutingSummary(org_id, null, days);
    const [routingSummary, totalSaved] = await Promise.all([
      routingSummaryPromise,
      calculateTotalSaved(org_id, timeframe, {
        routingSummaryPromise,
        plane2Spend: row.plane2_spend,
        requestCount: row.request_count
      })
    ]);

    const result = {
      total_spend: Number(totalSpend.toFixed(6)),
      saas_spend: Number(saasSpend.toFixed(6)),
      api_spend: Number(apiSpend.toFixed(6)),
      plane1_spend: Number(Number(row.plane1_spend || 0).toFixed(6)),
      plane2_spend: Number(Number(row.plane2_spend || 0).toFixed(6)),
      routes_count: Number(row.routes_count || 0),
      teams_count: Number(row.teams_count || 0),
      timeframe: timeframe,
      model_routing_summary: routingSummary,
      total_saved: totalSaved
    };

    setCachedData(cacheKey, result);
    return res.json(result);
  } catch (err) {
    console.error('Error fetching dashboard rollup:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/teams/spend-summary - Aggregated SaaS + API spend per team (Admin Only)
router.get('/teams/spend-summary', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  const cacheKey = `${org_id}:teams:spend-summary`;
  const cached = getCachedData(cacheKey);
  if (cached) return res.json(cached);

  try {
    const dbRes = await query(
      `SELECT t.id as team_id, t.name as team_name,
              COALESCE(SUM(pl.cost_usd), 0)::numeric as api_spend,
              0.0::numeric as saas_spend
       FROM teams t
       LEFT JOIN developer_keys dk ON (t.id = dk.team_id OR (dk.user_id IS NOT NULL AND dk.user_id IN (SELECT user_id FROM team_members WHERE team_id = t.id)))
       LEFT JOIN prompt_logs pl ON dk.id = pl.developer_key_id
       WHERE t.org_id = $1
       GROUP BY t.id, t.name
       ORDER BY t.name ASC`,
      [org_id]
    );

    const teams = dbRes.rows.map(row => {
      const apiSpend = Number(row.api_spend || 0);
      const saasSpend = Number(row.saas_spend || 0);
      return {
        team_id: row.team_id,
        team_name: row.team_name,
        api_spend: Number(apiSpend.toFixed(6)),
        saas_spend: Number(saasSpend.toFixed(6)),
        total_spend: Number((apiSpend + saasSpend).toFixed(6))
      };
    });

    setCachedData(cacheKey, teams);
    return res.json(teams);
  } catch (err) {
    console.error('Error fetching team spend summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/services/summary - Summary of API Key Services (Section A) and SaaS Subscriptions (Section B)
router.get('/services/summary', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    // Section A: API Key Services (group by proxy route)
    const apiRoutesRes = await query(
      `SELECT pr.id, pr.label, pr.compatibility_mode, pr.upstream_base_url, pr.created_at,
              COALESCE(SUM(pl.input_tokens + pl.output_tokens), 0)::bigint as tokens_used,
              COALESCE(SUM(pl.cost_usd), 0)::numeric as total_cost,
              COUNT(DISTINCT lr.id)::integer as anomalies_count
       FROM proxy_routes pr
       LEFT JOIN developer_keys dk ON pr.id = dk.proxy_route_id
       LEFT JOIN prompt_logs pl ON dk.id = pl.developer_key_id
       LEFT JOIN loop_resolutions lr ON dk.id = lr.developer_key_id AND lr.status = 'pending'
       WHERE pr.org_id = $1
       GROUP BY pr.id, pr.label, pr.compatibility_mode, pr.upstream_base_url, pr.created_at
       ORDER BY pr.created_at DESC`,
      [org_id]
    );

    const apiServices = apiRoutesRes.rows.map(row => {
      const tokensUsed = Number(row.tokens_used || 0);
      const totalCost = Number(row.total_cost || 0);
      const costPer1k = tokensUsed > 0 ? Number((totalCost / (tokensUsed / 1000)).toFixed(6)) : 0.0;
      
      let provider = 'ai-gateway';
      const labelLower = (row.label || '').toLowerCase();
      if (labelLower.includes('openai') || row.upstream_base_url.includes('openai')) provider = 'openai';
      else if (labelLower.includes('anthropic') || row.upstream_base_url.includes('anthropic')) provider = 'anthropic';
      else if (labelLower.includes('deepseek') || row.upstream_base_url.includes('deepseek')) provider = 'deepseek';
      else if (labelLower.includes('gemini') || row.upstream_base_url.includes('googleapis')) provider = 'google';

      return {
        id: row.id,
        provider,
        label: row.label,
        compatibility_mode: row.compatibility_mode,
        upstream_base_url: row.upstream_base_url,
        tokens_used: tokensUsed,
        total_cost: Number(totalCost.toFixed(6)),
        cost_per_1k: costPer1k,
        anomalies_count: row.anomalies_count || 0,
        status: 'active',
        ai_insights: row.anomalies_count > 0 ? `${row.anomalies_count} active loop anomaly detected` : 'Optimal performance'
      };
    });

    // Section B: SaaS Subscriptions
    const manualRes = await query(
      `SELECT id, provider, date_bucket::text, cost_usd, quantity, unit, description, created_at
       FROM manual_spend
       WHERE org_id = $1
       ORDER BY date_bucket DESC`,
      [org_id]
    );

    const saasSubscriptions = manualRes.rows.map(row => {
      const costUsd = Number(row.cost_usd || 0);
      return {
        id: row.id,
        provider: row.provider,
        label: row.provider.toUpperCase(),
        tokens_spent: row.quantity ? `${row.quantity} ${row.unit}` : 'N/A',
        cost_usd: Number(costUsd.toFixed(6)),
        cost_per_1k: null,
        anomalies_count: 0,
        status: 'active',
        description: row.description || '',
        date_bucket: row.date_bucket,
        ai_insights: 'Subscription log synced'
      };
    });

    // Section C: Connected Integrations (Tier 1 Spend Visibility Connectors)
    const integrationsRes = await query(
      `SELECT id, provider, created_at, updated_at
       FROM integrations
       WHERE org_id = $1
       ORDER BY created_at DESC`,
      [org_id]
    );

    const connectedIntegrations = integrationsRes.rows.map(row => ({
      id: row.id,
      provider: row.provider,
      label: row.provider.toUpperCase(),
      type: 'Tier 1 — Spend Visibility Connector',
      status: 'connected',
      created_at: row.created_at
    }));

    return res.json({
      api_services: apiServices,
      saas_subscriptions: saasSubscriptions,
      connected_integrations: connectedIntegrations
    });
  } catch (err) {
    console.error('Error fetching services summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/proxy/logs - Granular per-request prompt logs table (Admin Only)
router.get('/proxy/logs', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  const { provider, developer_key_id, limit = 100, offset = 0 } = req.query;

  try {
    let whereClause = `WHERE pl.org_id = $1`;
    const params = [org_id];

    if (provider && provider.trim() !== '') {
      params.push(provider.trim().toLowerCase());
      whereClause += ` AND LOWER(pl.provider) = $${params.length}`;
    }

    if (developer_key_id && developer_key_id.trim() !== '') {
      params.push(developer_key_id.trim());
      whereClause += ` AND pl.developer_key_id = $${params.length}`;
    }

    const countRes = await query(`SELECT COUNT(*)::integer as total_count FROM prompt_logs pl ${whereClause}`, params);

    params.push(parseInt(limit) || 100);
    const limitParamIdx = params.length;

    params.push(parseInt(offset) || 0);
    const offsetParamIdx = params.length;

    const logsQuery = `
      SELECT pl.id, pl.created_at as timestamp, pl.provider, pl.model,
             pl.input_tokens, pl.output_tokens, pl.cost_usd, pl.project_name,
             u.email as developer_email,
             COUNT(lr.id)::integer as anomalies_count
      FROM prompt_logs pl
      JOIN developer_keys dk ON pl.developer_key_id = dk.id
      JOIN auth.users u ON dk.user_id = u.id
      LEFT JOIN loop_resolutions lr ON pl.session_id = lr.session_id AND lr.status = 'pending'
      ${whereClause}
      GROUP BY pl.id, pl.created_at, pl.provider, pl.model, pl.input_tokens, pl.output_tokens, pl.cost_usd, pl.project_name, u.email
      ORDER BY pl.created_at DESC
      LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}
    `;

    const logsRes = await query(logsQuery, params);

    const formattedLogs = logsRes.rows.map(row => {
      const inputTokens = Number(row.input_tokens || 0);
      const outputTokens = Number(row.output_tokens || 0);
      const totalTokens = inputTokens + outputTokens;
      const costUsd = Number(row.cost_usd || 0);
      const costPer1k = totalTokens > 0 ? Number((costUsd / (totalTokens / 1000)).toFixed(6)) : 0.0;

      return {
        id: row.id,
        timestamp: row.timestamp,
        service_model: `${row.provider}/${row.model}`,
        provider: row.provider,
        model: row.model,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        total_tokens: totalTokens,
        cost_usd: Number(costUsd.toFixed(6)),
        cost_per_1k: costPer1k,
        type: row.project_name || 'chat.completions',
        anomaly: row.anomalies_count > 0,
        developer_email: row.developer_email
      };
    });

    return res.json({
      logs: formattedLogs,
      total_count: countRes.rows[0].total_count
    });
  } catch (err) {
    console.error('Error fetching proxy logs:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

router.post('/integrations/batch-generate-keys', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  const { provider, model, upstream_api_key, keys } = req.body;

  if (!provider || typeof provider !== 'string' || provider.trim() === '') {
    return res.status(400).json({ error: 'provider is required.' });
  }

  const pLower = provider.trim().toLowerCase();
  const isBedrock = pLower.includes('bedrock');

  if (!isBedrock) {
    if (!upstream_api_key || typeof upstream_api_key !== 'string' || upstream_api_key.trim() === '') {
      return res.status(400).json({ error: 'upstream_api_key is required.' });
    }
  } else {
    const { bedrock_bearer_token, bedrock_region } = req.body;
    if (!bedrock_bearer_token || typeof bedrock_bearer_token !== 'string' || bedrock_bearer_token.trim() === '') {
      return res.status(400).json({ error: 'bedrock_bearer_token is required.' });
    }
    if (!bedrock_region || typeof bedrock_region !== 'string' || bedrock_region.trim() === '') {
      return res.status(400).json({ error: 'bedrock_region is required.' });
    }
  }

  if (!Array.isArray(keys) || keys.length === 0) {
    return res.status(400).json({ error: 'keys array with at least 1 entry is required.' });
  }

  // Validate each key payload before starting transaction
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (!k.name || typeof k.name !== 'string' || k.name.trim() === '') {
      return res.status(400).json({ error: `Key #${i + 1} is missing a name.` });
    }
  }

  const client = await pool.connect();

  try {
    // 1. BEGIN TRANSACTION for atomicity guarantee
    await client.query('BEGIN');

    let compatibilityMode = 'openai-compatible';
    let baseUrl = 'https://api.openai.com/v1';
    let finalApiKey = upstream_api_key || 'bedrock';

    if (pLower.includes('anthropic')) {
      compatibilityMode = 'anthropic-compatible';
      baseUrl = 'https://api.anthropic.com';
    } else if (pLower.includes('google') || pLower.includes('gemini')) {
      compatibilityMode = 'openai-compatible';
      baseUrl = 'https://generativelanguage.googleapis.com/v1beta/openai';
    } else if (pLower.includes('deepseek')) {
      compatibilityMode = 'openai-compatible';
      baseUrl = 'https://api.deepseek.com/v1';
    } else if (pLower.includes('zhipu') || pLower.includes('glm')) {
      compatibilityMode = 'openai-compatible';
      baseUrl = 'https://open.bigmodel.cn/api/paas/v4';
    } else if (pLower.includes('openrouter')) {
      compatibilityMode = 'openai-compatible';
      baseUrl = 'https://openrouter.ai/api/v1';
    } else if (pLower.includes('modal') || pLower.includes('kimi')) {
      compatibilityMode = 'openai-compatible';
      baseUrl = req.body.upstream_base_url || process.env.MODAL_KIMI_BASE_URL || 'https://shivamnoob66--ep-kimi-k3-server.us-west.modal.direct';
    } else if (isBedrock) {
      compatibilityMode = 'bedrock-compatible';
      baseUrl = 'bedrock://aws';
      finalApiKey = req.body.bedrock_bearer_token;
    }

    const label = model && typeof model === 'string' && model.trim() ? `${provider.trim()} (${model.trim()})` : provider.trim();
    const encryptedKey = encrypt(finalApiKey.trim());

    const routeRes = await client.query(
      `INSERT INTO proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, label, compatibility_mode, upstream_base_url`,
      [org_id, label, baseUrl, encryptedKey, compatibilityMode]
    );

    const routeId = routeRes.rows[0].id;

    if (isBedrock) {
      const encryptedToken = encrypt(req.body.bedrock_bearer_token.trim());
      await client.query(
        `INSERT INTO bedrock_credentials (proxy_route_id, encrypted_bearer_token, region)
         VALUES ($1, $2, $3)`,
        [routeId, encryptedToken, req.body.bedrock_region.trim()]
      );
    }
    const baseMode = compatibilityMode || 'openai-compatible';
    const host = req.get('host') || 'api.saascheck.software';
    const proto = host.includes('localhost') ? req.protocol : 'https';
    const proxyBase = host.includes('localhost') ? `${proto}://${host}` : 'https://api.saascheck.software';
    const proxyBaseUrl = `${proxyBase}/api/proxy/${baseMode}${baseMode === 'openai-compatible' ? '/v1' : ''}`;

    const generatedKeys = [];

    // 2. Loop & insert N developer keys inside transaction
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const keyName = k.name.trim();
      const assigneeType = k.assignee_type || 'user';
      const assigneeId = k.assignee_id || null;

      let userId = null;
      let teamId = null;
      let assigneeDisplay = 'Unassigned';

      if (assigneeType === 'team' && assigneeId) {
        const teamCheck = await client.query('SELECT id, name FROM teams WHERE id = $1 AND org_id = $2', [assigneeId, org_id]);
        if (teamCheck.rows.length === 0) {
          throw new Error(`Invalid team assignee for key "${keyName}". Team not found.`);
        }
        teamId = assigneeId;
        assigneeDisplay = `${teamCheck.rows[0].name} (Team)`;
      } else if (assigneeId) {
        const userCheck = await client.query('SELECT id, email FROM auth.users WHERE id = $1', [assigneeId]);
        if (userCheck.rows.length === 0) {
          throw new Error(`Invalid user assignee for key "${keyName}". User not found.`);
        }
        userId = assigneeId;
        assigneeDisplay = `${userCheck.rows[0].email} (User)`;
      } else {
        userId = req.user.userId;
        const adminCheck = await client.query('SELECT email FROM auth.users WHERE id = $1', [userId]);
        assigneeDisplay = adminCheck.rows.length > 0 ? adminCheck.rows[0].email : 'Admin';
      }

      const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');

      const devKeyRes = await client.query(
        `INSERT INTO developer_keys (org_id, user_id, team_id, api_key, proxy_route_id, key_label, custom_domain)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, key_label, api_key, created_at`,
        [org_id, userId, teamId, virtualKey, routeId, keyName, proxyBaseUrl]
      );

      generatedKeys.push({
        id: devKeyRes.rows[0].id,
        name: keyName,
        virtual_key: virtualKey,
        assigned_to: assigneeDisplay,
        assigned_type: assigneeType,
        proxy_base_url: proxyBaseUrl
      });
    }

    // 3. COMMIT TRANSACTION
    await client.query('COMMIT');

    invalidateOrgCache(org_id);

    const envVarName = pLower.includes('anthropic') ? 'ANTHROPIC_BASE_URL' : 'OPENAI_BASE_URL';

    return res.status(201).json({
      proxy_route_id: routeId,
      proxy_base_url: proxyBaseUrl,
      generated_keys: generatedKeys,
      setup_instructions: {
        env_var: `${envVarName}=${proxyBaseUrl}`,
        header: 'Authorization: Bearer <virtual_key>'
      }
    });
  } catch (err) {
    // 4. ROLLBACK TRANSACTION on error (Atomicity guarantee)
    await client.query('ROLLBACK');
    console.error('[Batch Key Generation Error]:', err.message);
    return res.status(400).json({ error: err.message || 'Batch key generation failed.' });
  } finally {
    client.release();
  }
});

// GET /api/members/assignments - Directory view of all members and teams with assigned keys & SaaS subscriptions (Admin Only)
router.get('/members/assignments', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    // 1. Fetch individual members
    const usersRes = await query(
      `SELECT u.id as user_id, u.email, ur.app_role
       FROM auth.users u
       JOIN public.user_roles ur ON u.id = ur.user_id
       WHERE ur.workspace_id = $1
       ORDER BY u.email ASC`,
      [org_id]
    );

    // 2. Fetch keys assigned to users
    const userKeysRes = await query(
      `SELECT dk.id, dk.user_id, dk.key_label, dk.api_key, dk.status, dk.revoked_at, dk.revoked_by, pr.label as proxy_route_label, dk.created_at
       FROM developer_keys dk
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.org_id = $1 AND dk.user_id IS NOT NULL AND dk.team_id IS NULL
       ORDER BY dk.created_at DESC`,
      [org_id]
    );

    // 3. Fetch SaaS subscriptions logged in org
    const manualRes = await query(
      `SELECT id, provider, cost_usd, quantity, unit, description, date_bucket::text, user_id, team_id
       FROM manual_spend
       WHERE org_id = $1
       ORDER BY date_bucket DESC`,
      [org_id]
    );

    // Fetch key usage metrics
    const metricsRes = await query(
      `SELECT developer_key_id, COALESCE(SUM(cost_usd), 0)::numeric as total_cost, COUNT(*)::integer as request_count 
       FROM prompt_logs 
       WHERE org_id = $1 
       GROUP BY developer_key_id`,
      [org_id]
    );
    const metricsMap = {};
    metricsRes.rows.forEach(r => {
      metricsMap[r.developer_key_id] = {
        total_cost: parseFloat(r.total_cost || 0),
        request_count: parseInt(r.request_count || 0)
      };
    });

    const members = usersRes.rows.map(user => {
      const userKeys = userKeysRes.rows
        .filter(k => k.user_id === user.user_id)
        .map(k => {
          let maskedKey = 'sk-sc-dev-xxxx...';
          if (k.api_key && k.api_key.length > 15) {
            maskedKey = k.api_key.slice(0, 14) + 'xxxx...' + k.api_key.slice(-4);
          }
          const metrics = metricsMap[k.id] || { total_cost: 0, request_count: 0 };
          return {
            id: k.id,
            key_label: k.key_label || 'Developer Key',
            virtual_key: maskedKey,
            status: k.status || 'active',
            revoked_at: k.revoked_at,
            revoked_by: k.revoked_by,
            proxy_route_label: k.proxy_route_label || 'Default Gateway',
            created_at: k.created_at,
            total_cost: metrics.total_cost,
            request_count: metrics.request_count
          };
        });

      const userSubs = manualRes.rows
        .filter(m => m.user_id === user.user_id)
        .map(m => ({
          id: m.id,
          provider: m.provider,
          cost_usd: Number(m.cost_usd || 0),
          description: m.description,
          date_bucket: m.date_bucket
        }));

      return {
        user_id: user.user_id,
        email: user.email,
        role: user.app_role,
        assigned_keys: userKeys,
        assigned_subscriptions: userSubs
      };
    });

    // 4. Fetch Teams, team members, and team-assigned keys
    const teamsRes = await query(
      `SELECT t.id as team_id, t.name as team_name, t.created_at
       FROM teams t
       WHERE t.org_id = $1
       ORDER BY t.name ASC`,
      [org_id]
    );

    const teamMembersRes = await query(
      `SELECT tm.team_id, tm.user_id, tm.role, u.email,
              COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as name
       FROM team_members tm
       JOIN auth.users u ON tm.user_id = u.id
       WHERE tm.org_id = $1 AND tm.team_id IS NOT NULL`,
      [org_id]
    );

    const teamKeysRes = await query(
      `SELECT dk.id, dk.team_id, dk.user_id, dk.key_label, dk.api_key, dk.status, dk.revoked_at, dk.revoked_by, pr.label as proxy_route_label, dk.created_at
       FROM developer_keys dk
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.org_id = $1 AND (dk.team_id IS NOT NULL OR dk.user_id IN (SELECT user_id FROM team_members WHERE org_id = $1 AND team_id IS NOT NULL))
       ORDER BY dk.created_at DESC`,
      [org_id]
    );

    const teams = teamsRes.rows.map(team => {
      const teamMembers = teamMembersRes.rows
        .filter(tm => tm.team_id === team.team_id)
        .map(tm => ({
          user_id: tm.user_id,
          email: tm.email,
          name: tm.name,
          role: tm.role
        }));

      const teamKeys = teamKeysRes.rows
        .filter(k => k.team_id === team.team_id || (k.user_id && teamMembers.some(tm => tm.user_id === k.user_id)))
        .map(k => {
          let maskedKey = 'sk-sc-dev-xxxx...';
          if (k.api_key && k.api_key.length > 15) {
            maskedKey = k.api_key.slice(0, 14) + 'xxxx...' + k.api_key.slice(-4);
          }
          const metrics = metricsMap[k.id] || { total_cost: 0, request_count: 0 };
          return {
            id: k.id,
            key_label: k.key_label || 'Team Key',
            virtual_key: maskedKey,
            status: k.status || 'active',
            revoked_at: k.revoked_at,
            revoked_by: k.revoked_by,
            proxy_route_label: k.proxy_route_label || 'Default Gateway',
            created_at: k.created_at,
            total_cost: metrics.total_cost,
            request_count: metrics.request_count
          };
        });

      const teamSubs = manualRes.rows
        .filter(m => m.team_id === team.team_id)
        .map(m => ({
          id: m.id,
          provider: m.provider,
          cost_usd: Number(m.cost_usd || 0),
          description: m.description,
          date_bucket: m.date_bucket
        }));

      return {
        team_id: team.team_id,
        team_name: team.team_name,
        created_at: team.created_at,
        members: teamMembers,
        assigned_keys: teamKeys,
        assigned_subscriptions: teamSubs
      };
    });

    // 5. Fetch Unassigned Keys and Subscriptions
    const unassignedKeysRes = await query(
      `SELECT dk.id, dk.key_label, dk.api_key, dk.status, dk.revoked_at, dk.revoked_by, pr.label as proxy_route_label, dk.created_at
       FROM developer_keys dk
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.org_id = $1 AND dk.user_id IS NULL AND dk.team_id IS NULL
       ORDER BY dk.created_at DESC`,
      [org_id]
    );
    const unassignedKeys = unassignedKeysRes.rows.map(k => {
      let maskedKey = 'sk-sc-dev-xxxx...';
      if (k.api_key && k.api_key.length > 15) {
        maskedKey = k.api_key.slice(0, 14) + 'xxxx...' + k.api_key.slice(-4);
      }
      const metrics = metricsMap[k.id] || { total_cost: 0, request_count: 0 };
      return {
        id: k.id,
        key_label: k.key_label || 'Unassigned Key',
        virtual_key: maskedKey,
        status: k.status || 'active',
        revoked_at: k.revoked_at,
        revoked_by: k.revoked_by,
        proxy_route_label: k.proxy_route_label || 'Default Gateway',
        created_at: k.created_at,
        total_cost: metrics.total_cost,
        request_count: metrics.request_count
      };
    });

    const unassignedSubs = manualRes.rows
      .filter(m => m.user_id === null && m.team_id === null)
      .map(m => ({
        id: m.id,
        provider: m.provider,
        cost_usd: Number(m.cost_usd || 0),
        description: m.description,
        date_bucket: m.date_bucket
      }));

    return res.json({
      members,
      teams,
      unassigned: {
        assigned_keys: unassignedKeys,
        assigned_subscriptions: unassignedSubs
      }
    });
  } catch (err) {
    console.error('Error fetching member assignments:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/models/catalog - Returns live, cached AI model catalog grouped by provider
router.get('/models/catalog', requireAuth, async (req, res) => {
  try {
    const catalog = await getCachedModelCatalog();
    return res.json(catalog);
  } catch (err) {
    console.error('Error fetching model catalog:', err.message);
    return res.status(500).json({ error: 'Failed to fetch model catalog.' });
  }
});

// =====================================================================
// DEVELOPER PORTAL ENDPOINTS (Accessible to Developer-role users)
// =====================================================================

// =====================================================================
// DEVELOPER PORTAL ENDPOINTS (Accessible to Developer-role users)
// =====================================================================

// GET /api/developer/key-details - Fetch logged-in developer's key details array (strictly for assigned user/team)
router.get('/developer/key-details', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;

  try {
    // Fetch keys strictly assigned to this user or their organization's teams
    const keyRes = await query(
      `SELECT dk.id, dk.key_label, dk.api_key, dk.custom_domain, dk.created_at, 
              pr.label as proxy_route_label, pr.compatibility_mode
       FROM developer_keys dk
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.org_id = $2 AND (
         dk.user_id = $1 OR 
         dk.team_id IN (SELECT tm.team_id FROM team_members tm WHERE tm.user_id = $1 AND tm.team_id IS NOT NULL)
       )
       ORDER BY dk.created_at DESC`,
      [userId, orgId]
    );

    if (keyRes.rows.length === 0) {
      return res.status(404).json({ error: 'No virtual developer key found for this user.' });
    }

    const keys = keyRes.rows.map(row => {
      const mode = row.compatibility_mode || 'openai-compatible';
      const host = req.get('host') || 'api.saascheck.software';
      const proto = host.includes('localhost') ? req.protocol : 'https';
      const proxyHost = host.includes('localhost') ? `${proto}://${host}` : 'https://api.saascheck.software';
      let proxyBaseUrl = row.custom_domain || `${proxyHost}/api/proxy/${mode}`;
      if (proxyBaseUrl.startsWith('http://') && (proxyBaseUrl.includes('saascheck.software') || proxyBaseUrl.includes('vercel.app'))) {
        proxyBaseUrl = proxyBaseUrl.replace('http://', 'https://');
      }
      if (mode === 'openai-compatible' && !proxyBaseUrl.endsWith('/v1')) {
        proxyBaseUrl = proxyBaseUrl + '/v1';
      }
      return {
        key_id: row.id,
        key_label: row.key_label || 'Developer Key',
        api_key: row.api_key,
        proxy_route_label: row.proxy_route_label,
        compatibility_mode: row.compatibility_mode,
        custom_domain: proxyBaseUrl,
        proxy_base_url: proxyBaseUrl,
        created_at: row.created_at
      };
    });

    return res.json({
      keys,
      active_key_id: keys[0].key_id,
      // Backwards compatibility top-level fields
      key_id: keys[0].key_id,
      api_key: keys[0].api_key,
      proxy_route_label: keys[0].proxy_route_label,
      compatibility_mode: keys[0].compatibility_mode,
      proxy_base_url: keys[0].proxy_base_url,
      custom_domain: keys[0].custom_domain,
      created_at: keys[0].created_at
    });
  } catch (err) {
    console.error('Error fetching developer key details:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer/rotate-key - Developer rotates their own key
router.post('/developer/rotate-key', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;
  const { developer_key_id } = req.body;

  try {
    let devKeyId = developer_key_id;
    if (!devKeyId) {
      const keyCheck = await query('SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2 LIMIT 1', [userId, orgId]);
      if (keyCheck.rows.length === 0) {
        return res.status(404).json({ error: 'No developer key found to rotate.' });
      }
      devKeyId = keyCheck.rows[0].id;
    }

    const newKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');
    const updateRes = await query(
      `UPDATE developer_keys SET api_key = $1 WHERE id = $2 AND org_id = $3 RETURNING id, key_label, api_key, created_at`,
      [newKey, devKeyId, orgId]
    );

    invalidateOrgCache(orgId);
    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error rotating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/developer/usage - Fetch developer usage metrics (supports ?developer_key_id= for per-key breakdown)
router.get('/developer/usage', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;
  const { developer_key_id } = req.query;

  try {
    let keyIds = [];
    if (developer_key_id && developer_key_id.trim() !== '') {
      // Verify requested key belongs to this user or their team
      const verifyRes = await query(
        `SELECT id FROM developer_keys 
         WHERE id = $1 AND org_id = $3 AND (
           user_id = $2 OR 
           team_id IN (SELECT tm.team_id FROM team_members tm WHERE tm.user_id = $2 AND tm.team_id IS NOT NULL)
         )`,
        [developer_key_id.trim(), userId, orgId]
      );
      if (verifyRes.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied to requested developer key.' });
      }
      keyIds = [developer_key_id.trim()];
    } else {
      const keysRes = await query(
        `SELECT dk.id FROM developer_keys dk
         WHERE dk.org_id = $2 AND (
           dk.user_id = $1 OR 
           dk.team_id IN (SELECT tm.team_id FROM team_members tm WHERE tm.user_id = $1 AND tm.team_id IS NOT NULL)
         )`,
        [userId, orgId]
      );
      keyIds = keysRes.rows.map(r => r.id);
    }

    if (keyIds.length === 0) {
      return res.json({ tokens_used: 0, real_cost_usd: 0.0, tokens_wasted: 0, cost_wasted: 0.0, waste_pct: 0.0 });
    }

    const usageRes = await query(
      `SELECT COALESCE(SUM(input_tokens + output_tokens), 0)::bigint as tokens_used,
              COALESCE(SUM(cost_usd), 0.0)::numeric as real_cost_usd
       FROM prompt_logs WHERE developer_key_id = ANY($1::uuid[]) AND org_id = $2`,
      [keyIds, orgId]
    );

    const tokensUsed = Number(usageRes.rows[0].tokens_used);
    const realCostUsd = Number(parseFloat(usageRes.rows[0].real_cost_usd || 0).toFixed(4));

    return res.json({
      developer_key_id: developer_key_id || 'all',
      tokens_used: tokensUsed,
      real_cost_usd: realCostUsd,
      tokens_wasted: 0,
      cost_wasted: 0.0,
      waste_pct: 0.0
    });
  } catch (err) {
    console.error('Error fetching developer usage:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/developer/suggestions - Fetch developer suggestions (supports ?developer_key_id= for per-key filtering)
router.get('/developer/suggestions', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;
  const { developer_key_id } = req.query;

  try {
    let keyIds = [];
    if (developer_key_id && developer_key_id.trim() !== '') {
      const verifyRes = await query(
        `SELECT id FROM developer_keys 
         WHERE id = $1 AND org_id = $3 AND (
           user_id = $2 OR 
           team_id IN (SELECT tm.team_id FROM team_members tm WHERE tm.user_id = $2 AND tm.team_id IS NOT NULL)
         )`,
        [developer_key_id.trim(), userId, orgId]
      );
      if (verifyRes.rows.length === 0) {
        return res.status(403).json({ error: 'Access denied to requested developer key.' });
      }
      keyIds = [developer_key_id.trim()];
    } else {
      const keysRes = await query(
        `SELECT dk.id FROM developer_keys dk
         WHERE dk.org_id = $2 AND (
           dk.user_id = $1 OR 
           dk.team_id IN (SELECT tm.team_id FROM team_members tm WHERE tm.user_id = $1 AND tm.team_id IS NOT NULL)
         )`,
        [userId, orgId]
      );
      keyIds = keysRes.rows.map(r => r.id);
    }

    if (keyIds.length === 0) {
      return res.json([]);
    }

    const suggestionsRes = await query(
      `SELECT lr.id, lr.session_id, lr.project_name, lr.flagged_at::text as flagged_at, 
              lr.loop_details, NULL::text as resolved_prompt, lr.failed_reason, 
              COALESCE(wl.loop_waste_tokens, 0)::bigint as estimated_tokens_saved, 
              COALESCE(wl.loop_waste_usd, 0.0)::numeric as estimated_cost_saved, 
              lr.status, lr.developer_key_id
       FROM public.loop_resolutions lr
       LEFT JOIN public.waste_ledger wl ON lr.session_id = wl.session_id AND lr.org_id = wl.org_id
       WHERE lr.developer_key_id = ANY($1::uuid[]) AND lr.org_id = $2
       ORDER BY lr.flagged_at DESC
       LIMIT 20`,
      [keyIds, orgId]
    );

    // const { extractLatestUserMessage } = await import('../services/loopDetector.js');
    const rows = suggestionsRes.rows;
    /*
    const sessionIds = [...new Set(rows.map(r => r.session_id).filter(Boolean))];

    // Single batched query across all returned sessions instead of N+1 per-session loop
    const logsBySession = new Map();
    if (sessionIds.length > 0) {
      const logsRes = await query(
        `SELECT id, session_id, prompt_text, LEFT(completion_text, 1000) as completion_text, input_tokens, output_tokens, created_at
         FROM public.prompt_logs
         WHERE session_id = ANY($1::text[]) AND org_id = $2
         ORDER BY created_at ASC`,
        [sessionIds, orgId]
      );

      for (const pl of logsRes.rows) {
        if (!logsBySession.has(pl.session_id)) {
          logsBySession.set(pl.session_id, []);
        }
        logsBySession.get(pl.session_id).push(pl);
      }
    }
    */

    for (const row of rows) {
      row.prompt_trail = [];
      /*
      if (row.session_id && logsBySession.has(row.session_id)) {
        const sessionLogs = logsBySession.get(row.session_id) || [];
        row.prompt_trail = sessionLogs.map((pl, idx) => ({
          turn: idx + 1,
          id: pl.id,
          user_prompt: extractLatestUserMessage(pl.prompt_text).slice(0, 1000),
          ai_response: pl.completion_text || '',
          input_tokens: Number(pl.input_tokens || 0),
          output_tokens: Number(pl.output_tokens || 0),
          created_at: pl.created_at
        }));
      } else {
        row.prompt_trail = [];
      }
      */
    }

    return res.json(rows);
  } catch (err) {
    console.error('Error fetching developer suggestions:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/developer/stuck-status - Fetch daily remaining assists for developer
router.get('/developer/stuck-status', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;

  try {
    const keyCheck = await query(
      `SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2 LIMIT 1`,
      [userId, orgId]
    );
    if (keyCheck.rows.length === 0) {
      return res.json({ remaining_assists: 5, daily_limit: 5, used_today: 0 });
    }

    const devCountRes = await query(
      `SELECT COUNT(*)::integer as dev_count 
       FROM public.loop_resolutions 
       WHERE developer_key_id = $1 AND trigger_type = 'manual' AND flagged_at >= CURRENT_DATE`,
      [keyCheck.rows[0].id]
    );
    const devCount = devCountRes.rows[0].dev_count;
    const remainingAssists = Math.max(0, 5 - devCount);

    return res.json({
      remaining_assists: remainingAssists,
      daily_limit: 5,
      used_today: devCount
    });
  } catch (err) {
    console.error('Error fetching stuck status:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer/stuck - Manual "I'm Stuck" self-trigger breakout request (Disabled/Paused)
router.post('/developer/stuck', requireAuth, async (req, res) => {
  return res.status(503).json({ 
    error: "The manual 'I'm Stuck' feature is currently paused. Automatic loop breakout detection remains active.",
    status: "paused"
  });
});

// GET /api/developer/skill-suggestions - Fetch active unacknowledged skill recommendations (Disabled: pending real skill file validation)
router.get('/developer/skill-suggestions', requireAuth, async (req, res) => {
  // Return empty list to prevent rendering unvalidated skill recommendations
  return res.json({ suggestions: [] });
});

// POST /api/developer/skill-suggestions/:id/acknowledge - Mark skill suggestion as acknowledged
router.post('/developer/skill-suggestions/:id/acknowledge', requireAuth, async (req, res) => {
  const orgId = req.user.orgId;
  const { id } = req.params;
  try {
    const updateRes = await query(
      `UPDATE public.skill_suggestions
       SET developer_acknowledged = true
       WHERE id = $1 AND org_id = $2
       RETURNING id`,
      [id, orgId]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'Skill suggestion not found or unauthorized.' });
    }

    return res.json({ success: true, id });
  } catch (err) {
    console.error('Error acknowledging skill suggestion:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});
// GET /api/routing/preferences - Fetch routing toggle state & accepted categories
router.get('/routing/preferences', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;
  try {
    const devKeyRes = await query(
      `SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [userId, orgId]
    );
    const developerKeyId = devKeyRes.rows[0]?.id;
    if (!developerKeyId) {
      return res.json({ enabled: false, accepted_categories: {} });
    }
    const prefRes = await query(
      `SELECT enabled, accepted_categories FROM public.model_routing_preferences WHERE developer_key_id = $1 AND org_id = $2`,
      [developerKeyId, orgId]
    );
    if (prefRes.rows.length === 0) {
      return res.json({ enabled: false, accepted_categories: {}, developer_key_id: developerKeyId });
    }
    return res.json({ ...prefRes.rows[0], developer_key_id: developerKeyId });
  } catch (err) {
    console.error('Error fetching routing preferences:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/routing/preferences - Toggle routing enabled status
router.post('/routing/preferences', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;
  const { enabled } = req.body;
  try {
    const devKeyRes = await query(
      `SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [userId, orgId]
    );
    const developerKeyId = devKeyRes.rows[0]?.id;
    if (!developerKeyId) {
      return res.status(400).json({ error: 'No active developer key found.' });
    }
    const isEnabled = Boolean(enabled);
    const upsertRes = await query(
      `INSERT INTO public.model_routing_preferences (org_id, developer_key_id, enabled)
       VALUES ($1, $2, $3)
       ON CONFLICT (developer_key_id) DO UPDATE SET enabled = $3, updated_at = NOW()
       RETURNING enabled, accepted_categories`,
      [orgId, developerKeyId, isEnabled]
    );
    return res.json(upsertRes.rows[0]);
  } catch (err) {
    console.error('Error updating routing preferences:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/routing/accept - Confirm routing suggestion for category
router.post('/routing/accept', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;
  const { category, accepted = true, suggestion_id } = req.body;
  if (!category || typeof category !== 'string') {
    return res.status(400).json({ error: 'category is required.' });
  }
  try {
    const devKeyRes = await query(
      `SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [userId, orgId]
    );
    const developerKeyId = devKeyRes.rows[0]?.id;
    if (!developerKeyId) {
      return res.status(400).json({ error: 'No active developer key found.' });
    }

    const prefRes = await query(
      `SELECT accepted_categories FROM public.model_routing_preferences WHERE developer_key_id = $1 AND org_id = $2`,
      [developerKeyId, orgId]
    );

    const currentCategories = prefRes.rows.length > 0 ? (prefRes.rows[0].accepted_categories || {}) : {};
    currentCategories[category.trim().toLowerCase()] = Boolean(accepted);

    await query(
      `INSERT INTO public.model_routing_preferences (org_id, developer_key_id, enabled, accepted_categories)
       VALUES ($1, $2, true, $3)
       ON CONFLICT (developer_key_id) DO UPDATE SET accepted_categories = $3, updated_at = NOW()`,
      [orgId, developerKeyId, JSON.stringify(currentCategories)]
    );

    if (suggestion_id) {
      await query(
        `UPDATE public.routing_suggestions_log SET user_accepted = true WHERE id = $1 AND org_id = $2`,
        [suggestion_id, orgId]
      );
    }

    return res.json({ success: true, category, accepted: Boolean(accepted), accepted_categories: currentCategories });
  } catch (err) {
    console.error('Error accepting routing suggestion:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/routing/latest-suggestion - Fetch latest active routing suggestion for dashboard banner
router.get('/routing/latest-suggestion', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;
  try {
    const devKeyRes = await query(
      `SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [userId, orgId]
    );
    const developerKeyId = devKeyRes.rows[0]?.id;
    if (!developerKeyId) return res.json(null);

    const sugRes = await query(
      `SELECT id, session_id, category, actual_model, suggested_model, estimated_savings_pct, estimated_savings_usd, user_accepted, created_at
       FROM public.routing_suggestions_log
       WHERE org_id = $1 AND developer_key_id = $2 AND created_at >= NOW() - INTERVAL '24 hours'
       ORDER BY created_at DESC LIMIT 1`,
      [orgId, developerKeyId]
    );

    if (sugRes.rows.length === 0) return res.json(null);
    return res.json(sugRes.rows[0]);
  } catch (err) {
    console.error('Error fetching latest routing suggestion:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// Out-of-band logger function (strict fail-open)
export async function logRequestAsync({
  orgId,
  developerKeyId,
  sessionId,
  provider,
  model,
  promptText,
  completionText,
  usage,
  projectName,
  attachedFilesMeta = null,
  wastedCheapInputTokens = 0,
  wastedCheapOutputTokens = 0,
  wastedCheapCostUsd = 0.0,
  contextCompacted = false,
  batchWarning = null,
  routingRes = null,
  chunkCount = 0,
  cacheTtl = '5m'
}) {
  try {
    const rawInputTokens = (usage && (usage.input_tokens || usage.prompt_tokens))
      ? Number(usage.input_tokens || usage.prompt_tokens)
      : Math.max(1, Math.ceil((promptText || '').length / 4));
    let rawOutputTokens = (usage && (usage.output_tokens || usage.completion_tokens))
      ? Number(usage.output_tokens || usage.completion_tokens)
      : Math.ceil((completionText || '').length / 4);

    // Defensive Token Accounting: If output tokens resolved to 0 despite receiving stream chunks, charge baseline floor of 2 tokens per chunk frame
    if ((!rawOutputTokens || Number(rawOutputTokens) <= 0) && chunkCount > 0) {
      rawOutputTokens = Math.max(1, chunkCount * 2);
      console.warn(`[Defensive Token Accounting Fallback] Session ${sessionId || 'unknown'}: Output tokens resolved to 0 despite ${chunkCount} chunks received. Charged defensive floor of ${rawOutputTokens} tokens.`);
      if (!batchWarning) {
        batchWarning = 'defensive_token_floor_applied';
      }
    }
    const cacheReadTokens = usage
      ? (usage.cache_read_input_tokens || 
         usage.input_tokens_details?.cached_tokens || 
         usage.prompt_tokens_details?.cached_tokens || 
         usage.prompt_cache_hit_tokens || 
         usage.cachedContentTokenCount || 
         usage.cache_read_tokens || 
         usage.cached_tokens || 
         0)
      : 0;
    let cache5mTokens = 0;
    let cache1hTokens = 0;

    if (usage?.cache_creation && typeof usage.cache_creation === 'object') {
      cache5mTokens = Number(usage.cache_creation.ephemeral_5m_input_tokens) || 0;
      cache1hTokens = Number(usage.cache_creation.ephemeral_1h_input_tokens) || 0;
    } else if (usage?.cache5mTokens !== undefined || usage?.cache1hTokens !== undefined) {
      cache5mTokens = Number(usage.cache5mTokens) || 0;
      cache1hTokens = Number(usage.cache1hTokens) || 0;
    } else {
      // Fallback: treat the full flat cache_creation_input_tokens as 5m (current behavior) — do not guess 1h
      const flatCreationTokens = usage
        ? (usage.cache_creation_input_tokens || 
           usage.input_tokens_details?.cache_write_tokens || 
           usage.cache_creation_tokens || 
           0)
        : 0;
      cache5mTokens = Number(flatCreationTokens) || 0;
      cache1hTokens = 0;
    }

    const cacheCreationTokens = cache5mTokens + cache1hTokens;
    const upstreamBilledCost = (usage && usage.cost !== undefined && usage.cost !== null && !isNaN(Number(usage.cost)))
      ? Number(usage.cost)
      : null;
    const rawCostUsd = (upstreamBilledCost !== null)
      ? upstreamBilledCost
      : calculateCost(model, rawInputTokens, rawOutputTokens, cacheReadTokens, { cache5mTokens, cache1hTokens }, provider, cacheTtl);

    // Visible Fallback Auditing: If model has no confirmed catalog rate, flag visibly in batch_warning
    const modelRateCheck = getModelRates(model, provider, Date.now(), cacheTtl);
    if (modelRateCheck.isFallbackRate) {
      batchWarning = batchWarning ? `${batchWarning},unpriced_model_fallback` : 'unpriced_model_fallback';
      console.warn(`[Unpriced Model Notice] Session ${sessionId || 'unknown'}: Model '${model}' has no published pricing entry in catalog. Applied defensive fallback rate ($${(modelRateCheck.inputRate * 1e6).toFixed(2)}/$${(modelRateCheck.outputRate * 1e6).toFixed(2)}/1M). Flagged in prompt_logs.`);
    }

    const inputTokens = Number(rawInputTokens) + Number(wastedCheapInputTokens);
    const outputTokens = Number(rawOutputTokens) + Number(wastedCheapOutputTokens);
    const costUsd = Number(rawCostUsd) + Number(wastedCheapCostUsd);

    // Compute developer_turn_number based on logical user message change
    let developerTurnNumber = 1;
    try {
      const timeoutPromise = new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new Error('Turn DB Timeout')), 1500);
        if (timer && typeof timer.unref === 'function') timer.unref();
      });
      const queryPromise = query(
        `SELECT prompt_text, COALESCE(developer_turn_number, 1) AS turn_num 
         FROM public.prompt_logs 
         WHERE org_id = $1 AND session_id = $2 
         ORDER BY created_at DESC LIMIT 1`,
        [orgId, sessionId]
      );
      const priorTurnRes = await Promise.race([queryPromise, timeoutPromise]);

      if (priorTurnRes && priorTurnRes.rows && priorTurnRes.rows.length > 0) {
        const prevUserMsg = extractLatestUserMessage(priorTurnRes.rows[0].prompt_text);
        const currentUserMsg = extractLatestUserMessage(promptText);

        if (currentUserMsg && currentUserMsg !== prevUserMsg) {
          developerTurnNumber = Number(priorTurnRes.rows[0].turn_num) + 1;
        } else {
          developerTurnNumber = Number(priorTurnRes.rows[0].turn_num);
        }
      }
    } catch (err) {
      // Fail open to default developerTurnNumber = 1
    }

    const safePromptText = redactSecrets(promptText);
    const safeCompletionText = redactSecrets(completionText);

    const promptLogRes = await query(
      `INSERT INTO prompt_logs (
        org_id, developer_key_id, session_id, provider, model, 
        prompt_text, completion_text, input_tokens, output_tokens, cost_usd, project_name, cost_is_estimated,
        cache_read_tokens, cache_creation_tokens, attached_files_meta, developer_turn_number, context_compacted, batch_warning, cache_ttl
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      RETURNING id`,
      [
        orgId,
        developerKeyId,
        sessionId,
        provider,
        model,
        safePromptText,
        safeCompletionText,
        Number(inputTokens),
        Number(outputTokens),
        costUsd,
        projectName,
        true,
        Number(cacheReadTokens),
        Number(cacheCreationTokens),
        attachedFilesMeta ? JSON.stringify(attachedFilesMeta) : null,
        developerTurnNumber,
        Boolean(contextCompacted),
        batchWarning || null,
        cacheTtl || '5m'
      ]
    );
    const insertedPromptLogId = promptLogRes.rows[0]?.id || null;

    // Post-Stream Accounting: Record native provider token usage in rate limiter memory pool
    const totalTurnTokens = (Number(inputTokens) || 0) + (Number(outputTokens) || 0);
    if (orgId && totalTurnTokens > 0) {
      recordActualTokenUsage(orgId, totalTurnTokens);
    }

    if (routingRes && routingRes.isShadowMode) {
      logShadowRoutingAsync({
        orgId,
        developerKeyId,
        sessionId,
        promptLogId: insertedPromptLogId,
        reasonCode: routingRes.reasonCode,
        actualModel: originalModel,
        shadowTargetModel: routingRes.shadowTargetModel,
        inputTokens: Number(rawInputTokens || inputTokens || 0),
        outputTokens: Number(rawOutputTokens || outputTokens || 0),
        cacheReadTokens: Number(cacheReadTokens || 0),
        requestTimestamp
      }).catch(err => console.error('[Shadow Routing Trigger Error]:', err.message));
    }

    // Persist real exact turn usage to session cache for next turn's routing gate
    setSessionUsageCached(sessionId, {
      lastModel: model,
      lastProvider: provider,
      lastInputTokens: Number(rawInputTokens),
      lastOutputTokens: Number(rawOutputTokens),
      lastCacheReadTokens: Number(cacheReadTokens),
      lastCacheCreationTokens: Number(cacheCreationTokens)
    });

    // Evaluate Real-Time Skill Suggestions out-of-band (Disabled: pending real skill file validation)
    // const { evaluateRealtimeSkillSuggestion } = await import('../services/taskClassifier.js');
    // evaluateRealtimeSkillSuggestion({
    //   orgId,
    //   developerKeyId,
    //   sessionId,
    //   turnThreshold: 3
    // }).catch(e => console.warn('[Real-Time Skill Router Warning]:', e.message));

    // 1. Loop Detection & loop_resolutions writing (Disabled)
    // const sessionLogs = await query(
    //   `SELECT id, prompt_text, created_at 
    //    FROM prompt_logs 
    //    WHERE session_id = $1 
    //    ORDER BY created_at ASC`,
    //   [sessionId]
    // );
    // const { detectLoop } = await import('../services/loopDetector.js');
    // const detection = await detectLoop(sessionLogs.rows, orgId);
    // if (detection.isLoop) {
    //   const existingRes = await query(
    //     `SELECT id FROM loop_resolutions WHERE org_id = $1 AND session_id = $2`,
    //     [orgId, sessionId]
    //   );
    //   if (existingRes.rows.length === 0) {
    //     const promptIds = detection.loopPrompts.map(p => p.id);
    //     const statsRes = await query(
    //       `SELECT SUM(input_tokens + output_tokens) as total_tokens, SUM(cost_usd) as total_cost 
    //        FROM prompt_logs 
    //        WHERE id = ANY($1)`,
    //       [promptIds]
    //     );
    //     const totalWastedTokens = statsRes.rows[0]?.total_tokens || 0;
    //     const totalWastedCost = statsRes.rows[0]?.total_cost || 0.0;
    //     const loopDetails = {
    //       prompt_ids: promptIds,
    //       jaccard_scores: detection.jaccardScores,
    //       flagged_at: new Date().toISOString()
    //     };
    //     await query(
    //       `INSERT INTO loop_resolutions (
    //         org_id, session_id, developer_key_id, project_name, 
    //         loop_details, estimated_tokens_saved, estimated_cost_saved, status
    //       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
    //       ON CONFLICT (org_id, session_id, loop_sequence_number) DO NOTHING`,
    //       [
    //         orgId,
    //         sessionId,
    //         developerKeyId,
    //         projectName,
    //         JSON.stringify(loopDetails),
    //         Number(totalWastedTokens),
    //         Number(totalWastedCost)
    //       ]
    //     );
    //   }
    // }
  } catch (err) {
    // Fail-open: Catch and log database errors to stderr without breaking the gateway flow
    console.error('[SaaSCheck Proxy Logging Error] Fail-open catch:', err.message);
  }
}

// Extract prompt text in a standardized conversational JSON string
export function formatPromptText(body) {
  if (!body) return '';
  if (body.messages) {
    return JSON.stringify(body.messages);
  }
  if (body.input) {
    if (body.instructions) {
      return JSON.stringify({ instructions: body.instructions, input: body.input });
    }
    return typeof body.input === 'string' ? body.input : JSON.stringify(body.input);
  }
  if (body.contents) {
    return JSON.stringify(body.contents);
  }
  if (body.prompt) {
    return typeof body.prompt === 'string' ? body.prompt : JSON.stringify(body.prompt);
  }
  return '';
}

// Extract files and tools references from the request body JSON
export function extractFileReferences(body) {
  if (!body) return null;

  const items = [];
  const seen = new Set();

  function addItem(name, type, extra = {}) {
    if (!name || typeof name !== 'string') return;
    const key = `${type}:${name}`;
    if (!seen.has(key)) {
      seen.add(key);
      const isHeuristic = ['file_reference_xml', 'file_reference_comment'].includes(type);
      items.push({ 
        name, 
        type, 
        confidence: isHeuristic ? 'low' : 'high',
        ...extra 
      });
    }
  }

  // 1. Extract tools definitions
  if (Array.isArray(body.tools)) {
    for (const t of body.tools) {
      const toolName = t.function?.name || t.name;
      if (toolName) {
        addItem(toolName, 'tool_definition');
      }
    }
  }

  // 2. Extract tools from messages (calls/results)
  if (Array.isArray(body.messages)) {
    for (const msg of body.messages) {
      // OpenAI tool_calls
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          const toolName = tc.function?.name;
          if (toolName) {
            addItem(toolName, 'tool_call', { id: tc.id });
          }
        }
      }
      // OpenAI tool role
      if (msg.role === 'tool') {
        addItem(msg.name || msg.tool_call_id, 'tool_result_openai');
      }

      // Extract message content
      let text = '';
      if (typeof msg.content === 'string') {
        text = msg.content;
      } else if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block.type === 'text' && typeof block.text === 'string') {
            text += '\n' + block.text;
          }
          // Anthropic tool_use
          if (block.type === 'tool_use' && block.name) {
            addItem(block.name, 'tool_use', { id: block.id });
          }
          // Anthropic tool_result
          if (block.type === 'tool_result' && block.tool_use_id) {
            addItem(block.tool_use_id, 'tool_result_anthropic');
          }
        }
      }

      // Regex matches on prompt content text
      if (text) {
        // XML tags: <file path="...">, <file_content path="...">, <attached_file name="...">, etc.
        const fileTagRegex = /<(?:attached_)?file(?:_content)?\s+(?:path|name)="([^"]+)"/gi;
        let match;
        while ((match = fileTagRegex.exec(text)) !== null) {
          addItem(match[1], 'file_reference_xml');
        }

        // Filepath comments: // filepath: ... or # filepath: ...
        const commentRegex = /(?:\/\/\s*filepath:\s*|#\s*filepath:\s*)([a-zA-Z0-9_\-\.\/]+)/gi;
        while ((match = commentRegex.exec(text)) !== null) {
          addItem(match[1], 'file_reference_comment');
        }
      }
    }
  }

  // 3. Extract custom files array at top level
  if (Array.isArray(body.files)) {
    for (const f of body.files) {
      const fileName = f.name || f.path || (typeof f === 'string' ? f : null);
      if (fileName) {
        addItem(fileName, 'file_attachment_array');
      }
    }
  }

  return items.length > 0 ? items : null;
}

// Helper to determine session id (30-min window)
async function getOrCreateSession(developerKeyId, projectName) {
  try {
    const timeoutPromise = new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('Session DB Timeout')), 1500);
      if (timer && typeof timer.unref === 'function') timer.unref();
    });
    const queryPromise = query(
      `SELECT session_id, created_at FROM prompt_logs 
       WHERE developer_key_id = $1 AND project_name = $2 
       ORDER BY created_at DESC LIMIT 1`,
      [developerKeyId, projectName]
    );

    const res = await Promise.race([queryPromise, timeoutPromise]);

    if (res && res.rows && res.rows.length > 0) {
      const lastCreatedAt = new Date(res.rows[0].created_at).getTime();
      const diffMs = Date.now() - lastCreatedAt;
      if (diffMs < 30 * 60 * 1000) {
        return res.rows[0].session_id;
      }
    }
  } catch (err) {
    // Fail-open to new random UUID if DB query stalls or times out
  }
  return crypto.randomUUID();
}

/**
 * Resolves developer key auth and route metadata.
 * Performance & Serverless Cache Scope:
 * This in-memory pre-forward cache operates within Node's process memory (backendCache.js).
 * On Vercel / serverless deployments, cache hits occur on warm container invocations (reducing
 * pre-forward overhead from ~40ms down to <2ms). Cold starts instantiate a new process memory
 * space and bypass the in-memory cache, falling back safely to direct DB queries on first hit.
 *
 * Fail-Safe Behavior:
 * If the cache read itself throws or is unreachable, the system falls back directly to the
 * direct DB query path (fail-closed toward correctness).
 */
export async function resolveDevKeyAuth(virtualKey) {
  if (!virtualKey) return null;

  // 1. Try Cached Dev Key Auth First
  try {
    const cached = getDevKeyAuthCached(virtualKey);
    if (cached) return cached;
  } catch (cacheErr) {
    console.warn(`[DevKey Auth Cache Read Failure] Falling back to direct DB for key ${virtualKey.slice(0, 12)}...:`, cacheErr.message);
  }

  // 2. Direct DB Query Fallback Path
  const devKeyRes = await query(
    `SELECT dk.id as developer_key_id, dk.org_id, dk.status, dk.user_id, r.encrypted_upstream_api_key, r.upstream_base_url, r.compatibility_mode
     FROM developer_keys dk 
     JOIN proxy_routes r ON dk.proxy_route_id = r.id 
     WHERE dk.api_key = $1`,
    [virtualKey]
  );

  if (devKeyRes.rows.length === 0) {
    return null;
  }

  const authData = devKeyRes.rows[0];
  setDevKeyAuthCached(virtualKey, authData);
  return authData;
}

/**
 * Helper to check budget blockage.
 * Performance & Serverless Cache Scope:
 * Reduces pre-forward budget calculation overhead from 3 SQL SUM queries down to <1ms on warm hits.
 * Cold starts or cache read failures fall back to direct SQL calculation.
 */
export async function isBudgetExceededAndBlocked(orgId, userId = null) {
  if (!orgId) return false;

  // 1. Try Cached Budget Status First (Organization level)
  let orgBlocked = null;
  try {
    const cachedBlocked = getOrgBudgetBlockedCached(orgId);
    if (cachedBlocked === true) {
      return true; // Org is blocked, so everything is blocked
    }
    if (cachedBlocked === false) {
      orgBlocked = false;
    }
  } catch (cacheErr) {
    console.warn(`[Budget Cache Read Failure] Falling back to direct DB queries for org ${orgId}:`, cacheErr.message);
  }

  // 2. Direct DB Query Fallback Path for Org
  if (orgBlocked === null) {
    try {
      const orgRes = await query(
        'SELECT budget_threshold_usd::numeric, enforcement_mode FROM organizations WHERE id = $1',
        [orgId]
      );
      if (orgRes.rows.length === 0) {
        setOrgBudgetBlockedCached(orgId, false);
      } else {
        const { budget_threshold_usd: threshold, enforcement_mode: mode } = orgRes.rows[0];
        const thresholdVal = parseFloat(threshold || 0);

        if (thresholdVal > 0) {
          const infraRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1', [orgId]);
          const manualRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1', [orgId]);
          const proxyRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1', [orgId]);

          const totalSpend = Number(infraRes.rows[0].plane1_spend) + Number(manualRes.rows[0].manual_spend) + Number(proxyRes.rows[0].plane2_spend);
          if (totalSpend > thresholdVal) {
            triggerOrgBudgetAlertAsync({ orgId, currentSpend: totalSpend, budgetThreshold: thresholdVal, enforcementMode: mode });
            if (mode === 'block') {
              setOrgBudgetBlockedCached(orgId, true);
              return true;
            }
          }
        }
        setOrgBudgetBlockedCached(orgId, false);
      }
    } catch (err) {
      console.error('[Budget Check Error]:', err.message);
    }
  }

  // 3. Employee Level Budget Check
  if (userId) {
    try {
      const userRes = await query(
        'SELECT budget_limit::numeric as budget_limit, enforcement_mode FROM user_roles WHERE user_id = $1 AND workspace_id = $2',
        [userId, orgId]
      );
      
      if (userRes.rows.length > 0) {
        const { budget_limit, enforcement_mode: enforcementMode } = userRes.rows[0];
        const userThreshold = parseFloat(budget_limit || 0);
        
        if (userThreshold > 0) {
          const userProxyRes = await query(
            'SELECT COALESCE(SUM(pl.cost_usd), 0)::numeric as proxy_spend FROM prompt_logs pl JOIN developer_keys dk ON pl.developer_key_id = dk.id WHERE dk.user_id = $1 AND pl.org_id = $2',
            [userId, orgId]
          );
          const userManualRes = await query(
            'SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE user_id = $1 AND org_id = $2',
            [userId, orgId]
          );
          
          const totalUserSpend = Number(userProxyRes.rows[0].proxy_spend) + Number(userManualRes.rows[0].manual_spend);
          
          if (totalUserSpend > userThreshold) {
            triggerEmployeeBudgetAlertAsync({ orgId, userId, currentSpend: totalUserSpend, budgetLimit: userThreshold, enforcementMode });
            if (enforcementMode === 'block') {
              return true; // User is blocked
            }
          }
        }
      }
    } catch (err) {
      console.error('[Employee Budget Check Error]:', err.message);
    }
  }

  return false;
}

// Helper to copy and sanitize response headers from upstream to client
export function sendSanitizedUpstreamResponse(res, upstreamResponse, rawBody, extraHeaders = {}) {
  res.status(upstreamResponse.status);
  
  for (const [key, value] of upstreamResponse.headers.entries()) {
    const k = key.toLowerCase();
    if (
      k === 'content-encoding' || 
      k === 'transfer-encoding' || 
      k === 'content-length' || 
      k === 'connection' || 
      k === 'keep-alive'
    ) {
      continue;
    }
    res.set(key, value);
  }

  for (const [key, value] of Object.entries(extraHeaders)) {
    res.set(key, value);
  }

  if (!res.get('Content-Type')) {
    res.set('Content-Type', upstreamResponse.headers.get('content-type') || 'application/json');
  }

  res.send(rawBody);
}

// Helper to sanitize stream headers
export function getSanitizedStreamHeaders(upstreamResponse, extraHeaders = {}) {
  const streamHeaders = {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    ...extraHeaders
  };
  
  for (const [key, value] of upstreamResponse.headers.entries()) {
    const k = key.toLowerCase();
    if (
      k === 'content-encoding' || 
      k === 'transfer-encoding' || 
      k === 'content-length' || 
      k === 'connection' || 
      k === 'keep-alive' ||
      k === 'content-type' ||
      k === 'cache-control'
    ) {
      continue;
    }
    streamHeaders[key] = value;
  }
  return streamHeaders;
}

// 1. OpenAI-Compatible Proxy Endpoint
router.post(['/proxy/openai-compatible/*', '/proxy/openai/*'], async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const xApiKey = req.headers['x-api-key'] || req.headers['api-key'] || '';
  let virtualKey = '';
  if (authHeader.startsWith('Bearer ')) {
    virtualKey = authHeader.slice(7).trim();
  } else if (authHeader) {
    virtualKey = authHeader.trim();
  } else if (xApiKey) {
    virtualKey = xApiKey.trim();
  }

  if (!virtualKey) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid Authorization header' });
  }

  try {
    const devKeyData = await resolveDevKeyAuth(virtualKey);
    if (!devKeyData) {
      return res.status(401).json({ error: 'Unauthorized: Invalid developer API key' });
    }

    if (devKeyData.status === 'revoked') {
      return res.status(401).json({
        error: {
          code: 401,
          message: 'Developer API key has been revoked. Contact your workspace administrator.',
          status: 'KEY_REVOKED'
        }
      });
    }
    const { developer_key_id: developerKeyId, org_id: orgId, user_id: userId, encrypted_upstream_api_key: encryptedUpstreamApiKey, upstream_base_url: upstreamBaseUrl, compatibility_mode: compatibilityMode } = devKeyData;
    req.keyData = devKeyData;

    // Task 2: High-Performance Pre-Request Rate Limiter Gate (<1ms execution)
    const rateLimitCheck = checkOrgRateLimit(orgId);
    res.setHeader('X-RateLimit-Limit-Requests', '60');
    res.setHeader('X-RateLimit-Remaining-Requests', String(rateLimitCheck.remainingRequests));
    res.setHeader('X-RateLimit-Limit-Tokens', '50000');
    res.setHeader('X-RateLimit-Remaining-Tokens', String(rateLimitCheck.remainingTokens));

    if (!rateLimitCheck.allowed) {
      res.setHeader('Retry-After', String(rateLimitCheck.retryAfterSeconds));
      return res.status(429).json({
        error: {
          message: `Too Many Requests: ${rateLimitCheck.reason}. Please back off and retry.`,
          type: 'rate_limit_exceeded',
          code: 429,
          retry_after_seconds: rateLimitCheck.retryAfterSeconds
        }
      });
    }

    // Validate compatibility mode
    if (compatibilityMode !== 'openai-compatible') {
      return res.status(400).json({ error: `Bad Request: Key compatibility mode is ${compatibilityMode}, but route is openai-compatible.` });
    }

    // Check budget limit block
    const isBlocked = await isBudgetExceededAndBlocked(orgId, userId);
    if (isBlocked) {
      return res.status(429).json({ error: 'Budget threshold exceeded — contact your admin' });
    }

    const realApiKey = decrypt(encryptedUpstreamApiKey);
    const projectName = req.headers['x-project-name'] || req.headers['x-project-path'] || 'default-project';
    const sessionId = await getOrCreateSession(developerKeyId, projectName);

    const originalModel = req.body.model || 'unknown-model';
    const promptText = formatPromptText(req.body);
    const attachedFilesMeta = extractFileReferences(req.body);

    // Batch API Opt-In Path (v1)
    const isBatchRequested = Boolean(
      req.headers['x-saascheck-batch'] === 'true' || 
      req.headers['x-saascheck-execution'] === 'batch'
    );
    const batchCallbackUrl = req.headers['x-saascheck-batch-callback'] || null;
    const provider = getProviderForModel(originalModel);

    if (isBatchRequested) {
      if (isBatchSupportedProvider(provider)) {
        // 1. OpenAI / Anthropic / Gemini: Batch API Supported -> Return 202 Accepted immediately
        const batchJob = await createBatchJobRecord({
          orgId,
          developerKeyId,
          sessionId,
          provider,
          actualModel: originalModel,
          reqBody: req.body,
          callbackUrl: batchCallbackUrl
        });

        res.set('X-SaaSCheck-Batch-Status', 'submitted_async');
        return res.status(202).json(batchJob);
      }

      if (provider === 'deepseek') {
        // 2. DeepSeek: Native Off-Peak Synchronous Execution
        res.set('X-SaaSCheck-Batch-Status', 'synchronous_offpeak_applied');
      } else {
        // 3. Moonshot / Zhipu (GLM) / Unsupported: Synchronous Fallback with Warning
        const warningMsg = `Provider '${provider}' does not support Async Batch API v1. Request processed synchronously at standard rates.`;
        res.set('X-SaaSCheck-Batch-Warning', warningMsg);
        req.batchWarning = 'unsupported_provider_fallback_synchronous';
      }
    }

    const incomingReasoning = extractCanonicalReasoning(req.body);

    // Shared routing timeout budget (250ms total)
    const routingDeadline = Date.now() + 250;
    const sessionUsage = await getSessionUsageWithTimeout(sessionId, Math.min(75, Math.max(10, routingDeadline - Date.now())));

    // Pre-forward Model Auto-Routing Evaluation (when enabled = true)
    let model = originalModel;
    const routingRes = await resolveModelRouting({
      orgId,
      developerKeyId,
      promptText,
      actualModel: originalModel,
      options: {
        reqBody: req.body,
        hasReasoningIntent: Boolean(incomingReasoning),
        reasoningEffort: incomingReasoning?.effort || null,
        sessionUsage,
        routingDeadline
      },
      compatibilityMode: compatibilityMode || 'openai-compatible'
    });

    if (routingRes.shouldRoute && routingRes.targetModel) {
      model = routingRes.targetModel;
      req.body.model = model; // REWRITE req.body.model before fetch!
      console.log(`[Model Auto-Router] Session ${sessionId}: Auto-routed '${originalModel}' -> '${model}' (Complexity: ${routingRes.complexityScore}, Method: ${routingRes.method})`);
    }

    // Standalone Response Cache Pipeline Evaluation (Exact & 0.83 Static Semantic)
    const cacheResult = await tryServeFromResponseCache(req, res, {
      orgId,
      model,
      provider: getProviderForModel(model),
      category: routingRes?.category || 'general'
    });

    if (cacheResult.hit) {
      return; // Request fully served from cache! Zero upstream calls made!
    }

    // Feature 1: Pre-forward thinking/reasoning mode warning check (Non-blocking notification)
    const thinkingCheck = detectThinkingModeOverhead(req.body, promptText);
    if (thinkingCheck.isOverhead) {
      console.warn(`[Reasoning-Mode Overhead Warning] Session ${sessionId}: ${thinkingCheck.reason}`);
    }

    const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';

    // Quality Feedback Tracker: Check if incoming prompt indicates rapid retry after recent canary downgrade (<120s)
    checkCanaryQualityFeedback({
      orgId,
      developerKeyId,
      clientIp,
      promptText
    });

    // Reasoning-Effort Optimization (5% Live Canary + Shadow Mode Logging)
    let isCanaryApplied = false;
    const rawHeuristic = classifyComplexityHeuristic(promptText);
    const effectiveComplexity = (typeof routingRes?.complexityScore === 'number' && routingRes.complexityScore > 0)
      ? routingRes.complexityScore
      : (typeof rawHeuristic === 'object' ? (rawHeuristic?.complexityScore || 2) : (Number(rawHeuristic) || 2));
    const taskCat = routingRes?.category || classifyTaskCategory(promptText);

    if (incomingReasoning) {
      try {
        const reasoningDecision = getOptimizedReasoningEffort({
          complexityScore: effectiveComplexity,
          canonicalReasoning: incomingReasoning,
          reqBody: req.body,
          promptText,
          clientTierHint: originalModel
        });
        
        if (reasoningDecision.isOptimized) {
          // Task 5: 5% Live Canary eligibility (non-coding 'general' task category only)
          const forceCanaryHeader = req.headers['x-saascheck-canary-force'];
          const isCanary = isCanaryReasoningEligible({
            taskCategory: taskCat,
            sessionId,
            forceCanary: forceCanaryHeader ? (forceCanaryHeader === 'true') : null
          });

          if (isCanary) {
            isCanaryApplied = true;
            req.body = applyOptimizedReasoningToPayload(req.body, reasoningDecision.optimizedReasoning, 'openai');
            res.setHeader('X-SaaSCheck-Optimized-Reasoning', 'true');
            console.log(`[Canary Reasoning Optimizer Applied] Session ${sessionId || 'unknown'}: Downgraded effort from '${reasoningDecision.originalReasoning?.effort}' to '${reasoningDecision.optimizedReasoning?.effort}' on live payload. Injected tracking header.`);

            // Register 120-second tracking event (isolated by org_id + developer_key_id + client_ip)
            registerCanaryEvent({
              orgId,
              developerKeyId,
              clientIp,
              promptText,
              decision: reasoningDecision,
              sessionId
            });
          } else {
            console.log(`[Shadow Reasoning Optimizer] Session ${sessionId || 'unknown'}: Would downgrade effort from '${reasoningDecision.originalReasoning?.effort}' to '${reasoningDecision.optimizedReasoning?.effort}' (Saved ~${reasoningDecision.estimatedTokenSavings} tokens. Reason: ${reasoningDecision.reasonCode})`);
          }
        }
        
        logShadowReasoningEffortAsync({
          orgId,
          developerKeyId,
          sessionId,
          promptLogId: null,
          complexityScore: effectiveComplexity,
          clientTierHint: originalModel,
          decision: reasoningDecision
        });
      } catch (reasoningErr) {
        console.error(`[Reasoning Optimizer Error] Session ${sessionId || 'unknown'}:`, reasoningErr.message);
      }
    }

    const trailingPath = req.params[0] || '';
    let cleanPath = trailingPath.startsWith('/') ? trailingPath.slice(1) : trailingPath;

    // Normalize base URL (strip trailing /)
    let cleanBase = upstreamBaseUrl.replace(/\/+$/, '');

    if (cleanBase.endsWith('/v1') && cleanPath.startsWith('v1/')) {
      cleanBase = cleanBase.slice(0, -3);
    } else if (cleanBase.includes('generativelanguage.googleapis.com') && cleanBase.endsWith('/openai') && cleanPath.startsWith('v1/')) {
      cleanPath = cleanPath.slice(3);
    } else if (!cleanBase.endsWith('/v1') && !cleanBase.endsWith('/openai') && (cleanPath.startsWith('chat/completions') || cleanPath.startsWith('responses'))) {
      cleanPath = 'v1/' + cleanPath;
    }

    const queryString = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    let upstreamUrl = `${cleanBase}/${cleanPath}${queryString}`;

    let outgoingBody = req.body;
    let headers = { 'content-type': 'application/json' };
    const targetProvider = getProviderForModel(model);

    // Compute reasoning status header & log degradation if target model lacks reasoning support
    let reasoningStatus = 'native';
    if (incomingReasoning) {
      if (!modelSupportsReasoning(model)) {
        reasoningStatus = 'degraded';
        console.warn(`[Proxy Reasoning Degradation Warning] Session ${sessionId}: Request requested reasoning (${incomingReasoning.effort}) but target model '${model}' does not support reasoning parameters.`);
      } else if (targetProvider !== 'openai') {
        reasoningStatus = 'mapped';
      } else {
        reasoningStatus = 'native';
      }
    }
    res.set('x-saascheck-reasoning-status', reasoningStatus);
    const extraResponseHeaders = { 
      'x-saascheck-reasoning-status': reasoningStatus,
      ...(isCanaryApplied ? { 'x-saascheck-optimized-reasoning': 'true' } : {})
    };

    let wasContextCompacted = false;
    let compactionTelemetry = null;
    let diffEvents = [];

    // Evaluate Diff-Based Context Reconstruction eligibility and apply diffs
    try {
      const isDiffEligible = await isDiffOptimizerEligible(orgId, developerKeyId);
      if (isDiffEligible) {
        const diffResult = reconstructDiffContext(sessionId, outgoingBody, {
          turnNumber: sessionUsage?.turnCount || 1
        });
        if (diffResult && diffResult.transformedBody) {
          outgoingBody = diffResult.transformedBody;
          diffEvents = diffResult.telemetryEvents;
        }
      }
    } catch (diffErr) {
      console.warn(`[Diff Context Proxy Fail-Open] Session ${sessionId}: ${diffErr.message}`);
    }

    // Evaluate Context Compaction eligibility and apply model-graded compaction
    try {
      const isCompEligible = await isCompactionEligible(orgId, developerKeyId);
      if (isCompEligible) {
        const compResult = await compactSessionContext(sessionId, outgoingBody, {
          turnNumber: sessionUsage?.turnCount || 1,
          previousModel: sessionUsage?.lastModel || null,
          currentModel: model,
          isRoutingTransition: Boolean(sessionUsage?.lastModel && sessionUsage.lastModel !== model)
        });
        if (compResult && compResult.wasCompacted && compResult.transformedBody) {
          outgoingBody = compResult.transformedBody;
          wasContextCompacted = true;
          compactionTelemetry = compResult.telemetry;
        }
      }
    } catch (compErr) {
      console.warn(`[Context Compaction Proxy Fail-Open] Session ${sessionId}: ${compErr.message}`);
    }

    if (targetProvider === 'anthropic' && !cleanBase.includes('anthropic.com')) {
      outgoingBody = hubRequestToAnthropic(req.body);
      headers['x-api-key'] = realApiKey;
      headers['anthropic-version'] = req.headers['anthropic-version'] || '2023-06-01';
      if (cleanBase.endsWith('/v1')) {
        upstreamUrl = `${cleanBase}/messages`;
      } else {
        upstreamUrl = `${cleanBase}/v1/messages`;
      }
    } else if (targetProvider === 'google' && !cleanBase.endsWith('/openai')) {
      outgoingBody = hubRequestToGemini(req.body);
      const streamMethod = req.body.stream ? 'streamGenerateContent' : 'generateContent';
      const geminiModel = model.replace(/^google\//, '');
      const sseParam = req.body.stream ? '&alt=sse' : '';
      const googleBase = (cleanBase.includes('127.0.0.1') || cleanBase.includes('localhost'))
        ? cleanBase
        : 'https://generativelanguage.googleapis.com';
      upstreamUrl = `${googleBase}/v1beta/models/${geminiModel}:${streamMethod}?key=${realApiKey}${sseParam}`;
    } else {
      headers = {
        'content-type': req.headers['content-type'] || 'application/json',
        'authorization': `Bearer ${realApiKey}`
      };
      if (req.headers['anthropic-version']) {
        headers['anthropic-version'] = req.headers['anthropic-version'];
      }
    }

    const controller = new AbortController();
    let clientAborted = false;

    const onClientClose = () => {
      if (!res.writableEnded) {
        clientAborted = true;
        console.warn(`[Proxy Stream Abort] Client disconnected mid-stream for session ${sessionId}. Aborting upstream fetch.`);
        controller.abort();
      }
    };

    res.on('close', onClientClose);

    let upstreamResponse;
    let wasEscalated = false;
    let escalationMissReason = null;
    let wastedCheapInputTokens = 0;
    let wastedCheapOutputTokens = 0;
    let wastedCheapCostUsd = 0.0;
    let initialChunkValue = null;

    const timeoutId = setTimeout(() => controller.abort(), 30000);
    if (timeoutId && typeof timeoutId.unref === 'function') timeoutId.unref();
    try {
      upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(outgoingBody),
        signal: controller.signal
      });
    } catch (fetchErr) {
      res.off('close', onClientClose);
      if (fetchErr.name === 'AbortError' || clientAborted) {
        console.warn(`[Proxy Upstream Aborted] Upstream fetch aborted for session ${sessionId}`);
        return;
      }
      throw fetchErr;
    } finally {
      clearTimeout(timeoutId);
    }

    let activeReader = null;

    // PART A: Pre-stream quick check for auto-routed requests (catches initial refusals/failures before token delivery)
    if (routingRes.shouldRoute && routingRes.targetModel && req.body.stream) {
      const initialDecoder = new TextDecoder();
      activeReader = upstreamResponse.body.getReader();
      let firstChunkResult;
      try {
        firstChunkResult = await activeReader.read();
      } catch (e) {
        firstChunkResult = { done: true, value: null };
      }

      const initialChunkText = firstChunkResult.value ? initialDecoder.decode(firstChunkResult.value, { stream: true }) : '';
      const refusalCheck = detectInitialRefusalOrFailure(initialChunkText, upstreamResponse.status);

      if (refusalCheck.isRefusal) {
        // PRE-STREAM REFUSAL/FAILURE DETECTED: CANCEL CHEAP MODEL & ESCALATE TO ORIGINAL MODEL!
        try { await activeReader.cancel(); } catch (e) {}
        activeReader = null;

        wastedCheapInputTokens = Math.max(100, Math.ceil(promptText.length / 4));
        wastedCheapOutputTokens = Math.max(10, Math.ceil(initialChunkText.length / 4));
        wastedCheapCostUsd = calculateCost(routingRes.targetModel, wastedCheapInputTokens, wastedCheapOutputTokens, 0, 0, 'openai');

        console.warn(`[Cascade Escalation] Session ${sessionId}: Cheap model '${routingRes.targetModel}' refused/failed (${refusalCheck.reason}). Re-issuing to original model '${originalModel}'.`);

        req.body.model = originalModel;
        model = originalModel;
        wasEscalated = true;
        escalationMissReason = refusalCheck.reason;
        if (activeReader) {
          try { await activeReader.cancel(); } catch (e) {}
        }
        initialChunkValue = null;
        activeReader = null;

        // Re-issue call to original model with fresh controller
        const escalationController = new AbortController();
        const onEscalationClose = () => escalationController.abort();
        res.on('close', onEscalationClose);

        try {
          const reqBodyStr = JSON.stringify(req.body);
          upstreamResponse = await fetch(upstreamUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'content-length': String(Buffer.byteLength(reqBodyStr)),
              'authorization': `Bearer ${realApiKey}`
            },
            body: reqBodyStr,
            signal: escalationController.signal
          });
        } catch (escalationFetchErr) {
          res.off('close', onEscalationClose);
          console.error(`[Cascade Escalation Error] Session ${sessionId}: Re-issued call to original model failed:`, escalationFetchErr.message);

          logRoutingDecisionAsync({
            orgId,
            developerKeyId,
            sessionId,
            category: routingRes.category,
            originalModel,
            finalModel: originalModel,
            wasAutoRouted: true,
            complexityScore: routingRes.complexityScore,
            routingMiss: true,
            escalatedToOriginal: true,
            missReason: 'escalation_also_failed',
            wastedCheapCostUsd,
            wastedCheapTokens: wastedCheapInputTokens + wastedCheapOutputTokens
          });

          return res.status(502).json({ error: 'Proxy Cascade Escalation Error: Upstream service unavailable on original model fallback.' });
        }

        if (!upstreamResponse.ok) {
          res.off('close', onClientClose);
          const errorText = await upstreamResponse.text();
          console.error(`[Cascade Escalation Error] Session ${sessionId}: Re-issued call to original model returned HTTP ${upstreamResponse.status}`);

          logRoutingDecisionAsync({
            orgId,
            developerKeyId,
            sessionId,
            category: routingRes.category,
            originalModel,
            finalModel: originalModel,
            wasAutoRouted: true,
            complexityScore: routingRes.complexityScore,
            routingMiss: true,
            escalatedToOriginal: true,
            missReason: 'escalation_also_failed',
            wastedCheapCostUsd,
            wastedCheapTokens: wastedCheapInputTokens + wastedCheapOutputTokens
          });

          return res.status(upstreamResponse.status).set('Content-Type', upstreamResponse.headers.get('content-type') || 'application/json').send(errorText);
        }
      } else {
        // Initial chunk is valid! Save initial chunk to stream loop
        initialChunkValue = firstChunkResult.value;
      }
    }

    if (!upstreamResponse.ok) {
      res.off('close', onClientClose);
      const errorText = await upstreamResponse.text();
      return res.status(upstreamResponse.status)
        .set('Content-Type', upstreamResponse.headers.get('content-type') || 'application/json')
        .send(errorText);
    }

    if (req.body.stream) {
      const streamHeaders = getSanitizedStreamHeaders(upstreamResponse, extraResponseHeaders);
      res.writeHead(upstreamResponse.status, streamHeaders);

      let fullCompletionText = '';
      let aggregatedUsage = null;
      let streamFinishReason = null;
      let streamChunkCount = 0;

      if (targetProvider === 'google' && upstreamUrl.includes('models/')) {
        const streamTransform = new GeminiToHubSseTransform();
        streamTransform.pipe(res);

        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;

        const endPromise = new Promise(r => {
          streamTransform.once('end', r);
          streamTransform.once('finish', r);
        });
        try {
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;
            if (value) streamTransform.write(decoder.decode(value, { stream: true }));
          }
        } catch (e) {
        } finally {
          streamTransform.end();
        }

        await endPromise;
        fullCompletionText = streamTransform.getFullText();
        aggregatedUsage = streamTransform.getAggregatedUsage();
      } else if (targetProvider === 'anthropic' && upstreamUrl.includes('messages')) {
        const streamTransform = new AnthropicToHubSseTransform();
        streamTransform.pipe(res);

        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;

        const endPromise = new Promise(r => {
          streamTransform.once('end', r);
          streamTransform.once('finish', r);
        });
        try {
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;
            if (value) streamTransform.write(decoder.decode(value, { stream: true }));
          }
        } catch (e) {
        } finally {
          streamTransform.end();
        }

        await endPromise;
        fullCompletionText = streamTransform.getFullText();
        aggregatedUsage = streamTransform.getAggregatedUsage();
      } else {
        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;
        let sseBuffer = '';
        streamChunkCount = 0;

        try {
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;

            streamChunkCount++;

            if (!res.writableEnded) {
              res.write(value);
            }

            try {
              sseBuffer += decoder.decode(value, { stream: true });
              const lines = sseBuffer.split('\n');
              sseBuffer = lines.pop() || '';
              for (const line of lines) {
                const trimmed = line.trim();
                if (trimmed.startsWith('data: ')) {
                  const dataStr = trimmed.slice(6);
                  if (dataStr === '[DONE]') continue;
                  try {
                    const parsed = JSON.parse(dataStr);
                    // 1. Chat Completions format
                    if (parsed.choices?.[0]?.delta?.content) {
                      fullCompletionText += parsed.choices[0].delta.content;
                    }
                    if (parsed.choices?.[0]?.finish_reason) {
                      streamFinishReason = parsed.choices[0].finish_reason;
                    }
                    if (parsed.usage) {
                      aggregatedUsage = parsed.usage;
                    }

                    // 2. Responses API format
                    if (parsed.type === 'response.output_text.delta' && typeof parsed.delta === 'string') {
                      fullCompletionText += parsed.delta;
                    } else if (parsed.type === 'response.completed') {
                      if (parsed.response?.usage) {
                        aggregatedUsage = parsed.response.usage;
                      }
                      if (parsed.response?.status) {
                        streamFinishReason = parsed.response.status;
                      }
                    } else if (parsed.type === 'response.failed') {
                      streamFinishReason = 'failed';
                    } else if (parsed.type === 'response.incomplete') {
                      streamFinishReason = 'incomplete';
                    }
                  } catch (e) {
                    // Ignore parser issues on partial event chunks
                  }
                }
              }
            } catch (err) {
              // Fail-open response parsing error
            }
          }
          if (sseBuffer.trim().startsWith('data: ')) {
            const dataStr = sseBuffer.trim().slice(6);
            if (dataStr !== '[DONE]') {
              try {
                const parsed = JSON.parse(dataStr);
                if (parsed.choices?.[0]?.delta?.content) {
                  fullCompletionText += parsed.choices[0].delta.content;
                }
                if (parsed.type === 'response.output_text.delta' && typeof parsed.delta === 'string') {
                  fullCompletionText += parsed.delta;
                } else if (parsed.type === 'response.completed') {
                  if (parsed.response?.usage) {
                    aggregatedUsage = parsed.response.usage;
                  }
                  if (parsed.response?.status) {
                    streamFinishReason = parsed.response.status;
                  }
                }
              } catch (e) {}
            }
          }
        } catch (streamErr) {
          if (streamErr.name === 'AbortError' || clientAborted) {
            console.warn(`[Proxy Stream Aborted Mid-Read] Session ${sessionId} aborted mid-read. Logging partial output (${fullCompletionText.length} chars).`);
          } else {
            console.error('[Proxy Stream Read Error]:', streamErr.message);
          }
        } finally {
          res.off('close', onClientClose);
        }
      }
      if (!res.writableEnded) {
        res.end();
      }

      console.log(`[DEBUG STREAM COMPLETE] Session ${sessionId}, shouldRoute: ${routingRes.shouldRoute}, wasEscalated: ${wasEscalated}`);

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'openai',
        model,
        promptText,
        completionText: fullCompletionText,
        usage: aggregatedUsage,
        projectName,
        attachedFilesMeta,
        wastedCheapInputTokens,
        wastedCheapOutputTokens,
        wastedCheapCostUsd,
        contextCompacted: wasContextCompacted,
        chunkCount: streamChunkCount
      });

      if (diffEvents && diffEvents.length > 0) {
        logDiffContextTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          telemetryEvents: diffEvents
        });
      }

      if (compactionTelemetry && compactionTelemetry.wasCompacted) {
        logContextCompactionTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          turnsCompacted: compactionTelemetry.turnsCompacted || 0,
          originalTokens: compactionTelemetry.originalTokens || 0,
          summaryTokens: compactionTelemetry.summaryTokens || 0,
          tokensSaved: compactionTelemetry.tokensSaved || 0,
          groundingPassed: compactionTelemetry.groundingPassed || false,
          groundingDetails: compactionTelemetry.details || {},
          triggerType: compactionTelemetry.triggerType || 'token_threshold'
        });
      }

      // PART B: Post-stream validation (async out-of-band telemetry only)
      if (routingRes.shouldRoute) {
        const postCheck = validatePostStreamOutput({ promptText, completionText: fullCompletionText, finishReason: streamFinishReason });
        const finalMiss = wasEscalated || postCheck.isMiss;
        const finalMissReason = wasEscalated ? escalationMissReason : postCheck.missReason;

        await logRoutingDecisionAsync({
          orgId,
          developerKeyId,
          sessionId,
          category: routingRes.category,
          originalModel,
          finalModel: model,
          wasAutoRouted: true,
          complexityScore: routingRes.complexityScore,
          routingMiss: finalMiss,
          escalatedToOriginal: wasEscalated,
          missReason: finalMissReason,
          wastedCheapCostUsd,
          wastedCheapTokens: wastedCheapInputTokens + wastedCheapOutputTokens
        });
      }

      if (cacheResult?.isEligible && fullCompletionText) {
        const formattedResponseBody = {
          id: `chatcmpl-${Date.now()}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, message: { role: 'assistant', content: fullCompletionText }, finish_reason: streamFinishReason || 'stop' }],
          usage: aggregatedUsage || { prompt_tokens: Math.ceil(promptText.length / 4), completion_tokens: Math.ceil(fullCompletionText.length / 4), total_tokens: Math.ceil(promptText.length / 4) + Math.ceil(fullCompletionText.length / 4) }
        };
        saveCompletionToResponseCache(orgId, req.body, formattedResponseBody, formattedResponseBody.usage.total_tokens);
      }
    } else {
      // Pure passthrough non-streaming response
      let rawBody = '';
      if (initialChunkValue) {
        const decoder = new TextDecoder();
        rawBody += decoder.decode(initialChunkValue, { stream: true });
      }
      if (activeReader) {
        const decoder = new TextDecoder();
        try {
          while (true) {
            const { done, value } = await activeReader.read();
            if (done) break;
            if (value) rawBody += decoder.decode(value, { stream: true });
          }
        } catch (e) {}
      } else {
        rawBody = await upstreamResponse.text();
      }

      let responseData = {};
      try {
        responseData = JSON.parse(rawBody);
      } catch (e) {
        // Fail-open parsed copy fallback
      }

      if (targetProvider === 'anthropic' && upstreamUrl.includes('messages')) {
        responseData = anthropicResponseToHub(responseData, model);
        rawBody = JSON.stringify(responseData);
      } else if (targetProvider === 'google' && upstreamUrl.includes('models/')) {
        responseData = geminiResponseToHub(responseData, model);
        rawBody = JSON.stringify(responseData);
      }

      sendSanitizedUpstreamResponse(res, upstreamResponse, rawBody, extraResponseHeaders);

      let completionText = responseData.choices?.[0]?.message?.content || '';
      if (!completionText && responseData.output_text !== undefined) {
        completionText = responseData.output_text || '';
      } else if (!completionText && Array.isArray(responseData.output)) {
        completionText = responseData.output
          .flatMap(item => item.content || [])
          .filter(c => c && (c.type === 'output_text' || c.text))
          .map(c => c.text || (typeof c === 'string' ? c : ''))
          .join('');
      }
      const finishReason = responseData.choices?.[0]?.finish_reason || responseData.status || null;

      if (cacheResult?.isEligible && responseData && (responseData.choices || responseData.id)) {
        const totTokens = responseData.usage?.total_tokens || Math.ceil(promptText.length / 4) + Math.ceil(completionText.length / 4);
        saveCompletionToResponseCache(orgId, req.body, responseData, totTokens);
      }

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'openai',
        model,
        promptText,
        completionText,
        usage: responseData.usage || null,
        projectName,
        attachedFilesMeta,
        wastedCheapInputTokens,
        wastedCheapOutputTokens,
        wastedCheapCostUsd,
        contextCompacted: wasContextCompacted
      });

      if (diffEvents && diffEvents.length > 0) {
        logDiffContextTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          telemetryEvents: diffEvents
        });
      }

      if (compactionTelemetry && compactionTelemetry.wasCompacted) {
        logContextCompactionTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          turnsCompacted: compactionTelemetry.turnsCompacted || 0,
          originalTokens: compactionTelemetry.originalTokens || 0,
          summaryTokens: compactionTelemetry.summaryTokens || 0,
          tokensSaved: compactionTelemetry.tokensSaved || 0,
          groundingPassed: compactionTelemetry.groundingPassed || false,
          groundingDetails: compactionTelemetry.details || {},
          triggerType: compactionTelemetry.triggerType || 'token_threshold'
        });
      }

      if (routingRes.shouldRoute) {
        const postCheck = validatePostStreamOutput({ promptText, completionText, finishReason });
        const finalMiss = wasEscalated || postCheck.isMiss;
        const finalMissReason = wasEscalated ? escalationMissReason : postCheck.missReason;

        logRoutingDecisionAsync({
          orgId,
          developerKeyId,
          sessionId,
          category: routingRes.category,
          originalModel,
          finalModel: model,
          wasAutoRouted: true,
          complexityScore: routingRes.complexityScore,
          routingMiss: finalMiss,
          escalatedToOriginal: wasEscalated,
          missReason: finalMissReason,
          wastedCheapCostUsd,
          wastedCheapTokens: wastedCheapInputTokens + wastedCheapOutputTokens
        });
      }
    }
  } catch (err) {
    console.error('[OpenAI Proxy Error]:', err.message, err.stack, err.cause);
    return res.status(502).json({ error: `Bad Gateway: ${err.message}` });
  }
});

// 2. Anthropic-Compatible Proxy Endpoint
router.post(['/proxy/anthropic-compatible/*', '/proxy/anthropic/*'], async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const xApiKey = req.headers['x-api-key'] || '';
  let virtualKey = '';
  if (authHeader.startsWith('Bearer ')) {
    virtualKey = authHeader.slice(7).trim();
  } else if (xApiKey) {
    virtualKey = xApiKey.trim();
  }

  if (!virtualKey) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid API key' });
  }

  try {
    const devKeyData = await resolveDevKeyAuth(virtualKey);
    if (!devKeyData) {
      return res.status(401).json({ error: 'Unauthorized: Invalid developer API key' });
    }

    if (devKeyData.status === 'revoked') {
      return res.status(401).json({
        error: {
          code: 401,
          message: 'Developer API key has been revoked. Contact your workspace administrator.',
          status: 'KEY_REVOKED'
        }
      });
    }
    const { developer_key_id: developerKeyId, org_id: orgId, user_id: userId, encrypted_upstream_api_key: encryptedUpstreamApiKey, upstream_base_url: upstreamBaseUrl, compatibility_mode: compatibilityMode } = devKeyData;
    req.keyData = devKeyData;

    // Task 2: High-Performance Pre-Request Rate Limiter Gate (<1ms execution)
    const rateLimitCheck = checkOrgRateLimit(orgId);
    res.setHeader('X-RateLimit-Limit-Requests', '60');
    res.setHeader('X-RateLimit-Remaining-Requests', String(rateLimitCheck.remainingRequests));
    res.setHeader('X-RateLimit-Limit-Tokens', '50000');
    res.setHeader('X-RateLimit-Remaining-Tokens', String(rateLimitCheck.remainingTokens));

    if (!rateLimitCheck.allowed) {
      res.setHeader('Retry-After', String(rateLimitCheck.retryAfterSeconds));
      return res.status(429).json({
        error: {
          message: `Too Many Requests: ${rateLimitCheck.reason}. Please back off and retry.`,
          type: 'rate_limit_exceeded',
          code: 429,
          retry_after_seconds: rateLimitCheck.retryAfterSeconds
        }
      });
    }

    // Validate compatibility mode
    if (compatibilityMode !== 'anthropic-compatible') {
      return res.status(400).json({ error: `Bad Request: Key compatibility mode is ${compatibilityMode}, but route is anthropic-compatible.` });
    }

    // Check budget block
    const isBlocked = await isBudgetExceededAndBlocked(orgId, userId);
    if (isBlocked) {
      return res.status(429).json({ error: 'Budget threshold exceeded — contact your admin' });
    }

    const realApiKey = decrypt(encryptedUpstreamApiKey);
    const projectName = req.headers['x-project-name'] || req.headers['x-project-path'] || 'default-project';
    const sessionId = await getOrCreateSession(developerKeyId, projectName);

    const originalModel = req.body.model || 'unknown-model';
    const promptText = formatPromptText(req.body);
    const attachedFilesMeta = extractFileReferences(req.body);

    const incomingReasoning = extractCanonicalReasoning(req.body);

    // Shared routing timeout budget (250ms total)
    const routingDeadline = Date.now() + 250;
    const sessionUsage = await getSessionUsageWithTimeout(sessionId, Math.min(75, Math.max(10, routingDeadline - Date.now())));

    // Pre-forward Model Auto-Routing Evaluation (when enabled = true)
    let model = originalModel;
    let targetProvider = getProviderForModel(model);

    const routingRes = await resolveModelRouting({
      orgId,
      developerKeyId,
      promptText,
      actualModel: originalModel,
      options: {
        reqBody: req.body,
        hasReasoningIntent: Boolean(incomingReasoning),
        reasoningEffort: incomingReasoning?.effort || null,
        sessionUsage,
        routingDeadline
      },
      compatibilityMode: compatibilityMode || 'anthropic-compatible'
    });

    if (routingRes.shouldRoute && routingRes.targetModel) {
      model = routingRes.targetModel;
      req.body.model = model; // REWRITE req.body.model before fetch!
      targetProvider = getProviderForModel(model);
      console.log(`[Model Auto-Router] Anthropic Session ${sessionId}: Auto-routed '${originalModel}' -> '${model}' (Complexity: ${routingRes.complexityScore}, Method: ${routingRes.method})`);

      logRoutingDecisionAsync({
        orgId,
        developerKeyId,
        sessionId,
        category: routingRes.category,
        originalModel,
        finalModel: model,
        wasAutoRouted: true,
        complexityScore: routingRes.complexityScore
      });
    }

    // Compute reasoning status header & log degradation if target model lacks reasoning support
    let reasoningStatus = 'native';
    if (incomingReasoning) {
      if (!modelSupportsReasoning(model)) {
        reasoningStatus = 'degraded';
        console.warn(`[Proxy Reasoning Degradation Warning] Anthropic Session ${sessionId}: Request requested reasoning (${incomingReasoning.effort}) but target model '${model}' does not support reasoning parameters.`);
      } else if (targetProvider !== 'anthropic') {
        reasoningStatus = 'mapped';
      } else {
        reasoningStatus = 'native';
      }
    }
    // Reasoning-Effort Optimization (5% Live Canary + Shadow Mode Logging)
    let isCanaryAppliedAnthropic = false;
    const rawHeuristicAnthropic = classifyComplexityHeuristic(promptText);
    const effectiveComplexityAnthropic = (typeof routingRes?.complexityScore === 'number' && routingRes.complexityScore > 0)
      ? routingRes.complexityScore
      : (typeof rawHeuristicAnthropic === 'object' ? (rawHeuristicAnthropic?.complexityScore || 2) : (Number(rawHeuristicAnthropic) || 2));
    const taskCatAnthropic = routingRes?.category || classifyTaskCategory(promptText);

    if (incomingReasoning) {
      try {
        const reasoningDecision = getOptimizedReasoningEffort({
          complexityScore: effectiveComplexityAnthropic,
          canonicalReasoning: incomingReasoning,
          reqBody: req.body,
          promptText,
          clientTierHint: originalModel
        });
        
        if (reasoningDecision.isOptimized) {
          const forceCanaryHeader = req.headers['x-saascheck-canary-force'];
          const isCanary = isCanaryReasoningEligible({
            taskCategory: taskCatAnthropic,
            sessionId,
            forceCanary: forceCanaryHeader ? (forceCanaryHeader === 'true') : null
          });

          if (isCanary) {
            isCanaryAppliedAnthropic = true;
            req.body = applyOptimizedReasoningToPayload(req.body, reasoningDecision.optimizedReasoning, 'anthropic');
            res.setHeader('X-SaaSCheck-Optimized-Reasoning', 'true');
            console.log(`[Canary Reasoning Optimizer Applied] Session ${sessionId || 'unknown'}: Downgraded effort on Anthropic payload. Injected tracking header.`);

            registerCanaryEvent({
              orgId,
              developerKeyId,
              clientIp: clientIpAnthropic,
              promptText,
              decision: reasoningDecision,
              sessionId
            });
          } else {
            console.log(`[Shadow Reasoning Optimizer] Session ${sessionId || 'unknown'}: Would downgrade effort from '${reasoningDecision.originalReasoning?.effort}' to '${reasoningDecision.optimizedReasoning?.effort}' (Saved ~${reasoningDecision.estimatedTokenSavings} tokens. Reason: ${reasoningDecision.reasonCode})`);
          }
        }
        
        logShadowReasoningEffortAsync({
          orgId,
          developerKeyId,
          sessionId,
          promptLogId: null,
          complexityScore: effectiveComplexityAnthropic,
          clientTierHint: originalModel,
          decision: reasoningDecision
        });
      } catch (reasoningErr) {
        console.error(`[Reasoning Optimizer Error] Session ${sessionId || 'unknown'}:`, reasoningErr.message);
      }
    }

    res.set('x-saascheck-reasoning-status', reasoningStatus);
    const extraResponseHeaders = { 
      'x-saascheck-reasoning-status': reasoningStatus,
      ...(isCanaryAppliedAnthropic ? { 'x-saascheck-optimized-reasoning': 'true' } : {})
    };

    const trailingPath = req.params[0] || '';
    let cleanPath = trailingPath.startsWith('/') ? trailingPath.slice(1) : trailingPath;
    let cleanBase = upstreamBaseUrl.replace(/\/+$/, '');

    let outgoingBody = req.body;
    let headers = {};

    // Convert inbound Anthropic request to OpenAI Hub format if target is non-Anthropic
    let hubReq = null;
    if (targetProvider !== 'anthropic') {
      hubReq = anthropicRequestToHub(req.body);
    }

    const queryString = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    let upstreamUrl = `${cleanBase}/${cleanPath}${queryString}`;

    let breakpointPlan = [];
    let diffEvents = [];
    let wasContextCompacted = false;
    let compactionTelemetry = null;
    if (targetProvider === 'anthropic') {
      outgoingBody = req.body;
      headers = { ...req.headers };
      delete headers.host;
      delete headers['content-length'];
      headers['x-api-key'] = realApiKey;
      headers['anthropic-version'] = req.headers['anthropic-version'] || '2023-06-01';
      delete headers['authorization'];

      // Evaluate Cache Breakpoint Optimizer eligibility and apply breakpoints
      try {
        const isEligible = await isWorkspaceOptimizerEligible(orgId, developerKeyId);
        if (isEligible) {
          breakpointPlan = computeBreakpoints({
            sessionId,
            lastRequestAt: sessionUsage?.lastRequestAt || null,
            turnCount: sessionUsage?.turnCount || 1,
            expectedTurns: 3
          }, outgoingBody);
          if (breakpointPlan && breakpointPlan.length > 0) {
            outgoingBody = applyBreakpoints(outgoingBody, breakpointPlan);
          }
        }
      } catch (optErr) {
        console.warn(`[Cache Optimizer Proxy Fail-Open] Session ${sessionId}: ${optErr.message}`);
      }

      // Evaluate Diff-Based Context Reconstruction eligibility and apply diffs
      try {
        const isDiffEligible = await isDiffOptimizerEligible(orgId, developerKeyId);
        if (isDiffEligible) {
          const diffResult = reconstructDiffContext(sessionId, outgoingBody, {
            turnNumber: sessionUsage?.turnCount || 1
          });
          if (diffResult && diffResult.transformedBody) {
            outgoingBody = diffResult.transformedBody;
            diffEvents = diffResult.telemetryEvents;
          }
        }
      } catch (diffErr) {
        console.warn(`[Diff Context Proxy Fail-Open] Session ${sessionId}: ${diffErr.message}`);
      }

      // Evaluate Context Compaction eligibility and apply model-graded compaction
      try {
        const isCompEligible = await isCompactionEligible(orgId, developerKeyId);
        if (isCompEligible) {
          const compResult = await compactSessionContext(sessionId, outgoingBody, {
            turnNumber: sessionUsage?.turnCount || 1,
            previousModel: sessionUsage?.lastModel || null,
            currentModel: model,
            isRoutingTransition: Boolean(sessionUsage?.lastModel && sessionUsage.lastModel !== model)
          });
          if (compResult && compResult.wasCompacted && compResult.transformedBody) {
            outgoingBody = compResult.transformedBody;
            wasContextCompacted = true;
            compactionTelemetry = compResult.telemetry;
          }
        }
      } catch (compErr) {
        console.warn(`[Context Compaction Proxy Fail-Open] Session ${sessionId}: ${compErr.message}`);
      }
    } else if (targetProvider === 'google' && !cleanBase.endsWith('/openai')) {
      outgoingBody = hubRequestToGemini(hubReq);
      const streamMethod = req.body.stream ? 'streamGenerateContent' : 'generateContent';
      const geminiModel = model.replace(/^google\//, '');
      const sseParam = req.body.stream ? '&alt=sse' : '';
      const googleBase = (cleanBase.includes('127.0.0.1') || cleanBase.includes('localhost'))
        ? cleanBase
        : 'https://generativelanguage.googleapis.com';
      upstreamUrl = `${googleBase}/v1beta/models/${geminiModel}:${streamMethod}?key=${realApiKey}${sseParam}`;
      headers = { 'content-type': 'application/json' };
    } else {
      // OpenAI / DeepSeek / Moonshot / Modal target provider
      outgoingBody = hubReq;
      if (cleanBase.endsWith('/v1') && cleanPath.startsWith('v1/')) {
        cleanBase = cleanBase.slice(0, -3);
      }
      if (cleanPath === 'v1/messages' || cleanPath === 'messages') {
        cleanPath = 'v1/chat/completions';
      }
      upstreamUrl = `${cleanBase}/${cleanPath}${queryString}`;
      headers = {
        'content-type': 'application/json',
        'authorization': `Bearer ${realApiKey}`
      };
    }

    let controller = new AbortController();
    let clientAborted = false;

    const onClientClose = () => {
      if (!res.writableEnded) {
        clientAborted = true;
        console.warn(`[Proxy Stream Abort] Client disconnected mid-stream for Anthropic session ${sessionId}. Aborting upstream fetch.`);
        controller.abort();
      }
    };

    res.on('close', onClientClose);

    let upstreamResponse;
    let wasEscalated = false;
    let escalationMissReason = null;
    let wastedCheapInputTokens = 0;
    let wastedCheapOutputTokens = 0;
    let wastedCheapCostUsd = 0.0;
    let initialChunkValue = null;

    const timeoutId = setTimeout(() => controller.abort(), 30000);
    if (timeoutId && typeof timeoutId.unref === 'function') timeoutId.unref();

    try {
      upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(outgoingBody),
        signal: controller.signal
      });
    } catch (fetchErr) {
      res.off('close', onClientClose);
      if (fetchErr.name === 'AbortError' || clientAborted) {
        console.warn(`[Proxy Upstream Aborted] Upstream Anthropic fetch aborted for session ${sessionId}`);
        return;
      }
      throw fetchErr;
    } finally {
      clearTimeout(timeoutId);
    }

    let activeReader = null;

    // Pre-stream refusal check for auto-routed requests on anthropic-compatible endpoint
    if (routingRes.shouldRoute && routingRes.targetModel && req.body.stream) {
      const initialDecoder = new TextDecoder();
      activeReader = upstreamResponse.body.getReader();
      const firstChunkRes = await activeReader.read();

      if (!firstChunkRes.done && firstChunkRes.value) {
        initialChunkValue = firstChunkRes.value;
        const initialChunkStr = initialDecoder.decode(firstChunkRes.value, { stream: true });
        const refusalCheck = detectInitialRefusalOrFailure(initialChunkStr, upstreamResponse.status);

        if (refusalCheck.isRefusalOrError) {
          console.warn(`[Pre-Stream Refusal Intercepted] Session ${sessionId}: cheap model '${model}' refused/failed. Escalating to original model '${originalModel}'...`);
          try {
            await activeReader.cancel();
          } catch (e) {}

          wasEscalated = true;
          escalationMissReason = refusalCheck.reason;
          wastedCheapInputTokens = Math.max(10, Math.ceil(promptText.length / 4));
          wastedCheapOutputTokens = Math.max(5, Math.ceil(initialChunkStr.length / 4));
          wastedCheapCostUsd = calculateCost(routingRes.targetModel, wastedCheapInputTokens, wastedCheapOutputTokens, 0, 0, 'openai');

          initialChunkValue = null;
          activeReader = null;

          model = originalModel;
          req.body.model = originalModel;
          targetProvider = getProviderForModel(originalModel);

          // Reset upstream parameters for original model
          if (targetProvider === 'anthropic') {
            outgoingBody = req.body;
            upstreamUrl = `${base}${cleanPath}${queryString}`;
            headers = { ...req.headers };
            delete headers.host;
            delete headers['content-length'];
            headers['x-api-key'] = realApiKey;
            headers['anthropic-version'] = req.headers['anthropic-version'] || '2023-06-01';
            delete headers['authorization'];
          } else {
            outgoingBody = anthropicRequestToHub(req.body);
            upstreamUrl = `${cleanBase}/v1/chat/completions${queryString}`;
            headers = {
              'content-type': 'application/json',
              'authorization': `Bearer ${realApiKey}`
            };
          }

          controller = new AbortController();
          const escalationTimeoutId = setTimeout(() => controller.abort(), 30000);
          if (escalationTimeoutId && typeof escalationTimeoutId.unref === 'function') escalationTimeoutId.unref();

          try {
            upstreamResponse = await fetch(upstreamUrl, {
              method: 'POST',
              headers,
              body: JSON.stringify(outgoingBody),
              signal: controller.signal
            });
          } catch (escErr) {
            res.off('close', onClientClose);
            throw escErr;
          } finally {
            clearTimeout(escalationTimeoutId);
          }
        }
      }
    }

    if (!upstreamResponse.ok) {
      res.off('close', onClientClose);
      const errorText = await upstreamResponse.text();
      return res.status(upstreamResponse.status)
        .set('Content-Type', upstreamResponse.headers.get('content-type') || 'application/json')
        .send(errorText);
    }

    if (req.body.stream) {
      const streamHeaders = getSanitizedStreamHeaders(upstreamResponse, extraResponseHeaders);
      res.writeHead(upstreamResponse.status, streamHeaders);

      let fullCompletionText = '';
      let aggregatedUsage = null;

      if (targetProvider === 'openai' || targetProvider === 'deepseek' || targetProvider === 'moonshot' || targetProvider === 'modal') {
        const streamTransform = new HubToAnthropicSseTransform();
        streamTransform.pipe(res);

        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;

        const endPromise = new Promise(r => {
          streamTransform.once('end', r);
          streamTransform.once('finish', r);
        });

        try {
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;
            if (value) streamTransform.write(decoder.decode(value, { stream: true }));
          }
        } catch (e) {
        } finally {
          streamTransform.end();
        }

        await endPromise;
        fullCompletionText = streamTransform.getFullText();
        aggregatedUsage = streamTransform.getAggregatedUsage();
      } else if (targetProvider === 'google') {
        const geminiTransform = new GeminiToHubSseTransform();
        const hubToAnthropicTransform = new HubToAnthropicSseTransform();
        geminiTransform.pipe(hubToAnthropicTransform);
        hubToAnthropicTransform.pipe(res);

        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;

        const endPromise = new Promise(r => {
          hubToAnthropicTransform.once('end', r);
          hubToAnthropicTransform.once('finish', r);
        });

        try {
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;
            if (value) geminiTransform.write(decoder.decode(value, { stream: true }));
          }
        } catch (e) {
        } finally {
          geminiTransform.end();
        }

        await endPromise;
        fullCompletionText = hubToAnthropicTransform.getFullText();
        aggregatedUsage = hubToAnthropicTransform.getAggregatedUsage();
      } else {
        // Native Anthropic SSE streaming
        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;
        let streamChunkCountAnthropic = 0;

        try {
          let currentEvent = '';
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;

            streamChunkCountAnthropic++;

            if (!res.writableEnded) {
              res.write(value);
            }

            try {
              const chunkStr = decoder.decode(value, { stream: true });
              const lines = chunkStr.split('\n');
              for (const line of lines) {
                const trimmed = line.trim();
                if (trimmed.startsWith('event: ')) {
                  currentEvent = trimmed.slice(7);
                } else if (trimmed.startsWith('data: ')) {
                  const dataStr = trimmed.slice(6);
                  try {
                    const parsed = JSON.parse(dataStr);
                    if (currentEvent === 'content_block_delta' && parsed.delta?.text) {
                      fullCompletionText += parsed.delta.text;
                    }
                    if (parsed.message?.usage) {
                      aggregatedUsage = parsed.message.usage;
                    }
                    if (parsed.usage) {
                      aggregatedUsage = { ...aggregatedUsage, ...parsed.usage };
                    }
                  } catch (e) {}
                }
              }
            } catch (err) {}
          }
        } catch (streamErr) {
          if (streamErr.name === 'AbortError' || clientAborted) {
            console.warn(`[Proxy Stream Aborted Mid-Read] Anthropic Session ${sessionId} aborted mid-read. Logging partial output (${fullCompletionText.length} chars).`);
          } else {
            console.error('[Proxy Anthropic Stream Read Error]:', streamErr.message);
          }
        } finally {
          res.off('close', onClientClose);
          if (!res.writableEnded) {
            res.end();
          }
        }
      }

      const selectedTtl = (breakpointPlan && breakpointPlan.length > 0) ? (breakpointPlan[0]?.ttl || '5m') : '5m';

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'anthropic',
        model,
        promptText,
        completionText: fullCompletionText,
        usage: aggregatedUsage,
        projectName,
        attachedFilesMeta,
        wastedCheapInputTokens,
        wastedCheapOutputTokens,
        wastedCheapCostUsd,
        contextCompacted: wasContextCompacted,
        chunkCount: streamChunkCountAnthropic,
        cacheTtl: selectedTtl
      });

      if (breakpointPlan && breakpointPlan.length > 0) {
        logCacheBreakpointTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          model,
          provider: 'anthropic',
          breakpointPlan,
          ttlSelected: selectedTtl,
          usage: aggregatedUsage || {},
          timeGapSeconds: 0
        });
      }

      if (diffEvents && diffEvents.length > 0) {
        logDiffContextTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          telemetryEvents: diffEvents
        });
      }

      if (compactionTelemetry && compactionTelemetry.wasCompacted) {
        logContextCompactionTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          turnsCompacted: compactionTelemetry.turnsCompacted || 0,
          originalTokens: compactionTelemetry.originalTokens || 0,
          summaryTokens: compactionTelemetry.summaryTokens || 0,
          tokensSaved: compactionTelemetry.tokensSaved || 0,
          groundingPassed: compactionTelemetry.groundingPassed || false,
          groundingDetails: compactionTelemetry.details || {}
        });
      }

    } else {
      // Non-streaming response translation
      const rawBody = await upstreamResponse.text();
      let responseData = {};
      try { responseData = JSON.parse(rawBody); } catch (e) {}

      if (targetProvider === 'openai' || targetProvider === 'deepseek' || targetProvider === 'moonshot' || targetProvider === 'modal') {
        responseData = hubResponseToAnthropic(responseData, model);
      } else if (targetProvider === 'google') {
        const hubResp = geminiResponseToHub(responseData, model);
        responseData = hubResponseToAnthropic(hubResp, model);
      }

      const finalBody = JSON.stringify(responseData);
      sendSanitizedUpstreamResponse(res, upstreamResponse, finalBody, extraResponseHeaders);

      let textContent = '';
      if (responseData.content && Array.isArray(responseData.content)) {
        textContent = responseData.content
          .filter(c => c.type === 'text')
          .map(c => c.text)
          .join('');
      }

      const selectedTtl = (breakpointPlan && breakpointPlan.length > 0) ? (breakpointPlan[0]?.ttl || '5m') : '5m';

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'anthropic',
        model,
        promptText,
        completionText: textContent,
        usage: responseData.usage || null,
        projectName,
        attachedFilesMeta,
        wastedCheapInputTokens,
        wastedCheapOutputTokens,
        wastedCheapCostUsd,
        contextCompacted: wasContextCompacted,
        cacheTtl: selectedTtl
      });

      if (breakpointPlan && breakpointPlan.length > 0) {
        logCacheBreakpointTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          model,
          provider: 'anthropic',
          breakpointPlan,
          ttlSelected: selectedTtl,
          usage: responseData.usage || {},
          timeGapSeconds: 0
        });
      }

      if (diffEvents && diffEvents.length > 0) {
        logDiffContextTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          telemetryEvents: diffEvents
        });
      }

      if (compactionTelemetry && compactionTelemetry.wasCompacted) {
        logContextCompactionTelemetry({
          orgId,
          developerKeyId,
          sessionId,
          turnsCompacted: compactionTelemetry.turnsCompacted || 0,
          originalTokens: compactionTelemetry.originalTokens || 0,
          summaryTokens: compactionTelemetry.summaryTokens || 0,
          tokensSaved: compactionTelemetry.tokensSaved || 0,
          groundingPassed: compactionTelemetry.groundingPassed || false,
          groundingDetails: compactionTelemetry.details || {},
          triggerType: compactionTelemetry.triggerType || 'token_threshold'
        });
      }

      if (routingRes.shouldRoute) {
        logRoutingDecisionAsync({
          orgId,
          developerKeyId,
          sessionId,
          category: routingRes.category,
          originalModel,
          finalModel: model,
          wasAutoRouted: true,
          complexityScore: routingRes.complexityScore,
          routingMiss: wasEscalated,
          escalatedToOriginal: wasEscalated,
          missReason: escalationMissReason,
          wastedCheapCostUsd,
          wastedCheapTokens: wastedCheapInputTokens + wastedCheapOutputTokens
        });
      }
    }

  } catch (err) {
    console.error('[Anthropic Proxy Error]:', err.message);
    return res.status(502).json({ error: `Bad Gateway: ${err.message}` });
  }
});

// ============================================================================
// NATIVE GEMINI-COMPATIBLE PROXY ROUTE (/api/proxy/gemini-compatible/*)
// ============================================================================
router.all('/proxy/gemini-compatible/*', async (req, res) => {
  try {
    // 1. Extract API Key (Header x-api-key, Query key, or Bearer Authorization)
    let rawDevKey = req.headers['x-api-key'] || req.query.key;
    if (!rawDevKey && req.headers['authorization']) {
      const authHeader = req.headers['authorization'];
      if (authHeader.startsWith('Bearer ')) {
        rawDevKey = authHeader.slice(7).trim();
      }
    }

    if (!rawDevKey) {
      return res.status(401).json({
        error: {
          code: 401,
          message: 'API key not valid. Please pass a valid API key.',
          status: 'UNAUTHENTICATED'
        }
      });
    }

    // 2. Dev Key Auth Cache & Validation
    const authData = await resolveDevKeyAuth(rawDevKey);
    if (!authData) {
      return res.status(401).json({
        error: {
          code: 401,
          message: 'Invalid developer API key.',
          status: 'UNAUTHENTICATED'
        }
      });
    }

    if (authData.status === 'revoked') {
      return res.status(401).json({
        error: {
          code: 401,
          message: 'Developer API key has been revoked. Contact your workspace administrator.',
          status: 'KEY_REVOKED'
        }
      });
    }

    const { developer_key_id: developerKeyId, org_id: orgId, user_id: userId, encrypted_upstream_api_key, upstream_base_url } = authData;

    // 3. Budget Limit Block Check (Org-wide and Per-Employee)
    const isBudgetBlocked = await isBudgetExceededAndBlocked(orgId, userId);
    if (isBudgetBlocked) {
      return res.status(429).json({
        error: {
          code: 429,
          message: 'Budget threshold exceeded — contact your admin',
          status: 'RESOURCE_EXHAUSTED'
        }
      });
    }

    // 4. Model Extraction & Method Parsing
    const match = req.path.match(/\/models\/(.+?):(generateContent|streamGenerateContent)/);
    const originalModel = match ? match[1] : (req.body?.model || 'gemini-2.5-flash');
    const method = match ? match[2] : (req.body?.stream ? 'streamGenerateContent' : 'generateContent');
    const isStream = method === 'streamGenerateContent' || req.query.alt === 'sse' || req.body?.stream === true;

    // 5. Inbound Gemini REST Request to Hub Conversion
    const hubReq = geminiRequestToHub(req.body || {});
    let model = originalModel;
    const promptText = extractLatestUserMessage(hubReq.messages?.[hubReq.messages.length - 1]?.content || '');

    // Extract Attached Files Metadata if present
    const attachedFilesMeta = hubReq.messages?.reduce((acc, m) => {
      if (Array.isArray(m.content)) {
        m.content.forEach(c => {
          if (c.type === 'file' || c.file_name) {
            acc.push({ name: c.file_name || 'attached_file', size: c.file_size || 0 });
          }
        });
      }
      return acc;
    }, []) || [];

    const incomingReasoning = extractCanonicalReasoning(req.body);

    const sessionId = req.headers['x-session-id'] || crypto.randomUUID();

    // Shared routing timeout budget (250ms total)
    const routingDeadline = Date.now() + 250;
    const sessionUsage = await getSessionUsageWithTimeout(sessionId, Math.min(75, Math.max(10, routingDeadline - Date.now())));

    // 6. Model Auto-Routing Decision
    const routingRes = await resolveModelRouting({
      orgId,
      developerKeyId,
      promptText,
      actualModel: originalModel,
      options: {
        reqBody: req.body,
        hasReasoningIntent: Boolean(incomingReasoning),
        reasoningEffort: incomingReasoning?.effort || null,
        sessionUsage,
        routingDeadline
      },
      compatibilityMode: 'gemini-compatible'
    });

    let effectiveBaseUrl = (upstream_base_url || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    let effectiveApiKey = decrypt(encrypted_upstream_api_key);

    let targetProvider;
    if (routingRes.shouldRoute && routingRes.targetModel) {
      model = routingRes.targetModel;
      targetProvider = getProviderForModel(model);

      const targetRouteRes = await query(
        `SELECT upstream_base_url, encrypted_upstream_api_key
         FROM public.proxy_routes
         WHERE org_id = $1 AND (LOWER(compatibility_mode) LIKE $2 OR LOWER(upstream_base_url) LIKE $2 OR LOWER(label) LIKE $2)
         ORDER BY created_at DESC
         LIMIT 1`,
        [orgId, `%${targetProvider}%`]
      );

      if (targetRouteRes.rows.length > 0) {
        effectiveBaseUrl = targetRouteRes.rows[0].upstream_base_url.replace(/\/+$/, '');
        effectiveApiKey = decrypt(targetRouteRes.rows[0].encrypted_upstream_api_key);
      }
    } else {
      targetProvider = getProviderForModel(originalModel);
    }

    // Compute reasoning status header & log degradation if target model lacks reasoning support
    let reasoningStatus = 'native';
    if (incomingReasoning) {
      if (!modelSupportsReasoning(model)) {
        reasoningStatus = 'degraded';
        console.warn(`[Proxy Reasoning Degradation Warning] Gemini Session ${sessionId || 'unknown'}: Request requested reasoning (${incomingReasoning.effort}) but target model '${model}' does not support reasoning parameters.`);
      } else if (targetProvider !== 'google') {
        reasoningStatus = 'mapped';
      } else {
        reasoningStatus = 'native';
      }
    }
    res.set('x-saascheck-reasoning-status', reasoningStatus);
    const extraResponseHeaders = { 'x-saascheck-reasoning-status': reasoningStatus };

    // Feature 1: Pre-forward thinking/reasoning mode warning check (Non-blocking notification)
    const thinkingCheck = detectThinkingModeOverhead(req.body, promptText);
    if (thinkingCheck.isOverhead) {
      console.warn(`[Reasoning-Mode Overhead Warning] Gemini Session ${sessionId || 'unknown'}: ${thinkingCheck.reason}`);
    }

    // Shadow Mode Reasoning-Effort Optimization (Logging Only)
    if (incomingReasoning && typeof routingRes.complexityScore === 'number') {
      try {
        const reasoningDecision = getOptimizedReasoningEffort({
          complexityScore: routingRes.complexityScore,
          canonicalReasoning: incomingReasoning,
          reqBody: req.body,
          promptText,
          clientTierHint: originalModel
        });
        
        if (reasoningDecision.isOptimized) {
          console.log(`[Shadow Reasoning Optimizer] Session ${sessionId || 'unknown'}: Would downgrade effort from '${reasoningDecision.originalReasoning?.effort}' to '${reasoningDecision.optimizedReasoning?.effort}' (Saved ~${reasoningDecision.estimatedTokenSavings} tokens. Reason: ${reasoningDecision.reasonCode})`);
        }
        
        logShadowReasoningEffortAsync({
          orgId,
          developerKeyId,
          sessionId,
          promptLogId: null,
          complexityScore: routingRes.complexityScore,
          clientTierHint: originalModel,
          decision: reasoningDecision
        });
      } catch (reasoningErr) {
        console.error(`[Shadow Reasoning Optimizer Error] Session ${sessionId || 'unknown'}:`, reasoningErr.message);
      }
    }

    const projectName = req.headers['x-project-name'] || 'default';

    let outgoingBody;
    let upstreamUrl;
    let headers;

    const buildUpstreamConfig = (prov, mod, baseUri, apiKey) => {
      if (prov === 'google') {
        outgoingBody = req.body || {};
        if (baseUri.includes('127.0.0.1') || baseUri.includes('localhost')) {
          upstreamUrl = `${baseUri}${req.path}?key=${encodeURIComponent(apiKey)}`;
        } else {
          upstreamUrl = `https://generativelanguage.googleapis.com${req.path}?key=${encodeURIComponent(apiKey)}`;
        }
        if (isStream && !upstreamUrl.includes('alt=sse')) {
          upstreamUrl += '&alt=sse';
        }
        headers = { 'content-type': 'application/json' };
      } else if (prov === 'openai' || prov === 'deepseek' || prov === 'zhipu' || prov === 'moonshot') {
        outgoingBody = JSON.parse(JSON.stringify(hubReq));
        outgoingBody.model = mod.replace(/^(openai|deepseek|zhipu|moonshot)\//, '');
        if (isStream) outgoingBody.stream = true;
        upstreamUrl = baseUri.includes('127.0.0.1') || baseUri.includes('localhost')
          ? `${baseUri}/v1/chat/completions`
          : 'https://api.openai.com/v1/chat/completions';
        headers = {
          'content-type': 'application/json',
          'authorization': `Bearer ${apiKey}`
        };
      } else if (prov === 'anthropic') {
        outgoingBody = hubRequestToAnthropic(hubReq);
        outgoingBody.model = mod.replace(/^anthropic\//, '');
        if (isStream) outgoingBody.stream = true;
        upstreamUrl = baseUri.includes('127.0.0.1') || baseUri.includes('localhost')
          ? `${baseUri}/v1/messages`
          : 'https://api.anthropic.com/v1/messages';
        headers = {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': req.headers['anthropic-version'] || '2023-06-01'
        };
      }
    };

    buildUpstreamConfig(targetProvider, model, effectiveBaseUrl, effectiveApiKey);

    // 7. Client-Disconnect AbortController Setup
    let controller = new AbortController();
    let clientAborted = false;
    const onClientClose = () => {
      clientAborted = true;
      controller.abort();
    };
    res.on('close', onClientClose);

    let upstreamResponse;
    let wasEscalated = false;
    let escalationMissReason = null;
    let wastedCheapInputTokens = 0;
    let wastedCheapOutputTokens = 0;
    let wastedCheapCostUsd = 0.0;
    let initialChunkValue = null;

    const timeoutId = setTimeout(() => controller.abort(), 30000);
    if (timeoutId && typeof timeoutId.unref === 'function') timeoutId.unref();

    try {
      upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(outgoingBody),
        signal: controller.signal
      });
    } catch (fetchErr) {
      res.off('close', onClientClose);
      if (fetchErr.name === 'AbortError' || clientAborted) {
        console.warn(`[Proxy Upstream Aborted] Upstream Gemini fetch aborted for session ${sessionId}`);
        return;
      }
      throw fetchErr;
    } finally {
      clearTimeout(timeoutId);
    }

    let activeReader = null;

    // 8. Pre-Stream Refusal Interception & Cascade Escalation
    if (routingRes.shouldRoute && routingRes.targetModel && isStream) {
      const initialDecoder = new TextDecoder();
      activeReader = upstreamResponse.body.getReader();
      const firstChunkRes = await activeReader.read();

      if (!firstChunkRes.done && firstChunkRes.value) {
        initialChunkValue = firstChunkRes.value;
        const initialChunkStr = initialDecoder.decode(firstChunkRes.value, { stream: true });
        const refusalCheck = detectInitialRefusalOrFailure(initialChunkStr, upstreamResponse.status);

        if (refusalCheck.isRefusal || refusalCheck.isRefusalOrError) {
          console.warn(`[Pre-Stream Refusal Intercepted] Session ${sessionId}: cheap model '${model}' refused/failed. Escalating to original model '${originalModel}'...`);
          try {
            await activeReader.cancel();
          } catch (e) {}

          wasEscalated = true;
          escalationMissReason = refusalCheck.reason;
          wastedCheapInputTokens = Math.max(10, Math.ceil(promptText.length / 4));
          wastedCheapOutputTokens = Math.max(5, Math.ceil(initialChunkStr.length / 4));
          wastedCheapCostUsd = calculateCost(routingRes.targetModel, wastedCheapInputTokens, wastedCheapOutputTokens, 0, 0, targetProvider);

          initialChunkValue = null;
          activeReader = null;

          model = originalModel;
          targetProvider = getProviderForModel(originalModel);
          buildUpstreamConfig(targetProvider, model, (upstream_base_url || 'https://generativelanguage.googleapis.com').replace(/\/+$/, ''), decrypt(encrypted_upstream_api_key));

          controller = new AbortController();
          const escalationTimeoutId = setTimeout(() => controller.abort(), 30000);
          if (escalationTimeoutId && typeof escalationTimeoutId.unref === 'function') escalationTimeoutId.unref();

          try {
            upstreamResponse = await fetch(upstreamUrl, {
              method: 'POST',
              headers,
              body: JSON.stringify(outgoingBody),
              signal: controller.signal
            });
          } catch (escErr) {
            res.off('close', onClientClose);
            throw escErr;
          } finally {
            clearTimeout(escalationTimeoutId);
          }
        }
      }
    }

    if (!upstreamResponse.ok) {
      res.off('close', onClientClose);
      const errorText = await upstreamResponse.text();
      return res.status(upstreamResponse.status)
        .set('Content-Type', upstreamResponse.headers.get('content-type') || 'application/json')
        .send(errorText);
    }

    // 9. Response Delivery & Output Translation
    if (isStream) {
      const streamHeaders = getSanitizedStreamHeaders(upstreamResponse, extraResponseHeaders);
      streamHeaders['content-type'] = 'text/event-stream';
      res.writeHead(upstreamResponse.status, streamHeaders);

      let fullCompletionText = '';
      let aggregatedUsage = null;

      if (targetProvider === 'openai' || targetProvider === 'deepseek' || targetProvider === 'zhipu' || targetProvider === 'moonshot') {
        const streamTransform = new HubToGeminiSseTransform();
        streamTransform.pipe(res);

        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;

        const endPromise = new Promise(r => {
          streamTransform.once('end', r);
          streamTransform.once('finish', r);
        });

        try {
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;
            if (value) streamTransform.write(decoder.decode(value, { stream: true }));
          }
        } catch (e) {
        } finally {
          streamTransform.end();
        }

        await endPromise;
        fullCompletionText = streamTransform.firstChunk?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        aggregatedUsage = streamTransform.getAggregatedUsage();

      } else if (targetProvider === 'anthropic') {
        const anthropicToHubTransform = new AnthropicToHubSseTransform();
        const hubToGeminiTransform = new HubToGeminiSseTransform();
        anthropicToHubTransform.pipe(hubToGeminiTransform);
        hubToGeminiTransform.pipe(res);

        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;

        const endPromise = new Promise(r => {
          hubToGeminiTransform.once('end', r);
          hubToGeminiTransform.once('finish', r);
        });

        try {
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;
            if (value) anthropicToHubTransform.write(decoder.decode(value, { stream: true }));
          }
        } catch (e) {
        } finally {
          anthropicToHubTransform.end();
        }

        await endPromise;
        fullCompletionText = hubToGeminiTransform.firstChunk?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        aggregatedUsage = hubToGeminiTransform.getAggregatedUsage();

      } else {
        // Native Gemini SSE Passthrough
        const reader = activeReader || upstreamResponse.body.getReader();
        const decoder = new TextDecoder();
        let isFirstChunk = true;

        try {
          while (true) {
            let value, done;
            if (isFirstChunk && initialChunkValue) {
              value = initialChunkValue;
              done = false;
              isFirstChunk = false;
            } else {
              const resChunk = await reader.read();
              value = resChunk.value;
              done = resChunk.done;
            }
            if (done) break;

            if (!res.writableEnded) {
              res.write(value);
            }

            try {
              const chunkStr = decoder.decode(value, { stream: true });
              const lines = chunkStr.split('\n');
              for (const line of lines) {
                const trimmed = line.trim();
                if (trimmed.startsWith('data: ')) {
                  const dataStr = trimmed.slice(6);
                  if (dataStr === '[DONE]') continue;
                  try {
                    const parsed = JSON.parse(dataStr);
                    const partText = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
                    if (partText) fullCompletionText += partText;
                    if (parsed.usageMetadata) {
                      aggregatedUsage = {
                        prompt_tokens: parsed.usageMetadata.promptTokenCount || 0,
                        completion_tokens: parsed.usageMetadata.candidatesTokenCount || 0,
                        total_tokens: parsed.usageMetadata.totalTokenCount || 0,
                        cachedContentTokenCount: parsed.usageMetadata.cachedContentTokenCount || 0,
                        prompt_tokens_details: { cached_tokens: parsed.usageMetadata.cachedContentTokenCount || 0 }
                      };
                    }
                  } catch (e) {}
                }
              }
            } catch (err) {}
          }
        } catch (streamErr) {
          if (streamErr.name === 'AbortError' || clientAborted) {
            console.warn(`[Proxy Stream Aborted Mid-Read] Gemini Session ${sessionId} aborted mid-read.`);
          } else {
            console.error('[Proxy Gemini Stream Read Error]:', streamErr.message);
          }
        } finally {
          res.off('close', onClientClose);
          if (!res.writableEnded) {
            res.end();
          }
        }
      }

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'google',
        model,
        promptText,
        completionText: fullCompletionText,
        usage: aggregatedUsage,
        projectName,
        attachedFilesMeta,
        wastedCheapInputTokens,
        wastedCheapOutputTokens,
        wastedCheapCostUsd
      });

    } else {
      // Non-Streaming Response Path
      const rawBody = await upstreamResponse.text();
      let responseData = {};
      try { responseData = JSON.parse(rawBody); } catch (e) {}

      if (targetProvider === 'openai' || targetProvider === 'deepseek' || targetProvider === 'zhipu' || targetProvider === 'moonshot') {
        responseData = hubResponseToGemini(responseData, model);
      } else if (targetProvider === 'anthropic') {
        const hubResp = anthropicResponseToHub(responseData, model);
        responseData = hubResponseToGemini(hubResp, model);
      }

      const finalBody = JSON.stringify(responseData);
      sendSanitizedUpstreamResponse(res, upstreamResponse, finalBody, extraResponseHeaders);

      let textContent = '';
      if (responseData.candidates?.[0]?.content?.parts) {
        for (const part of responseData.candidates[0].content.parts) {
          if (part.text) textContent += part.text;
        }
      }

      const usage = responseData.usageMetadata ? {
        prompt_tokens: responseData.usageMetadata.promptTokenCount || 0,
        completion_tokens: responseData.usageMetadata.candidatesTokenCount || 0,
        total_tokens: responseData.usageMetadata.totalTokenCount || 0,
        cachedContentTokenCount: responseData.usageMetadata.cachedContentTokenCount || 0,
        prompt_tokens_details: { cached_tokens: responseData.usageMetadata.cachedContentTokenCount || 0 }
      } : null;

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'google',
        model,
        promptText,
        completionText: textContent,
        usage,
        projectName,
        attachedFilesMeta,
        wastedCheapInputTokens,
        wastedCheapOutputTokens,
        wastedCheapCostUsd
      });
    }

    // 10. Log Out-of-band Routing Decision if Auto-Routed or Escalated
    if (routingRes.shouldRoute || wasEscalated) {
      logRoutingDecisionAsync({
        orgId,
        developerKeyId,
        sessionId,
        category: routingRes.category || 'general',
        originalModel,
        finalModel: wasEscalated ? originalModel : model,
        wasAutoRouted: !wasEscalated,
        complexityScore: routingRes.complexityScore || 1,
        routingMiss: wasEscalated,
        escalatedToOriginal: wasEscalated,
        missReason: escalationMissReason,
        wastedCheapCostUsd,
        wastedCheapTokens: wastedCheapInputTokens + wastedCheapOutputTokens
      });
    }

  } catch (err) {
    console.error('[Gemini Proxy Error]:', err.message);
    return res.status(502).json({ error: `Bad Gateway: ${err.message}` });
  }
});

// Helper to decode AWS EventStream binary frames into parsed JSON payloads
function decodeEventStream(buffer) {
  const events = [];
  let offset = 0;
  
  while (offset < buffer.length) {
    if (buffer.length - offset < 16) {
      break;
    }
    
    const totalMessageLength = buffer.readUInt32BE(offset);
    const headersLength = buffer.readUInt32BE(offset + 4);
    
    if (buffer.length - offset < totalMessageLength) {
      break;
    }
    
    const payloadOffset = offset + 12 + headersLength;
    const payloadLength = totalMessageLength - 16 - headersLength;
    
    if (payloadLength > 0) {
      const payloadBuffer = buffer.subarray(payloadOffset, payloadOffset + payloadLength);
      try {
        const payloadStr = payloadBuffer.toString('utf8');
        const parsed = JSON.parse(payloadStr);
        events.push(parsed);
      } catch (err) {
        console.error('Failed to parse event stream payload:', err.message);
      }
    }
    
    offset += totalMessageLength;
  }
  
  return { events, remaining: buffer.subarray(offset) };
}

// 3. Amazon Bedrock Proxy Endpoint
router.post('/proxy/bedrock-compatible/*', async (req, res) => {
  const authHeader = req.headers.authorization || req.headers['x-api-key'] || '';
  let virtualKey = '';
  if (authHeader.startsWith('Bearer ')) {
    virtualKey = authHeader.slice(7).trim();
  } else {
    virtualKey = authHeader.trim();
  }

  if (!virtualKey) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid API key' });
  }

  try {
    const devKeyRes = await query(
      `SELECT dk.id as developer_key_id, dk.org_id, 
              r.id as proxy_route_id, r.label as proxy_route_label, r.compatibility_mode,
              bc.encrypted_bearer_token, bc.region
       FROM developer_keys dk 
       JOIN proxy_routes r ON dk.proxy_route_id = r.id 
       LEFT JOIN bedrock_credentials bc ON r.id = bc.proxy_route_id
       WHERE dk.api_key = $1`,
      [virtualKey]
    );

    if (devKeyRes.rows.length === 0) {
      return res.status(401).json({ error: 'Unauthorized: Invalid developer API key' });
    }

    const { 
      developer_key_id: developerKeyId, 
      org_id: orgId, 
      encrypted_bearer_token: encryptedBearerToken, 
      region 
    } = devKeyRes.rows[0];

    if (!encryptedBearerToken || !region) {
      return res.status(400).json({ error: 'Bad Request: Selected route is not configured for Amazon Bedrock credentials.' });
    }

    // Check budget limit block
    const isBlocked = await isBudgetExceededAndBlocked(orgId);
    if (isBlocked) {
      return res.status(429).json({ error: 'Budget threshold exceeded — contact your admin' });
    }

    const bearerToken = decrypt(encryptedBearerToken);
    const projectName = req.headers['x-project-name'] || req.headers['x-project-path'] || 'default-project';
    const sessionId = await getOrCreateSession(developerKeyId, projectName);

    const modelInput = req.body.model || 'us.anthropic.claude-sonnet-4-5-20250929-v1:0';
    
    // Model ID mapping
    const modelMapping = {
      'claude-4-5-sonnet': 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
      'claude-4.5-sonnet': 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
      'claude-haiku-4-5': 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
      'claude-4.5-haiku': 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
      'claude-3-5-sonnet-20241022': 'anthropic.claude-3-5-sonnet-20241022-v2:0',
      'claude-3.5-sonnet': 'anthropic.claude-3-5-sonnet-20241022-v2:0',
      'claude-3-5-haiku-20241022': 'anthropic.claude-3-5-haiku-20241022-v1:0',
      'claude-3-haiku': 'anthropic.claude-3-haiku-20240307-v1:0'
    };
    const bedrockModelId = modelMapping[modelInput] || modelInput;

    const attachedFilesMeta = extractFileReferences(req.body);

    // Format prompt text for caching/analytics logs
    const promptText = formatPromptText(req.body);

    // Detect format
    const isAnthropicFormat = !!(req.body.anthropic_version || req.headers['x-api-key'] || (req.body.max_tokens !== undefined && !req.body.messages?.some(m => m.role === 'system')));

    // Translate body to Bedrock Anthropic payload
    let bedrockPayload = {};
    if (isAnthropicFormat) {
      bedrockPayload = {
        anthropic_version: req.body.anthropic_version || 'bedrock-2023-05-31',
        max_tokens: req.body.max_tokens || 4000,
        messages: req.body.messages || [],
        system: req.body.system,
        temperature: req.body.temperature,
        top_p: req.body.top_p,
        top_k: req.body.top_k,
        stop_sequences: req.body.stop_sequences
      };
    } else {
      // OpenAI format translation
      const openaiMessages = req.body.messages || [];
      const systemMessage = openaiMessages.find(m => m.role === 'system');
      const messages = openaiMessages.filter(m => m.role !== 'system').map(m => {
        return {
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content
        };
      });

      bedrockPayload = {
        anthropic_version: 'bedrock-2023-05-31',
        max_tokens: req.body.max_tokens || req.body.max_completion_tokens || 4000,
        messages,
        system: systemMessage ? systemMessage.content : undefined,
        temperature: req.body.temperature,
        top_p: req.body.top_p,
        stop_sequences: req.body.stop || req.body.stop_sequences
      };
    }

    const controller = new AbortController();
    let clientAborted = false;
    const onClientClose = () => {
      clientAborted = true;
      controller.abort();
    };
    res.on('close', onClientClose);

    const timeoutId = setTimeout(() => controller.abort(), 30000);
    if (timeoutId && typeof timeoutId.unref === 'function') timeoutId.unref();

    const isStream = !!req.body.stream;

    if (isStream) {
      const url = `https://bedrock-runtime.${region}.amazonaws.com/model/${bedrockModelId}/invoke-with-response-stream`;

      let response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${bearerToken}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify(bedrockPayload),
          signal: controller.signal
        });
      } catch (fetchErr) {
        res.off('close', onClientClose);
        if (clientAborted) {
          console.warn(`[Proxy Upstream Aborted] Upstream Bedrock stream fetch client aborted for session ${sessionId}`);
          return;
        }
        if (fetchErr.name === 'AbortError') {
          throw new Error('AWS Bedrock stream request timed out (30s exceeded)');
        }
        throw fetchErr;
      } finally {
        clearTimeout(timeoutId);
      }

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`AWS Bedrock REST API returned HTTP ${response.status}: ${errText}`);
      }

      // Set streaming headers
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
      });

      let fullCompletionText = '';
      let inputTokens = 0;
      let outputTokens = 0;

      try {
        let accumulatedBuffer = Buffer.alloc(0);
        for await (const chunk of response.body) {
          accumulatedBuffer = Buffer.concat([accumulatedBuffer, Buffer.from(chunk)]);
          const { events, remaining } = decodeEventStream(accumulatedBuffer);
          accumulatedBuffer = remaining;

          for (const event of events) {
            const bytesStr = event.chunk?.bytes || event.bytes;
            if (bytesStr) {
              const decodedPayload = JSON.parse(Buffer.from(bytesStr, 'base64').toString('utf8'));
              
              // Keep track of tokens if provided by Bedrock
              const metrics = event['amazon-bedrock-invocationMetrics'] || decodedPayload?.['amazon-bedrock-invocationMetrics'];
              if (metrics) {
                inputTokens = metrics.inputTokenCount || 0;
                outputTokens = metrics.outputTokenCount || 0;
              }

              // Extract completion text chunk
              let chunkText = '';
              if (decodedPayload.type === 'content_block_delta' && decodedPayload.delta?.text) {
                chunkText = decodedPayload.delta.text;
                fullCompletionText += chunkText;
              }

              // Stream chunk to developer client
              if (isAnthropicFormat) {
                res.write(`data: ${JSON.stringify(decodedPayload)}\n\n`);
              } else {
                // OpenAI compatible stream format
                const openAiChunk = {
                  id: `chatcmpl-${developerKeyId}-${Date.now()}`,
                  object: 'chat.completion.chunk',
                  created: Math.floor(Date.now() / 1000),
                  model: modelInput,
                  choices: [
                    {
                      index: 0,
                      delta: { content: chunkText },
                      finish_reason: decodedPayload.type === 'message_stop' ? 'stop' : null
                    }
                  ]
                };
                res.write(`data: ${JSON.stringify(openAiChunk)}\n\n`);
              }
            }
          }
        }
        res.write('data: [DONE]\n\n');
      } finally {
        res.end();
        res.off('close', onClientClose);
      }

      // Log request to DB
      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'bedrock',
        model: modelInput,
        promptText,
        completionText: fullCompletionText,
        usage: { input_tokens: inputTokens, output_tokens: outputTokens },
        projectName,
        attachedFilesMeta
      });

    } else {
      // Non-streaming request
      const url = `https://bedrock-runtime.${region}.amazonaws.com/model/${bedrockModelId}/invoke`;

      let response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${bearerToken}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify(bedrockPayload),
          signal: controller.signal
        });
      } catch (fetchErr) {
        res.off('close', onClientClose);
        if (clientAborted) {
          console.warn(`[Proxy Upstream Aborted] Upstream Bedrock invoke fetch client aborted for session ${sessionId}`);
          return;
        }
        if (fetchErr.name === 'AbortError') {
          throw new Error('AWS Bedrock request timed out (30s exceeded)');
        }
        throw fetchErr;
      } finally {
        clearTimeout(timeoutId);
        res.off('close', onClientClose);
      }

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`AWS Bedrock REST API returned HTTP ${response.status}: ${errText}`);
      }

      const responseBody = await response.json();

      let contentText = '';
      if (Array.isArray(responseBody.content)) {
        contentText = responseBody.content.map(c => c.text || '').join('');
      } else if (typeof responseBody.content === 'string') {
        contentText = responseBody.content;
      }

      const inputTokens = responseBody.usage?.input_tokens || 0;
      const outputTokens = responseBody.usage?.output_tokens || 0;

      // Translate output payload back to requested format
      let finalResponse = {};
      if (isAnthropicFormat) {
        finalResponse = {
          id: responseBody.id || `msg_${developerKeyId}_${Date.now()}`,
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: contentText }],
          model: modelInput,
          usage: responseBody.usage || { input_tokens: inputTokens, output_tokens: outputTokens }
        };
      } else {
        // OpenAI format
        finalResponse = {
          id: `chatcmpl-${developerKeyId}-${Date.now()}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: modelInput,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: contentText },
              finish_reason: 'stop'
            }
          ],
          usage: {
            prompt_tokens: inputTokens,
            completion_tokens: outputTokens,
            total_tokens: inputTokens + outputTokens
          }
        };
      }

      res.status(200).json(finalResponse);

      // Log request to DB
      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'bedrock',
        model: modelInput,
        promptText,
        completionText: contentText,
        usage: { input_tokens: inputTokens, output_tokens: outputTokens },
        projectName,
        attachedFilesMeta
      });
    }

  } catch (err) {
    console.error('[Amazon Bedrock Proxy Error]:', err.message, err.stack);
    return res.status(502).json({ error: `Bad Gateway: ${err.message}` });
  }
});

// Batch API Status Endpoint (GET /v1/batches/:batchJobId)
router.get('/v1/batches/:batchJobId', async (req, res) => {
  try {
    const job = await getBatchJobStatus(req.params.batchJobId);
    if (!job) return res.status(404).json({ error: 'Batch job not found' });
    return res.json(job);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Batch SLA Expiry Cron Trigger (GET /api/cron/poll-batch-jobs)
router.get('/api/cron/poll-batch-jobs', async (req, res) => {
  try {
    const secret = req.headers['x-cron-secret'] || req.query.secret;
    if (process.env.CRON_SECRET && secret !== process.env.CRON_SECRET) {
      return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    await pollBatchJobsAndEnforceSla();
    return res.json({ status: 'ok', message: 'Batch jobs polled and 24h SLA enforced successfully.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
