/**
 * STATUS: MOCK
 * LIVE_VERIFIED: false
 * BLOCKED: Pro/Enterprise plan
 * 
 * Vercel Integration Service
 * Target Endpoint: GET /v1/billing/charges (Only accessible on paid Pro/Enterprise teams)
 * Format: FOCUS v1.3 JSONL response
 */

import { executeWithRetry } from './scheduler.js';

// Hand-written standard FOCUS v1.3 JSONL fixture simulating Vercel project charges
const MOCK_VERCEL_FOCUS_FIXTURE = `
{"BillingAccountId":"team_saascheck","BillingCurrency":"USD","BilledCost":15.500000,"ChargeCategory":"Usage","ChargeDescription":"Vercel Serverless Functions Execution","ChargeDate":"2026-07-01","SkuName":"Serverless Functions CPU","PricingQuantity":62.0,"UsageUnit":"GB-Hours"}
{"BillingAccountId":"team_saascheck","BillingCurrency":"USD","BilledCost":4.200000,"ChargeCategory":"Usage","ChargeDescription":"Edge Middleware Invocations","ChargeDate":"2026-07-01","SkuName":"Edge Middleware Requests","PricingQuantity":2100000,"UsageUnit":"requests"}
{"BillingAccountId":"team_saascheck","BillingCurrency":"USD","BilledCost":12.000000,"ChargeCategory":"Usage","ChargeDescription":"Fast Data Cache Ingress","ChargeDate":"2026-07-01","SkuName":"Data Cache Ingress","PricingQuantity":8.0,"UsageUnit":"GB"}
{"BillingAccountId":"team_saascheck","BillingCurrency":"USD","BilledCost":0.000000,"ChargeCategory":"Usage","ChargeDescription":"Hobby Bandwidth","ChargeDate":"2026-07-01","SkuName":"Bandwidth","PricingQuantity":10.5,"UsageUnit":"GB"}
`.trim();

/**
 * Validates Vercel credentials (compound JSON string of token and teamId).
 * Queries Vercel projects list scoped to the teamId.
 * 
 * @param {string} apiKey - Decrypted credentials string (JSON format)
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
export async function validateVercelKey(apiKey) {
  let token = '';
  let teamId = '';

  try {
    const config = JSON.parse(apiKey);
    token = config.token;
    teamId = config.teamId;
  } catch (e) {
    return { valid: false, error: 'Invalid Vercel credentials format. Expected JSON: {"token": "...", "teamId": "..."}' };
  }

  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Vercel API token is required.' };
  }
  if (!teamId || typeof teamId !== 'string') {
    return { valid: false, error: 'Vercel Team ID is required.' };
  }


  if (process.env.NODE_ENV === 'test' && (token.startsWith('mock-') || token === 'mock')) {
    return { valid: true };
  }

  try {
    // Call projects list endpoint scoped to the target team namespace to verify access
    const url = `https://api.vercel.com/v1/projects?teamId=${encodeURIComponent(teamId)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const errorMsg = errorData.error?.message || `HTTP ${res.status} ${res.statusText}`;
      return { valid: false, error: errorMsg };
    }

    return { valid: true };
  } catch (err) {
    return { valid: false, error: `Network/connection error: ${err.message}` };
  }
}

/**
 * Polls Vercel's programmatic charges API.
 * MOCK: Stubbed response using FOCUS v1.3 JSONL fixture since charges API is Pro/Enterprise only.
 * 
 * @param {string} token - Vercel API token
 * @param {string} teamId - Vercel Team ID
 * @param {string} orgId - SaaSCheck organization UUID
 * @param {string} integrationId - SaaSCheck integration UUID
 * @param {string} startDate - Start date (YYYY-MM-DD)
 * @param {string} endDate - End date (YYYY-MM-DD)
 * @returns {Promise<Array>} - Normalized rows to upsert
 */
export async function pollVercelUsage(token, teamId, orgId, integrationId, startDate, endDate) {
  console.log(`[Vercel Poller] MOCK: Stubbing responses from FOCUS v1.3 fixture for date range: ${startDate} to ${endDate}`);

  // MOCK: Under the Pro/Enterprise requirement, we stub the charges JSONL response
  const bodyText = MOCK_VERCEL_FOCUS_FIXTURE;

  const lines = bodyText.split('\n').filter(line => line.trim() !== '');
  const finalRows = [];
  const startObj = new Date(startDate);
  const endObj = new Date(endDate);

  for (const line of lines) {
    try {
      const charge = JSON.parse(line);

      // Filter by date bucket if within polled window
      const dateBucketStr = charge.ChargeDate || startDate;
      const recordDate = new Date(dateBucketStr);

      if (recordDate < startObj || recordDate > endObj) {
        continue;
      }

      // Map FOCUS v1.3 fields to SaaSCheck database columns
      const resourceOrSku = charge.SkuName || 'Vercel Resource';
      const quantity = Number(charge.PricingQuantity || 0);
      const unit = charge.UsageUnit || 'units';
      const costUsd = Number(charge.BilledCost || 0);

      finalRows.push({
        org_id: orgId,
        integration_id: integrationId,
        provider: 'vercel',
        resource_or_sku: resourceOrSku,
        date_bucket: dateBucketStr,
        quantity,
        unit,
        cost_usd: Number(costUsd.toFixed(6)),
        raw_response_json: charge,
        cost_is_estimated: true
      });
    } catch (err) {
      console.error('[Vercel Poller] Failed to parse JSONL line:', err.message);
    }
  }

  return finalRows;
}
