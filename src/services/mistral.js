/**
 * STATUS: MOCK
 * LIVE_VERIFIED: false
 * BLOCKED: Team/Enterprise plan
 * 
 * Mistral Integration Service (Stub)
 * The Admin API is plan-gated and requires a Backoffice-provisioned Admin key.
 */

/**
 * Validates Mistral credentials (compound JSON containing token).
 * Always returns invalid/blocked error for non-mock keys due to plan gating.
 * 
 * @param {string} apiKey - JSON string containing token
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
export async function validateMistralKey(apiKey) {
  let token = '';

  try {
    const config = JSON.parse(apiKey);
    token = config.token;
  } catch (e) {
    // If it's a raw string, treat as token directly
    token = apiKey;
  }

  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Mistral API key is required.' };
  }


  return {
    valid: false,
    error: 'Mistral Admin API access is BLOCKED. Requires a Team or Enterprise plan and an Admin API key issued via the Backoffice panel.'
  };
}

/**
 * Polls Mistral usage.
 * MOCK: Returns empty usage array since endpoint is blocked.
 * 
 * @returns {Promise<Array>} - Empty list
 */
export async function pollMistralUsage(token, orgId, integrationId, startDate, endDate) {
  console.log('[Mistral Poller] MOCK: Skipping polling (Admin API is plan-blocked).');
  return [];
}
