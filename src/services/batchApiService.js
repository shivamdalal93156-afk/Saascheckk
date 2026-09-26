import crypto from 'crypto';
import { query } from '../config/db.js';
import { redactSecrets } from './weeklyDigestService.js';
import { calculateSavings } from './modelRoutingService.js';
import { getModelRates } from './modelPricingService.js';

const BATCH_SUPPORTED_PROVIDERS = new Set(['openai', 'anthropic', 'google']);

/**
 * Checks if a provider supports Async Batch API v1 (OpenAI, Anthropic, Gemini).
 */
export function isBatchSupportedProvider(provider) {
  if (!provider || typeof provider !== 'string') return false;
  return BATCH_SUPPORTED_PROVIDERS.has(provider.toLowerCase());
}

/**
 * Ingestion-Time Secret Redaction & Creation of Batch Job Record in DB.
 */
export async function createBatchJobRecord({
  orgId,
  developerKeyId,
  sessionId,
  provider,
  actualModel,
  reqBody,
  callbackUrl = null
}) {
  const rawStr = typeof reqBody === 'string' ? reqBody : JSON.stringify(reqBody || {});
  const safeStr = redactSecrets(rawStr);
  let safeBody = {};
  try { safeBody = JSON.parse(safeStr); } catch (e) { safeBody = { raw: safeStr }; }

  // Batch API guard: Fast mode is not available with Batch API.
  // Explicitly strip speed to ensure batch requests never attempt fast execution.
  if (safeBody && typeof safeBody === 'object' && safeBody.speed !== undefined) {
    delete safeBody.speed;
  }

  const upstreamBatchId = `batch_job_${crypto.randomUUID()}`;

  const res = await query(
    `INSERT INTO public.batch_jobs (
      org_id, developer_key_id, session_id, provider, upstream_batch_id,
      status, reason_code, original_request_body, callback_url, actual_model
     ) VALUES ($1, $2, $3, $4, $5, 'pending', 'batch_opt_in_success', $6, $7, $8)
     RETURNING id, created_at`,
    [
      orgId,
      developerKeyId,
      sessionId || null,
      provider,
      upstreamBatchId,
      JSON.stringify(safeBody),
      callbackUrl || null,
      actualModel
    ]
  );

  const batchJobId = res.rows[0].id;
  const createdAt = res.rows[0].created_at;

  // Insert initial prompt_log entry tagged as pending_batch with $0.00 cost
  await query(
    `INSERT INTO prompt_logs (
      org_id, developer_key_id, session_id, provider, model,
      prompt_text, completion_text, input_tokens, output_tokens, cost_usd,
      project_name, cost_is_estimated, context_compacted
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 0, 0.00, 'Batch Opt-In', true, false)`,
    [
      orgId,
      developerKeyId,
      sessionId || null,
      provider,
      actualModel,
      `[Batch Submission] Model: ${actualModel}`,
      '[Pending Batch Completion]'
    ]
  );

  return {
    id: batchJobId,
    status: 'pending',
    provider,
    upstream_batch_id: upstreamBatchId,
    created_at: createdAt,
    poll_url: `/v1/batches/${batchJobId}`,
    callback_url: callbackUrl || null,
    estimated_completion_window: '24h',
    discount_applied_pct: 50.0
  };
}

/**
 * Retrieves Batch Job Record by ID.
 */
export async function getBatchJobStatus(batchJobId) {
  const res = await query(
    `SELECT id, org_id, developer_key_id, session_id, provider, upstream_batch_id,
            status, reason_code, callback_url, actual_model, original_request_body, input_tokens, output_tokens,
            cache_read_tokens, regular_cost_usd, batch_cost_usd, savings_usd,
            result_payload, error_message, created_at, completed_at
     FROM public.batch_jobs
     WHERE id = $1`,
    [batchJobId]
  );

  if (res.rows.length === 0) return null;
  return res.rows[0];
}

/**
 * Calculates 50% batch discount savings off consolidated model pricing rates.
 */
export function calculateBatchSavings(actualModel, inputTokens, outputTokens, cacheReadTokens = 0, timestamp = Date.now()) {
  // Batch API strictly enforces standard speed rate base (never fast mode)
  const rates = getModelRates(actualModel, undefined, timestamp, '5m', 0, 'standard');
  const uncachedInput = Math.max(0, inputTokens - cacheReadTokens);
  
  const regularCostUsd = (uncachedInput * rates.inputRate) + 
                         (cacheReadTokens * rates.cacheReadRate) + 
                         (outputTokens * rates.outputRate);
  
  const batchCostUsd = regularCostUsd * 0.5;
  const savingsUsd = regularCostUsd - batchCostUsd;

  return {
    regularCostUsd: Number(regularCostUsd.toFixed(6)),
    batchCostUsd: Number(batchCostUsd.toFixed(6)),
    savingsUsd: Number(savingsUsd.toFixed(6))
  };
}

/**
 * Completes a Batch Job, calculates 50% batch discount costs, updates prompt_logs, and fires webhook callback.
 */
export async function completeBatchJobRecord({
  batchJobId,
  inputTokens = 0,
  outputTokens = 0,
  cacheReadTokens = 0,
  resultPayload = {}
}) {
  const job = await getBatchJobStatus(batchJobId);
  if (!job) throw new Error(`Batch job not found: ${batchJobId}`);

  const requestTimestamp = job.created_at ? new Date(job.created_at).getTime() : Date.now();
  const { regularCostUsd, batchCostUsd, savingsUsd } = calculateBatchSavings(
    job.actual_model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    requestTimestamp
  );

  await query(
    `UPDATE public.batch_jobs
     SET status = 'completed',
         input_tokens = $1,
         output_tokens = $2,
         cache_read_tokens = $3,
         regular_cost_usd = $4,
         batch_cost_usd = $5,
         savings_usd = $6,
         result_payload = $7,
         completed_at = NOW(),
         updated_at = NOW()
     WHERE id = $8`,
    [
      inputTokens,
      outputTokens,
      cacheReadTokens,
      regularCostUsd,
      batchCostUsd,
      savingsUsd,
      JSON.stringify(resultPayload),
      batchJobId
    ]
  );

  // Update prompt_logs record with actual token counts and 50% batch cost
  await query(
    `UPDATE prompt_logs
     SET input_tokens = $1,
         output_tokens = $2,
         cache_read_tokens = $3,
         cost_usd = $4,
         cost_is_estimated = false,
         completion_text = $5
     WHERE org_id = $6 AND developer_key_id = $7 AND session_id = $8`,
    [
      inputTokens,
      outputTokens,
      cacheReadTokens,
      batchCostUsd,
      JSON.stringify(resultPayload).slice(0, 500),
      job.org_id,
      job.developer_key_id,
      job.session_id
    ]
  );

  if (job.callback_url) {
    dispatchBatchCallback(job.callback_url, {
      id: batchJobId,
      status: 'completed',
      actual_model: job.actual_model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      regular_cost_usd: regularCostUsd,
      batch_cost_usd: batchCostUsd,
      savings_usd: savingsUsd,
      result_payload: resultPayload
    }).catch(e => console.error('[Batch Callback Completion Error]:', e.message));
  }

  return getBatchJobStatus(batchJobId);
}
/**
 * Enforces 24-Hour SLA Expiry and Dead-Letter Callback Dispatching.
 */
export async function pollBatchJobsAndEnforceSla() {
  try {
    // Find pending jobs older than 24 hours (86400 seconds)
    const expiredJobsRes = await query(
      `SELECT id, org_id, developer_key_id, session_id, callback_url, created_at
       FROM public.batch_jobs
       WHERE status = 'pending' AND created_at < NOW() - INTERVAL '24 hours'`
    );

    for (const job of expiredJobsRes.rows) {
      await query(
        `UPDATE public.batch_jobs
         SET status = 'expired',
             error_message = 'Upstream provider SLA window (24h) elapsed without completion',
             updated_at = NOW()
         WHERE id = $1`,
        [job.id]
      );

      // Dispatch Dead-Letter Callback if callback_url exists
      if (job.callback_url) {
        dispatchBatchCallback(job.callback_url, {
          id: job.id,
          status: 'expired',
          error: 'Upstream provider SLA window (24h) elapsed without completion',
          created_at: job.created_at
        }).catch(e => console.error('[Batch Callback Dead-Letter Error]:', e.message));
      }
    }
  } catch (err) {
    console.error('[Batch SLA Poller Error]:', err.message);
  }
}

/**
 * Dispatches out-of-band HTTP POST callback notification to developer webhook URL.
 */
async function dispatchBatchCallback(url, payload) {
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'SaaSCheck-Batch-Notifier/1.0' },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    console.error(`[Batch Webhook Notification Failed] URL: ${url}`, err.message);
  }
}

/**
 * Initializes in-process background poller (30s interval).
 */
let pollerTimer = null;
export function initBatchPoller() {
  if (pollerTimer) return;
  pollerTimer = setInterval(() => {
    pollBatchJobsAndEnforceSla().catch(e => console.error('[Batch Poller Error]:', e.message));
  }, 30000);
}
