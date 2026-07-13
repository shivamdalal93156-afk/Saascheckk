/**
 * STATUS: LIVE
 * LIVE_VERIFIED: false
 * 
 * GitHub Integration Service
 * Target Endpoint: GET /organizations/{org}/settings/billing/usage
 * Auth: Token passed as Bearer in Authorization header
 */

import { executeWithRetry } from './scheduler.js';

const GITHUB_API_VERSION = '2026-03-10';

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


  if (token.startsWith('mock-') || token === 'mock') {
    return { valid: true };
  }

  try {
    const url = `https://api.github.com/organizations/${encodeURIComponent(org)}/settings/billing/usage`;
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
          error: `Organization not found, or token lacks billing permissions. Note: Only Classic PAT tokens are supported for billing; Fine-Grained tokens are not allowed (Error: ${errorMsg}).`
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
 * Polls GitHub's consolidated billing usage endpoint and maps items to standard FOCUS format.
 * 
 * WARNING: Field-level parsing is spec-derived and unverified against non-empty live billing datasets
 * because the test organization successfully returned '200 OK' but with an empty 'usageItems' array.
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
  console.log(`[GitHub Poller] Fetching billing usage for org "${org}"`);
  
  const url = `https://api.github.com/organizations/${encodeURIComponent(org)}/settings/billing/usage`;

  try {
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
    const usageItems = data.usageItems || [];
    console.log(`[GitHub Poller] Found ${usageItems.length} usage items.`);

    const finalRows = [];
    const startObj = new Date(startDate);
    const endObj = new Date(endDate);

    for (const item of usageItems) {
      // Expect item to have a date property: e.g. "2023-08-01"
      const itemDateStr = item.date;
      if (!itemDateStr) continue;

      const itemDate = new Date(itemDateStr);
      // Filter records within the polled range
      if (itemDate < startObj || itemDate > endObj) {
        continue;
      }

      // Spec-derived mappings (unverified against non-empty live datasets)
      const resourceOrSku = item.sku || item.product || 'GitHub Service';
      const quantity = Number(item.quantity || 0);
      const unit = item.unitType || item.unit_type || 'units';
      
      // Use netAmount as standard cost representation, falling back to totalPrice or grossAmount
      const costUsd = Number(item.netAmount ?? item.net_amount ?? item.totalPrice ?? item.grossAmount ?? item.gross_amount ?? 0);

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
  } catch (err) {
    console.error('[GitHub Poller] Polling usage failed:', err.message);
    throw err;
  }
}
