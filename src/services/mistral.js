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
    token = apiKey;
  }

  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Mistral API key is required.' };
  }

  return {
    valid: false,
    error: 'Mistral does not publish a public programmatic usage or billing API for standard API keys. Automated sync is currently blocked pending Enterprise documentation.'
  };
}

/**
 * Polls Mistral usage.
 * Explicitly throws an error stating that programmatic usage API is not publicly available.
 * Zero silent empty arrays, zero synthetic calculations.
 */
export async function pollMistralUsage(token, orgId, integrationId, startDate, endDate) {
  console.log('[Mistral Poller] Programmatic usage API is not publicly available for standard API keys.');
  const err = new Error(
    'Mistral programmatic usage and billing API is not publicly documented or available for standard API keys. Automated ingestion is blocked pending official Enterprise API documentation.'
  );
  err.code = 'MISTRAL_API_UNAVAILABLE';
  throw err;
}
