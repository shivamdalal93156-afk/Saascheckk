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

    console.log('=== [RAW OPENAI USAGE PAGE RESPONSE] ===');
    console.log(JSON.stringify(usageData, null, 2));
    console.log('========================================');

    // Documented schema: { object: "page", data: [ { object: "bucket", start_time, end_time, results: [...] } ] }
    for (const bucket of (usageData.data || [])) {
      const dateBucket = new Date(bucket.start_time * 1000).toISOString().split('T')[0];
      for (const result of (bucket.results || [])) {
        usageRecords.push({
          date_bucket: dateBucket,
          project_id: result.project_id || '',
          api_key_id: result.api_key_id || '',
          model: result.model || 'unknown',
          input_tokens: result.input_tokens || 0,
          output_tokens: result.output_tokens || 0,
          raw_usage: result
        });
      }
    }

    hasMore = usageData.has_more || false;
    nextCursor = usageData.next_page || null;
  }

  console.log(`[OpenAI Poller] Fetched total of ${usageRecords.length} completions records.`);

  // 2. Fetch project costs (paginated)
  const costMap = {};
  let costNextCursor = null;
  let costHasMore = true;

  while (costHasMore) {
    const costParams = new URLSearchParams();
    costParams.append('start_time', start.toString());
    costParams.append('end_time', end.toString());
    costParams.append('bucket_width', '1d');
    costParams.append('group_by', 'project_id');
    if (costNextCursor) {
      costParams.append('after', costNextCursor);
    }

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

    console.log('=== [RAW OPENAI COSTS RESPONSE] ===');
    console.log(JSON.stringify(costData, null, 2));
    console.log('===================================');

    // Documented schema: { object: "page", data: [ { object: "bucket", start_time, end_time, results: [ { amount: { value, currency }, project_id } ] } ] }
    for (const bucket of (costData.data || [])) {
      const dateBucket = new Date(bucket.start_time * 1000).toISOString().split('T')[0];
      for (const result of (bucket.results || [])) {
        const projectId = result.project_id || '';
        const amountValue = result.amount && typeof result.amount === 'object' && 'value' in result.amount
          ? Number(result.amount.value)
          : Number(result.amount || 0);
        const key = `${projectId}:${dateBucket}`;
        costMap[key] = (costMap[key] || 0) + (isNaN(amountValue) ? 0 : amountValue);
      }
    }

    costHasMore = costData.has_more || false;
    costNextCursor = costData.next_page || null;
  }

  // 3. Match and proportionally distribute costs across usage
  const usageGroupTotals = {};
  for (const item of usageRecords) {
    const inputTokens = BigInt(item.input_tokens);
    const outputTokens = BigInt(item.output_tokens);
    const totalTokens = inputTokens + outputTokens;
    const groupKey = `${item.project_id}:${item.date_bucket}`;

    usageGroupTotals[groupKey] = (usageGroupTotals[groupKey] || 0n) + totalTokens;
  }

  const finalRows = usageRecords.map((item) => {
    const inputTokens = BigInt(item.input_tokens);
    const outputTokens = BigInt(item.output_tokens);
    const totalTokens = inputTokens + outputTokens;
    const groupKey = `${item.project_id}:${item.date_bucket}`;

    const projectDayTotalTokens = usageGroupTotals[groupKey] || 0n;
    const projectDayTotalCost = costMap[groupKey] || 0;

    let distributedCost = 0;
    if (projectDayTotalTokens > 0n) {
      const rowTokens = Number(totalTokens);
      const totalTokensNum = Number(projectDayTotalTokens);
      distributedCost = (rowTokens / totalTokensNum) * projectDayTotalCost;
    }

    const raw_response_json = {
      usage_payload: item.raw_usage,
      total_project_day_cost: projectDayTotalCost,
      total_project_day_tokens: projectDayTotalTokens.toString()
    };

    return {
      org_id: orgId,
      integration_id: integrationId,
      provider: 'openai',
      provider_workspace_id: item.project_id,
      provider_key_id: item.api_key_id,
      model: item.model,
      date_bucket: item.date_bucket,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cost_usd: Number(distributedCost.toFixed(6)),
      raw_response_json
    };
  });

  return finalRows;
}
