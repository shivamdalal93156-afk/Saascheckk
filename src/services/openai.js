import { executeWithRetry } from './scheduler.js';

/**
 * Validates the OpenAI API key live against the organization completions usage API.
 * This confirms the key is not only valid but has the required organizational admin permissions.
 * 
 * @param {string} apiKey - Decrypted API key to validate
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
export async function validateOpenAIKey(apiKey) {
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.startsWith('sk-admin-')) {
    return { valid: false, error: 'Invalid API key format. OpenAI Admin keys must start with "sk-admin-".' };
  }


  // Call the organization completions usage endpoint for a minimal 1-hour window
  const nowUnix = Math.floor(Date.now() / 1000);
  const startUnix = nowUnix - 3600; // 1 hour ago

  const params = new URLSearchParams();
  params.append('start_time', startUnix.toString());
  params.append('end_time', nowUnix.toString());
  params.append('bucket_width', '1d');

  const url = `https://api.openai.com/v1/organization/usage/completions?${params.toString()}`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`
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
 * Helper to get Unix timestamps for a given start and end YYYY-MM-DD date range (inclusive).
 */
function getUnixRange(startDateStr, endDateStr) {
  const [sYear, sMonth, sDay] = startDateStr.split('-').map(Number);
  const [eYear, eMonth, eDay] = endDateStr.split('-').map(Number);
  
  const start = Math.floor(Date.UTC(sYear, sMonth - 1, sDay) / 1000);
  const end = Math.floor(Date.UTC(eYear, eMonth - 1, eDay, 23, 59, 59) / 1000);
  
  return { start, end };
}

/**
 * Polls OpenAI completions usage and cost details, distributing costs proportionally by token share.
 * 
 * @param {string} apiKey - Decrypted organization API key
 * @param {string} orgId - SaaSCheck organization UUID
 * @param {string} integrationId - SaaSCheck integration UUID
 * @param {string} startDate - Start date string (YYYY-MM-DD)
 * @param {string} endDate - End date string (YYYY-MM-DD)
 * @returns {Promise<Array>} - Array of normalized rows to upsert
 */
export async function pollOpenAIUsage(apiKey, orgId, integrationId, startDate, endDate) {
  const { start, end } = getUnixRange(startDate, endDate);
  
  console.log(`[OpenAI Poller] Starting poll: ${startDate} to ${endDate} (Unix: ${start} - ${end})`);

  // 1. Fetch usage metrics (fully paginated)
  const usageRecords = [];
  let nextCursor = null;
  let hasMore = true;

  while (hasMore) {
    const usageParams = new URLSearchParams();
    usageParams.append('start_time', start.toString());
    usageParams.append('end_time', end.toString());
    usageParams.append('bucket_width', '1d');
    usageParams.append('group_by', 'project_id');
    usageParams.append('group_by', 'api_key_id');
    usageParams.append('group_by', 'model');
    if (nextCursor) {
      usageParams.append('after', nextCursor);
    }

    const usageUrl = `https://api.openai.com/v1/organization/usage/completions?${usageParams.toString()}`;

    const usageData = await executeWithRetry(async () => {
      const res = await fetch(usageUrl, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${apiKey}`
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

    // Logging the actual structure of the response (Research Step constraint)
    console.log('=== [RAW OPENAI USAGE PAGE RESPONSE] ===');
    console.log(JSON.stringify(usageData, null, 2));
    console.log('========================================');

    const pageRecords = usageData.data || [];
    usageRecords.push(...pageRecords);

    hasMore = usageData.has_more || false;
    nextCursor = usageData.next_page || null;
  }

  console.log(`[OpenAI Poller] Fetched total of ${usageRecords.length} completions records.`);

  // 2. Fetch project costs
  const costParams = new URLSearchParams();
  costParams.append('start_time', start.toString());
  costParams.append('end_time', end.toString());
  costParams.append('group_by', 'project_id');

  const costUrl = `https://api.openai.com/v1/organization/costs?${costParams.toString()}`;

  const costData = await executeWithRetry(async () => {
    const res = await fetch(costUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`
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

  // Logging the actual structure of the cost response (Research Step constraint)
  console.log('=== [RAW OPENAI COSTS RESPONSE] ===');
  console.log(JSON.stringify(costData, null, 2));
  console.log('===================================');

  const rawCosts = costData.data || [];

  // Group costs by project_id and date_bucket (format: YYYY-MM-DD from timestamp)
  // OpenAI returns cost items. Let's map date to YYYY-MM-DD.
  const costMap = {};
  for (const item of rawCosts) {
    const projectId = item.project_id || '';
    // OpenAI timestamps are in seconds or milliseconds, let's handle standard seconds Unix TS.
    // If it's a date string, split. Let's check format. Assume Unix timestamp if numeric.
    const timeVal = item.time_bucket || item.start_time;
    const dateBucket = new Date(timeVal * 1000).toISOString().split('T')[0];
    const amount = Number(item.amount || item.cost || 0);

    const key = `${projectId}:${dateBucket}`;
    costMap[key] = (costMap[key] || 0) + amount;
  }

  // 3. Match and proportionally distribute costs across usage
  // First, group completions usage by project_id and date_bucket to get total tokens per project/day
  const usageGroupTotals = {};
  const processedUsage = [];

  for (const item of usageRecords) {
    // For OpenAI, date is returned as string or unix timestamp in starting_at/time_bucket/date_bucket.
    // Let's assume standard starts_at/date string. Format: "starting_at" or "date" (typically starting_at timestamp in OpenAI completions usage API).
    // Let's extract date from starting_at (Unix timestamp in completions usage)
    const timeVal = item.aggregation_bucket || item.starting_at || item.time_bucket;
    const dateBucket = new Date(timeVal * 1000).toISOString().split('T')[0];
    const projectId = item.project_id || '';
    
    const inputTokens = BigInt(item.input_tokens || 0);
    const outputTokens = BigInt(item.output_tokens || 0);
    const totalTokens = inputTokens + outputTokens;

    const groupKey = `${projectId}:${dateBucket}`;
    if (!usageGroupTotals[groupKey]) {
      usageGroupTotals[groupKey] = 0n;
    }
    usageGroupTotals[groupKey] += totalTokens;

    processedUsage.push({
      org_id: orgId,
      integration_id: integrationId,
      provider: 'openai',
      provider_workspace_id: projectId,
      provider_key_id: item.api_key_id || '',
      model: item.model || 'unknown',
      date_bucket: dateBucket,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: totalTokens,
      group_key: groupKey,
      raw_usage: item
    });
  }

  // Distribute costs
  const finalRows = processedUsage.map((row) => {
    const projectDayTotalTokens = usageGroupTotals[row.group_key] || 0n;
    const projectDayTotalCost = costMap[row.group_key] || 0;

    let distributedCost = 0;
    if (projectDayTotalTokens > 0n) {
      // Calculate proportional share as decimal number
      const rowTokens = Number(row.total_tokens);
      const totalTokensNum = Number(projectDayTotalTokens);
      distributedCost = (rowTokens / totalTokensNum) * projectDayTotalCost;
    }

    // Prepare raw audit JSON
    const raw_response_json = {
      usage_payload: row.raw_usage,
      total_project_day_cost: projectDayTotalCost,
      total_project_day_tokens: projectDayTotalTokens.toString()
    };

    return {
      org_id: row.org_id,
      integration_id: row.integration_id,
      provider: row.provider,
      provider_workspace_id: row.provider_workspace_id,
      provider_key_id: row.provider_key_id,
      model: row.model,
      date_bucket: row.date_bucket,
      input_tokens: row.input_tokens,
      output_tokens: row.output_tokens,
      cost_usd: Number(distributedCost.toFixed(6)),
      raw_response_json
    };
  });

  return finalRows;
}
