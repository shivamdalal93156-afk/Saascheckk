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
    ddApiKey = config.apiKey;
    ddAppKey = config.appKey;
    region = config.region || 'us';
  } catch (e) {
    return { valid: false, error: 'Invalid Datadog credentials format. Expected JSON: {"apiKey": "...", "appKey": "...", "region": "..."}' };
  }

  if (!ddApiKey || typeof ddApiKey !== 'string') {
    return { valid: false, error: 'Datadog API Key (apiKey) is required.' };
  }
  if (!ddAppKey || typeof ddAppKey !== 'string') {
    return { valid: false, error: 'Datadog Application Key (appKey) is required.' };
  }


  if (process.env.NODE_ENV === 'test' && (ddApiKey.startsWith('mock-') || ddApiKey === 'mock')) {
    return { valid: true };
  }

  const baseUrl = getDatadogBaseUrl(region);
  // Get current YYYY-MM format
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
 * Polls Datadog usage summary metrics and mocks costs under local rules.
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
  console.log(`[Datadog Poller] Fetching usage from ${startDate} to ${endDate} (Region: ${region})`);


  const baseUrl = getDatadogBaseUrl(region);
  
  // Extract month ranges: YYYY-MM
  const startMonth = startDate.substring(0, 7);
  const endMonth = endDate.substring(0, 7);

  const url = `${baseUrl}/api/v2/usage/summary?from_month=${startMonth}&to_month=${endMonth}`;

  try {
    let bodyText;
    if (ddApiKey.startsWith('mock-') || ddApiKey === 'mock') {
      console.log('[Datadog Poller] MOCK: Stubbing responses from mock attributes object');
      bodyText = JSON.stringify({
        data: {
          type: 'usage_summary',
          attributes: {
            usage: [
              {
                date: startDate + 'T00:00:00+00:00',
                org_name: 'E2E Test Org',
                public_id: 'ab12cd34',
                infra_host_top99p: 12,
                apm_host_top99p: 8,
                indexed_events_count: 500000,
                zero_metric: 0
              }
            ]
          }
        }
      });
    } else {
      bodyText = await executeWithRetry(async () => {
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
          const err = new Error(errorData.errors?.join(', ') || `HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }

        return await res.text();
      });
    }

    const data = JSON.parse(bodyText);
    const usageList = data.data?.attributes?.usage || [];
    console.log(`[Datadog Poller] Found ${usageList.length} daily usage summary records.`);

    const finalRows = [];
    const startObj = new Date(startDate);
    const endObj = new Date(endDate);

    // List of keys to ignore when mapping metrics to resource SKUs
    const ignoreKeys = new Set(['date', 'org_name', 'public_id']);

    for (const record of usageList) {
      const recordDateStr = record.date ? record.date.split('T')[0] : null;
      if (!recordDateStr) continue;

      const recordDate = new Date(recordDateStr);
      // Filter by polled window
      if (recordDate < startObj || recordDate > endObj) {
        continue;
      }

      // Loop through all properties in the daily record to extract active metrics
      for (const [key, value] of Object.entries(record)) {
        if (ignoreKeys.has(key)) continue;

        const quantity = Number(value || 0);
        if (quantity === 0) continue; // Skip inactive products

        // Determine unit based on metric key names
        let unit = 'units';
        if (key.includes('bytes') || key.includes('size')) {
          unit = 'bytes';
        } else if (key.includes('count') || key.includes('number')) {
          unit = 'count';
        } else if (key.includes('host') || key.includes('agent')) {
          unit = 'hosts';
        }

        // MOCK: parent-org requirement unverified
        // TODO: Swap in real GET /api/v2/usage/historical_cost cost aggregation once parent-org access is confirmed.
        // Currently, we estimate cost based on simple default tier rates.
        let costUsd = 0;
        if (key.includes('host') || key.includes('agent')) {
          costUsd = quantity * (15.00 / 30); // E.g., $15 per host per month, apportioned daily
        } else if (key.includes('indexed_events') || key.includes('logs')) {
          costUsd = (quantity / 1000000) * 0.10; // E.g., $0.10 per million events
        } else {
          costUsd = quantity * 0.0001; // Small scale pricing fallback
        }

        finalRows.push({
          org_id: orgId,
          integration_id: integrationId,
          provider: 'datadog',
          resource_or_sku: key,
          date_bucket: recordDateStr,
          quantity,
          unit,
          cost_usd: Number(costUsd.toFixed(6)),
          raw_response_json: record,
          cost_is_estimated: true
        });
      }
    }

    return finalRows;
  } catch (err) {
    console.error('[Datadog Poller] Polling summary failed:', err.message);
    throw err;
  }
}
