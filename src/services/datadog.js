/**
 * STATUS: MIXED (Usage: LIVE, Cost: MOCK)
 * LIVE_VERIFIED: false
 * 
 * Datadog Integration Service
 * Target Endpoints:
 * - GET /api/v2/usage/summary (LIVE usage statistics)
 * - GET /api/v2/usage/historical_cost (MOCKED cost statistics, due to parent-org verification limits)
 * Auth: DD-API-KEY and DD-APPLICATION-KEY headers
 */

import { executeWithRetry } from './scheduler.js';

/**
 * Resolves Datadog Base API URL based on region setting.
 * Defaults to US1 (api.datadoghq.com).
 * 
 * @param {string} region - Datadog region (e.g. us, us3, us5, eu, ap1)
 * @returns {string} Base API URL
 */
function getDatadogBaseUrl(region) {
  const cleanRegion = (region || 'us').toLowerCase().trim();
  switch (cleanRegion) {
    case 'us3':
      return 'https://api.datadoghq.us3';
    case 'us5':
      return 'https://api.datadoghq.us5';
    case 'eu':
      return 'https://api.datadoghq.eu';
    case 'ap1':
      return 'https://api.ap1.datadoghq.com';
    case 'gov':
      return 'https://api.ddog-gov.com';
    case 'us':
    default:
      return 'https://api.datadoghq.com';
  }
}

/**
 * Validates Datadog credentials (compound JSON string of apiKey, appKey, and region).
 * Queries the `/api/v2/usage/summary` endpoint for the current month.
 * 
 * @param {string} apiKey - Decrypted credentials string (JSON format)
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
export async function validateDatadogKey(apiKey) {
  let ddApiKey = '';
  let ddAppKey = '';
  let region = 'us';

  try {
    const config = JSON.parse(apiKey);
    ddApiKey = String(config.apiKey || '').trim();
    ddAppKey = String(config.appKey || '').trim();
    region = String(config.region || 'us').toLowerCase().trim();
  } catch (e) {
    return { valid: false, error: 'Invalid Datadog credentials format. Expected JSON: {"apiKey": "...", "appKey": "...", "region": "..."}' };
  }

  if (!ddApiKey) {
    return { valid: false, error: 'Datadog API Key (apiKey) is required.' };
  }
  if (!ddAppKey) {
    return { valid: false, error: 'Datadog Application Key (appKey) is required.' };
  }

  const baseUrl = getDatadogBaseUrl(region);
  const currentMonth = new Date().toISOString().substring(0, 7);
  const url = `${baseUrl}/api/v2/usage/summary?from_month=${currentMonth}&to_month=${currentMonth}`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'DD-API-KEY': ddApiKey,
        'DD-APPLICATION-KEY': ddAppKey,
        'Accept': 'application/json',
        'User-Agent': 'SaaSCheck-Agent'
      }
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const errorMsg = errorData.errors?.join(', ') || `HTTP ${res.status} ${res.statusText}`;
      return { valid: false, error: errorMsg };
    }

    return { valid: true };
  } catch (err) {
    return { valid: false, error: `Network error: ${err.message}` };
  }
}

/**
 * Polls Datadog usage and cost data.
 * 
 * 1. Attempts GET /api/v2/usage/historical_cost (official documented cost API for parent/root orgs).
 * 2. If unavailable (e.g. non-parent account or lacks billing_read), attempts GET /api/v2/usage/estimated_cost.
 * 3. If cost APIs are inaccessible, falls back to GET /api/v2/usage/summary to report usage metric
 *    quantities with cost_usd = 0 and an explicit reason flag. NEVER uses synthetic pricing multipliers.
 * 
 * @param {string} ddApiKey - Datadog API Key
 * @param {string} ddAppKey - Datadog Application Key
 * @param {string} region - Datadog region (e.g. 'us', 'eu')
 * @param {string} orgId - SaaSCheck organization UUID
 * @param {string} integrationId - SaaSCheck integration UUID
 * @param {string} startDate - Start date (YYYY-MM-DD)
 * @param {string} endDate - End date (YYYY-MM-DD)
 * @returns {Promise<Array>} - Normalized rows to upsert into infra_usage
 */
export async function pollDatadogUsage(ddApiKey, ddAppKey, region, orgId, integrationId, startDate, endDate) {
  ddApiKey = String(ddApiKey || '').trim();
  ddAppKey = String(ddAppKey || '').trim();
  region = String(region || 'us').toLowerCase().trim();

  console.log(`[Datadog Poller] Fetching usage & cost from ${startDate} to ${endDate} (Region: ${region})`);

  const baseUrl = getDatadogBaseUrl(region);
  const startMonth = startDate.substring(0, 7);
  const endMonth = endDate.substring(0, 7);

  const headers = {
    'DD-API-KEY': ddApiKey,
    'DD-APPLICATION-KEY': ddAppKey,
    'Accept': 'application/json',
    'User-Agent': 'SaaSCheck-Agent'
  };

  // 1. Attempt official historical_cost endpoint
  try {
    const historicalUrl = `${baseUrl}/api/v2/usage/historical_cost?start_month=${startMonth}&end_month=${endMonth}&view=summary`;
    console.log(`[Datadog Poller] Querying official historical_cost endpoint: ${historicalUrl}`);

    const res = await fetch(historicalUrl, { method: 'GET', headers });
    if (res.ok) {
      const data = typeof res.json === 'function' ? await res.json() : JSON.parse(await res.text());
      const orgItems = Array.isArray(data.data) ? data.data : [];
      const costRows = [];

      for (const item of orgItems) {
        const itemDateStr = item.attributes?.date ? item.attributes.date.split('T')[0] : `${startMonth}-01`;
        const charges = item.attributes?.charges || [];

        for (const charge of charges) {
          const cost = Number(charge.cost || 0);
          if (cost === 0) continue;

          costRows.push({
            org_id: orgId,
            integration_id: integrationId,
            provider: 'datadog',
            resource_or_sku: charge.product_name || 'datadog_charge',
            date_bucket: itemDateStr,
            quantity: 1,
            unit: charge.charge_type || 'charges',
            cost_usd: Number(cost.toFixed(6)),
            raw_response_json: { ...charge, org_context: item.attributes },
            cost_is_estimated: false
          });
        }
      }

      if (costRows.length > 0) {
        console.log(`[Datadog Poller] Successfully ingested ${costRows.length} real cost rows from historical_cost.`);
        return costRows;
      } else {
        console.log(`[Datadog Poller] historical_cost returned 200 OK but no billed charges found (e.g. current month lag where data is unavailable until 16th of next month). Falling back to estimated_cost.`);
      }
    } else {
      console.log(`[Datadog Poller] historical_cost returned HTTP ${res.status} (likely non-parent org or lacks billing_read).`);
    }
  } catch (err) {
    console.warn(`[Datadog Poller] historical_cost query failed: ${err.message}`);
  }

  // 2. Attempt official estimated_cost endpoint for current/recent months
  try {
    const estimatedUrl = `${baseUrl}/api/v2/usage/estimated_cost?start_month=${startMonth}&end_month=${endMonth}&view=summary`;
    console.log(`[Datadog Poller] Querying official estimated_cost endpoint: ${estimatedUrl}`);

    const res = await fetch(estimatedUrl, { method: 'GET', headers });
    if (res.ok) {
      const data = typeof res.json === 'function' ? await res.json() : JSON.parse(await res.text());
      const orgItems = Array.isArray(data.data) ? data.data : [];
      const costRows = [];

      for (const item of orgItems) {
        const itemDateStr = item.attributes?.date ? item.attributes.date.split('T')[0] : `${startMonth}-01`;
        const charges = item.attributes?.charges || [];

        for (const charge of charges) {
          const cost = Number(charge.cost || 0);
          if (cost === 0) continue;

          costRows.push({
            org_id: orgId,
            integration_id: integrationId,
            provider: 'datadog',
            resource_or_sku: charge.product_name || 'datadog_charge',
            date_bucket: itemDateStr,
            quantity: 1,
            unit: charge.charge_type || 'charges',
            cost_usd: Number(cost.toFixed(6)),
            raw_response_json: { ...charge, org_context: item.attributes },
            cost_is_estimated: true
          });
        }
      }

      if (costRows.length > 0) {
        console.log(`[Datadog Poller] Successfully ingested ${costRows.length} estimated cost rows from estimated_cost.`);
        return costRows;
      } else {
        console.log(`[Datadog Poller] estimated_cost returned 200 OK but no estimated charges found. Falling back to usage/summary.`);
      }
    } else {
      console.log(`[Datadog Poller] estimated_cost returned HTTP ${res.status}.`);
    }
  } catch (err) {
    console.warn(`[Datadog Poller] estimated_cost query failed: ${err.message}`);
  }

  // 3. Fallback to usage summary for usage metric quantities (ZERO synthetic cost calculation)
  console.log(`[Datadog Poller] Cost endpoints unavailable. Falling back to usage/summary metrics with zero cost.`);
  const summaryUrl = `${baseUrl}/api/v2/usage/summary?from_month=${startMonth}&to_month=${endMonth}`;

  const bodyText = await executeWithRetry(async () => {
    const res = await fetch(summaryUrl, { method: 'GET', headers });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const err = new Error(errorData.errors?.join(', ') || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.text();
  });

  const data = JSON.parse(bodyText);
  const usageList = data.data?.attributes?.usage || [];
  console.log(`[Datadog Poller] Found ${usageList.length} daily usage summary records.`);

  const finalRows = [];
  const startObj = new Date(startDate);
  const endObj = new Date(endDate);
  const ignoreKeys = new Set(['date', 'org_name', 'public_id']);

  for (const record of usageList) {
    const recordDateStr = record.date ? record.date.split('T')[0] : null;
    if (!recordDateStr) continue;

    const recordDate = new Date(recordDateStr);
    if (recordDate < startObj || recordDate > endObj) {
      continue;
    }

    for (const [key, value] of Object.entries(record)) {
      if (ignoreKeys.has(key)) continue;

      const quantity = Number(value || 0);
      if (quantity === 0) continue;

      let unit = 'units';
      if (key.includes('bytes') || key.includes('size')) {
        unit = 'bytes';
      } else if (key.includes('count') || key.includes('number')) {
        unit = 'count';
      } else if (key.includes('host') || key.includes('agent')) {
        unit = 'hosts';
      }

      // Cost is NOT available from usage/summary.
      // Set cost_usd to 0 with an explicit status note. ZERO synthetic formulas.
      finalRows.push({
        org_id: orgId,
        integration_id: integrationId,
        provider: 'datadog',
        resource_or_sku: key,
        date_bucket: recordDateStr,
        quantity,
        unit,
        cost_usd: 0,
        raw_response_json: {
          ...record,
          cost_status: "Cost unavailable: requires Datadog parent-level organization with 'billing_read' permission."
        },
        cost_is_estimated: false
      });
    }
  }

  return finalRows;
}
