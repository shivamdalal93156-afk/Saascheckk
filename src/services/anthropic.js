import { executeWithRetry } from './scheduler.js';

/**
 * Validates the Anthropic API key live against the organization completions usage API.
 * 
 * @param {string} apiKey - Decrypted API key to validate
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
export async function validateAnthropicKey(apiKey) {
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.startsWith('sk-ant-admin')) {
    return { valid: false, error: 'Invalid API key format. Anthropic Admin keys must start with "sk-ant-admin".' };
  }


  // Calculate a minimal time window (last 2 hours) in ISO 8601 UTC
  const now = new Date();
  const start = new Date(now.getTime() - 2 * 60 * 60 * 1000);

  const params = new URLSearchParams();
  params.append('starting_at', start.toISOString());
  params.append('ending_at', now.toISOString());
  params.append('bucket_width', '1d');

  const url = `https://api.anthropic.com/v1/organizations/usage_report/messages?${params.toString()}`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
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
 * Helper to construct start and end dates in ISO 8601 format for Anthropic.
 */
function getISORange(startDateStr, endDateStr) {
  const [sYear, sMonth, sDay] = startDateStr.split('-').map(Number);
  const [eYear, eMonth, eDay] = endDateStr.split('-').map(Number);
  
  const startingAt = new Date(Date.UTC(sYear, sMonth - 1, sDay, 0, 0, 0)).toISOString();
  const endingAt = new Date(Date.UTC(eYear, eMonth - 1, eDay, 23, 59, 59)).toISOString();
  
  return { startingAt, endingAt };
}

/**
 * Polls Anthropic usage report and cost report, distributing costs proportionally by token share.
 * 
 * @param {string} apiKey - Decrypted organization API key
 * @param {string} orgId - SaaSCheck organization UUID
 * @param {string} integrationId - SaaSCheck integration UUID
 * @param {string} startDate - Start date string (YYYY-MM-DD)
 * @param {string} endDate - End date string (YYYY-MM-DD)
 * @returns {Promise<Array>} - Array of normalized rows to upsert
 */
export async function pollAnthropicUsage(apiKey, orgId, integrationId, startDate, endDate) {
  const { startingAt, endingAt } = getISORange(startDate, endDate);
  
  console.log(`[Anthropic Poller] Starting poll: ${startDate} to ${endDate} (ISO: ${startingAt} - ${endingAt})`);

  // 1. Fetch usage metrics (fully paginated using official 'page' param)
  const usageRecords = [];
  let nextCursor = null;
  let hasMore = true;

  while (hasMore) {
    const usageParams = new URLSearchParams();
    usageParams.append('starting_at', startingAt);
    usageParams.append('ending_at', endingAt);
    usageParams.append('bucket_width', '1d');
    usageParams.append('group_by[]', 'api_key_id');
    usageParams.append('group_by[]', 'workspace_id');
    usageParams.append('group_by[]', 'model');
    if (nextCursor) {
      usageParams.append('page', nextCursor);
    }

    const usageUrl = `https://api.anthropic.com/v1/organizations/usage_report/messages?${usageParams.toString()}`;

    const usageData = await executeWithRetry(async () => {
      const res = await fetch(usageUrl, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        }
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const err = new Error(errorData.error?.message || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return await res.json();
    });

    console.log('=== [RAW ANTHROPIC USAGE REPORT RESPONSE] ===');
    console.log(JSON.stringify(usageData, null, 2));
    console.log('============================================');

    // Documented schema supports time buckets with results[] or flat bucket records in data[]
    for (const entry of (usageData.data || [])) {
      const dateBucket = (entry.starting_at || startingAt).split('T')[0];
      if (Array.isArray(entry.results)) {
        for (const item of entry.results) {
          usageRecords.push({ ...item, date_bucket: dateBucket });
        }
      } else {
        usageRecords.push({ ...entry, date_bucket: dateBucket });
      }
    }

    hasMore = usageData.has_more || false;
    nextCursor = usageData.next_page || null;
  }

  console.log(`[Anthropic Poller] Fetched total of ${usageRecords.length} usage records.`);

  // 2. Fetch cost report (paginated using official 'page' param)
  const costMap = {};
  let costNextCursor = null;
  let costHasMore = true;

  while (costHasMore) {
    const costParams = new URLSearchParams();
    costParams.append('starting_at', startingAt);
    costParams.append('ending_at', endingAt);
    costParams.append('bucket_width', '1d');
    costParams.append('group_by[]', 'workspace_id');
    costParams.append('group_by[]', 'description');
    if (costNextCursor) {
      costParams.append('page', costNextCursor);
    }

    const costUrl = `https://api.anthropic.com/v1/organizations/cost_report?${costParams.toString()}`;

    const costData = await executeWithRetry(async () => {
      const res = await fetch(costUrl, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        }
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const err = new Error(errorData.error?.message || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return await res.json();
    });

    console.log('=== [RAW ANTHROPIC COSTS RESPONSE] ===');
    console.log(JSON.stringify(costData, null, 2));
    console.log('=====================================');

    // Documented schema: amount is reported in cents (lowest currency units) as a decimal string
    for (const entry of (costData.data || [])) {
      const dateBucket = (entry.starting_at || startingAt).split('T')[0];
      const costItems = Array.isArray(entry.results) ? entry.results : [entry];

      for (const item of costItems) {
        const workspaceId = item.workspace_id || '';
        const amountCents = Number(item.amount || 0);
        const amountUsd = isNaN(amountCents) ? 0 : amountCents / 100;

        const key = `${workspaceId}:${dateBucket}`;
        costMap[key] = (costMap[key] || 0) + amountUsd;
      }
    }

    costHasMore = costData.has_more || false;
    costNextCursor = costData.next_page || null;
  }

  // Helper to compute total input tokens accurately across flat and granular schemas
  function calculateInputTokens(item) {
    if (item.input_tokens !== undefined && item.input_tokens !== null) {
      return BigInt(item.input_tokens);
    }
    const uncached = BigInt(item.uncached_input_tokens || 0);
    const cacheRead = BigInt(item.cache_read_input_tokens || 0);
    const cacheCreate = BigInt(
      typeof item.cache_creation === 'object' && item.cache_creation !== null
        ? (item.cache_creation.ephemeral_5m_input_tokens || 0) + (item.cache_creation.ephemeral_1h_input_tokens || 0)
        : (item.cache_creation_input_tokens || 0)
    );
    return uncached + cacheRead + cacheCreate;
  }

  // 3. Match and proportionally distribute costs across completions usage rows
  const usageGroupTotals = {};
  for (const item of usageRecords) {
    const inputTokens = calculateInputTokens(item);
    const outputTokens = BigInt(item.output_tokens || 0);
    const totalTokens = inputTokens + outputTokens;

    const workspaceId = item.workspace_id || '';
    const groupKey = `${workspaceId}:${item.date_bucket}`;
    usageGroupTotals[groupKey] = (usageGroupTotals[groupKey] || 0n) + totalTokens;
  }

  const finalRows = usageRecords.map((item) => {
    const inputTokens = calculateInputTokens(item);
    const outputTokens = BigInt(item.output_tokens || 0);
    const totalTokens = inputTokens + outputTokens;

    const workspaceId = item.workspace_id || '';
    const groupKey = `${workspaceId}:${item.date_bucket}`;

    const workspaceDayTotalTokens = usageGroupTotals[groupKey] || 0n;
    const workspaceDayTotalCost = costMap[groupKey] || 0;

    let distributedCost = 0;
    if (workspaceDayTotalTokens > 0n) {
      const rowTokens = Number(totalTokens);
      const totalTokensNum = Number(workspaceDayTotalTokens);
      distributedCost = (rowTokens / totalTokensNum) * workspaceDayTotalCost;
    }

    const raw_response_json = {
      usage_payload: item,
      total_workspace_day_cost: workspaceDayTotalCost,
      total_workspace_day_tokens: workspaceDayTotalTokens.toString()
    };

    return {
      org_id: orgId,
      integration_id: integrationId,
      provider: 'anthropic',
      provider_workspace_id: workspaceId,
      provider_key_id: item.api_key_id || '',
      model: item.model || 'unknown',
      date_bucket: item.date_bucket,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cost_usd: Number(distributedCost.toFixed(6)),
      raw_response_json
    };
  });

  return finalRows;
}
