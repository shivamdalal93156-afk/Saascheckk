/**
 * STATUS: LIVE
 * LIVE_VERIFIED: false
 * 
 * GitHub Integration Service
 * Target Endpoint: GET /organizations/{org}/settings/billing/usage
 * Auth: Token passed as Bearer in Authorization header
 */

import { executeWithRetry } from './scheduler.js';

const GITHUB_API_VERSION = '2022-11-28';

/**
 * Validates GitHub Personal Access Token (PAT) and Organization access.
 * Queries GitHub's documented organization billing usage endpoint.
 * 
 * @param {string} apiKey - Decrypted credentials string (JSON format)
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
export async function validateGitHubKey(apiKey) {
  let token = '';
  let org = '';

  try {
    const config = JSON.parse(apiKey);
    token = config.token;
    org = config.org;
  } catch (e) {
    return { valid: false, error: 'Invalid GitHub credentials format. Expected JSON: {"token": "...", "org": "..."}' };
  }

  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'GitHub Personal Access Token (PAT) is required.' };
  }
  if (!org || typeof org !== 'string') {
    return { valid: false, error: 'GitHub Organization Name is required.' };
  }

  try {
    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth() + 1;
    const url = `https://api.github.com/organizations/${encodeURIComponent(org)}/settings/billing/usage?year=${currentYear}&month=${currentMonth}`;
    
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
        'User-Agent': 'SaaSCheck-Agent'
      }
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const errorMsg = errorData.message || `HTTP ${res.status} ${res.statusText}`;
      
      // Improve 404 messaging to clarify Fine-Grained vs Classic PAT support
      if (res.status === 404) {
        return { 
          valid: false, 
          error: `Organization not found, or token lacks billing permissions. Requires a Fine-Grained PAT with Organization 'Administration: read' permission or a Classic PAT with 'read:org' scope (Error: ${errorMsg}).`
        };
      }
      return { valid: false, error: errorMsg };
    }

    return { valid: true };
  } catch (err) {
    return { valid: false, error: `Network error: ${err.message}` };
  }
}

/**
 * Computes all unique { year, month } pairs between two YYYY-MM-DD date strings.
 */
function getYearMonthIntervals(startDateStr, endDateStr) {
  const [sYear, sMonth] = startDateStr.split('-').map(Number);
  const [eYear, eMonth] = endDateStr.split('-').map(Number);

  const intervals = [];
  let curYear = sYear;
  let curMonth = sMonth;

  while (curYear < eYear || (curYear === eYear && curMonth <= eMonth)) {
    intervals.push({ year: curYear, month: curMonth });
    curMonth++;
    if (curMonth > 12) {
      curMonth = 1;
      curYear++;
    }
  }

  return intervals;
}

/**
 * Polls GitHub's consolidated billing usage endpoint and maps items to standard FOCUS format.
 * Explicitly passes year and month parameters to prevent defaulting to current month/year.
 * 
 * @param {string} token - GitHub Access Token
 * @param {string} org - GitHub organization name
 * @param {string} orgId - SaaSCheck organization UUID
 * @param {string} integrationId - SaaSCheck integration UUID
 * @param {string} startDate - Start date (YYYY-MM-DD)
 * @param {string} endDate - End date (YYYY-MM-DD)
 * @returns {Promise<Array>} - Normalized rows to upsert
 */
export async function pollGitHubUsage(token, org, orgId, integrationId, startDate, endDate) {
  console.log(`[GitHub Poller] Fetching billing usage for org "${org}" from ${startDate} to ${endDate}`);
  
  const intervals = getYearMonthIntervals(startDate, endDate);
  const allUsageItems = [];

  for (const { year, month } of intervals) {
    const url = `https://api.github.com/organizations/${encodeURIComponent(org)}/settings/billing/usage?year=${year}&month=${month}`;

    const bodyText = await executeWithRetry(async () => {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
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
    const monthItems = data.usageItems || [];
    allUsageItems.push(...monthItems);
  }

  console.log(`[GitHub Poller] Found ${allUsageItems.length} total usage items across ${intervals.length} monthly query intervals.`);

  const finalRows = [];

  for (const item of allUsageItems) {
    const itemDateStr = item.date;
    if (!itemDateStr) continue;

    // Filter to requested date window (inclusive)
    if (itemDateStr < startDate || itemDateStr > endDate) {
      continue;
    }

    // Exact documented schema mapping: product, sku, quantity, unitType, netAmount
    const resourceOrSku = item.sku || item.product || 'GitHub Service';
    const quantity = Number(item.quantity || 0);
    const unit = item.unitType || 'units';
    const costUsd = Number(item.netAmount || 0);

    finalRows.push({
      org_id: orgId,
      integration_id: integrationId,
      provider: 'github',
      resource_or_sku: resourceOrSku,
      date_bucket: itemDateStr,
      quantity,
      unit,
      cost_usd: Number(costUsd.toFixed(6)),
      raw_response_json: item,
      cost_is_estimated: false
    });
  }

  return finalRows;
}
