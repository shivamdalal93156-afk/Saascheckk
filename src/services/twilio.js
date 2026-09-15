/**
 * STATUS: LIVE
 * LIVE_VERIFIED: false
 * 
 * Twilio Integration Service
 * Target Endpoint: GET /2010-04-01/Accounts/{AccountSid}/Usage/Records.json
 * Auth: HTTP Basic Auth (AccountSid as username, AuthToken as password)
 */

import { executeWithRetry } from './scheduler.js';

/**
 * Validates Twilio credentials (compound JSON containing accountSid and authToken).
 * Queries the Usage/Records endpoint with a small page size to verify access.
 * 
 * @param {string} apiKey - JSON string containing accountSid and authToken
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
export async function validateTwilioKey(apiKey) {
  let accountSid = '';
  let authToken = '';

  try {
    const config = JSON.parse(apiKey);
    accountSid = String(config.accountSid || '').trim();
    authToken = String(config.authToken || '').trim();
  } catch (e) {
    return { valid: false, error: 'Invalid Twilio credentials format. Expected JSON: {"accountSid": "...", "authToken": "..."}' };
  }

  if (!accountSid) {
    return { valid: false, error: 'Twilio Account SID is required.' };
  }
  if (!authToken) {
    return { valid: false, error: 'Twilio Auth Token is required.' };
  }

  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Usage/Records.json?PageSize=1`;
  const authHeader = 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': authHeader,
        'Accept': 'application/json',
        'User-Agent': 'SaaSCheck-Agent'
      }
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const errorMsg = errorData.message || `HTTP ${res.status} ${res.statusText}`;
      return { valid: false, error: errorMsg };
    }

    return { valid: true };
  } catch (err) {
    return { valid: false, error: `Network error: ${err.message}` };
  }
}

/**
 * Polls Twilio usage records filtered by start and end dates.
 * Automatically pages through all result pages via next_page_uri.
 * 
 * @param {string} accountSid - Twilio Account SID
 * @param {string} authToken - Twilio Auth Token
 * @param {string} orgId - SaaSCheck organization UUID
 * @param {string} integrationId - SaaSCheck integration UUID
 * @param {string} startDate - Start date (YYYY-MM-DD)
 * @param {string} endDate - End date (YYYY-MM-DD)
 * @returns {Promise<Array>} - Normalized rows to upsert into infra_usage
 */
export async function pollTwilioUsage(accountSid, authToken, orgId, integrationId, startDate, endDate) {
  accountSid = String(accountSid || '').trim();
  authToken = String(authToken || '').trim();
  console.log(`[Twilio Poller] Fetching usage from ${startDate} to ${endDate} for SID "${accountSid}"`);

  // Construct the URL with Twilio date filters and PageSize=1000
  const params = new URLSearchParams();
  params.append('StartDate', startDate);
  params.append('EndDate', endDate);
  params.append('PageSize', '1000');
  
  let currentUrl = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Usage/Records.json?${params.toString()}`;
  const authHeader = 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const allRecords = [];

  while (currentUrl) {
    const bodyText = await executeWithRetry(async () => {
      const res = await fetch(currentUrl, {
        method: 'GET',
        headers: {
          'Authorization': authHeader,
          'Accept': 'application/json',
          'User-Agent': 'SaaSCheck-Agent'
        }
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const err = new Error(errorData.message || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }

      return await res.text();
    });

    const data = JSON.parse(bodyText);
    const records = data.usage_records || [];
    allRecords.push(...records);

    if (data.next_page_uri) {
      currentUrl = data.next_page_uri.startsWith('http')
        ? data.next_page_uri
        : `https://api.twilio.com${data.next_page_uri}`;
    } else {
      currentUrl = null;
    }
  }

  console.log(`[Twilio Poller] Found ${allRecords.length} usage records across all pages.`);

  const finalRows = [];

  for (const record of allRecords) {
    // Skip aggregate category 'totalprice' to prevent double-counting with granular categories
    if (record.category === 'totalprice') {
      continue;
    }

    const quantity = Number(record.usage || 0);
    const costUsd = Number(record.price || 0);
    
    // Filter out zero-usage, zero-cost records to keep DB clean
    if (quantity === 0 && costUsd === 0) {
      continue;
    }

    // Map to standard database columns for infra_usage
    // Twilio start_date/end_date typically align with YYYY-MM-DD
    const dateBucket = record.end_date || record.start_date || endDate;

    finalRows.push({
      org_id: orgId,
      integration_id: integrationId,
      provider: 'twilio',
      resource_or_sku: record.category || 'twilio-resource',
      date_bucket: dateBucket,
      quantity,
      unit: record.usage_unit || 'units',
      cost_usd: Number(costUsd.toFixed(6)),
      raw_response_json: record,
      cost_is_estimated: false
    });
  }

  return finalRows;
}
