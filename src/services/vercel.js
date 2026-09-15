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
    token = String(config.token || '').trim();
    teamId = String(config.teamId || '').trim();
  } catch (e) {
    return { valid: false, error: 'Invalid Vercel credentials format. Expected JSON: {"token": "...", "teamId": "..."}' };
  }

  if (!token) {
    return { valid: false, error: 'Vercel API token is required.' };
  }
  if (!teamId) {
    return { valid: false, error: 'Vercel Team ID is required.' };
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
  token = String(token || '').trim();
  teamId = String(teamId || '').trim();

  console.log(`[Vercel Poller] Fetching charges for team "${teamId}" from ${startDate} to ${endDate}`);

  const url = `https://api.vercel.com/v1/billing/charges?teamId=${encodeURIComponent(teamId)}&from=${startDate}&to=${endDate}`;

  try {
    const bodyText = await executeWithRetry(async () => {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const err = new Error(errorData.error?.message || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }

      return await res.text();
    });

    const lines = bodyText.split('\n').filter(line => line.trim() !== '');
    const finalRows = [];
    const startObj = new Date(startDate);
    const endObj = new Date(endDate);

    for (const line of lines) {
      try {
        const charge = JSON.parse(line);

        // Filter by date bucket if within polled window (supports ChargePeriodStart ISO format or ChargeDate)
        const dateBucketStr = charge.ChargePeriodStart
          ? charge.ChargePeriodStart.split('T')[0]
          : (charge.ChargeDate || startDate);
        const recordDate = new Date(dateBucketStr);

        if (recordDate < startObj || recordDate > endObj) {
          continue;
        }

        // Map FOCUS v1.3 fields to SaaSCheck database columns
        // Official OpenAPI schema required properties: ServiceName, PricingUnit/ConsumedUnit, BilledCost
        const resourceOrSku = charge.ServiceName || charge.SkuName || charge.ChargeDescription || 'Vercel Resource';
        const quantity = Number(charge.PricingQuantity ?? charge.ConsumedQuantity ?? 0);
        const unit = charge.PricingUnit || charge.ConsumedUnit || charge.UsageUnit || 'units';
        const costUsd = Number(charge.BilledCost ?? charge.EffectiveCost ?? 0);

        if (quantity === 0 && costUsd === 0) {
          continue;
        }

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
          cost_is_estimated: false
        });
      } catch (err) {
        console.error('[Vercel Poller] Failed to parse JSONL line:', err.message);
      }
    }

    return finalRows;
  } catch (err) {
    console.error('[Vercel Poller] Polling charges failed:', err.message);
    throw err;
  }
}
