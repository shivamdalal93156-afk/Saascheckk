/**
 * TEST FIXTURES & MOCK INJECTOR
 * 
 * This file is for TEST PURPOSES ONLY.
 * It is located under src/services/fixtures/ and must NEVER be imported by production
 * route handlers or production services.
 */

export const MOCK_VERCEL_FOCUS_FIXTURE = `
{"BillingAccountId":"team_saascheck","BillingCurrency":"USD","BilledCost":15.500000,"ChargeCategory":"Usage","ChargeDescription":"Vercel Serverless Functions Execution","ChargeDate":"2026-07-01","SkuName":"Serverless Functions CPU","PricingQuantity":62.0,"UsageUnit":"GB-Hours"}
{"BillingAccountId":"team_saascheck","BillingCurrency":"USD","BilledCost":4.200000,"ChargeCategory":"Usage","ChargeDescription":"Edge Middleware Invocations","ChargeDate":"2026-07-01","SkuName":"Edge Middleware Requests","PricingQuantity":2100000,"UsageUnit":"requests"}
{"BillingAccountId":"team_saascheck","BillingCurrency":"USD","BilledCost":12.000000,"ChargeCategory":"Usage","ChargeDescription":"Fast Data Cache Ingress","ChargeDate":"2026-07-01","SkuName":"Data Cache Ingress","PricingQuantity":8.0,"UsageUnit":"GB"}
{"BillingAccountId":"team_saascheck","BillingCurrency":"USD","BilledCost":0.000000,"ChargeCategory":"Usage","ChargeDescription":"Hobby Bandwidth","ChargeDate":"2026-07-01","SkuName":"Bandwidth","PricingQuantity":10.5,"UsageUnit":"GB"}
`.trim();

export const MOCK_TWILIO_USAGE_RECORDS = [
  {
    category: 'calls-inbound',
    description: 'Inbound Calls',
    usage: '150',
    usage_unit: 'minutes',
    cost: '1.50000',
    price: '1.50000',
    price_unit: 'usd'
  },
  {
    category: 'sms-outbound',
    description: 'Outbound SMS',
    usage: '500',
    usage_unit: 'messages',
    cost: '3.75000',
    price: '3.75000',
    price_unit: 'usd'
  }
];

export const MOCK_DATADOG_USAGE_SUMMARY = [
  {
    date: '2026-07-01T00:00:00+00:00',
    org_name: 'E2E Test Org',
    public_id: 'ab12cd34',
    infra_host_top99p: 12,
    apm_host_top99p: 8,
    indexed_events_count: 500000,
    zero_metric: 0
  }
];

/**
 * Checks whether a token or credential matches the mock credential pattern.
 * Test-only utility.
 */
export function isMockCredential(token) {
  return typeof token === 'string' && (token.startsWith('mock-') || token === 'mock');
}

/**
 * Test helper to intercept global fetch for mock credentials across all connectors.
 * Returns a teardown function that restores the original fetch.
 */
export function installConnectorMockFetch() {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options = {}) => {
    const urlStr = url.toString();
    const headers = options.headers || {};
    const authHeader = headers['Authorization'] || headers['authorization'] || '';
    const ddApiKey = headers['DD-API-KEY'] || headers['dd-api-key'] || '';

    // GitHub Mock Responses
    if (urlStr.includes('api.github.com')) {
      if (authHeader.includes('mock-') || authHeader === 'Bearer mock') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ login: 'mock-org' }),
          text: async () => JSON.stringify({ usageItems: [] })
        };
      }
    }

    // Twilio Mock Responses
    if (urlStr.includes('api.twilio.com')) {
      if (authHeader.includes('Basic ') && Buffer.from(authHeader.replace('Basic ', ''), 'base64').toString().includes('mock')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ usage_records: MOCK_TWILIO_USAGE_RECORDS }),
          text: async () => JSON.stringify({ usage_records: MOCK_TWILIO_USAGE_RECORDS })
        };
      }
    }

    // Datadog Mock Responses
    if (urlStr.includes('datadoghq')) {
      if (ddApiKey.startsWith('mock-') || ddApiKey === 'mock') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              type: 'usage_summary',
              attributes: { usage: MOCK_DATADOG_USAGE_SUMMARY }
            }
          }),
          text: async () => JSON.stringify({
            data: {
              type: 'usage_summary',
              attributes: { usage: MOCK_DATADOG_USAGE_SUMMARY }
            }
          })
        };
      }
    }

    // Vercel Mock Responses
    if (urlStr.includes('api.vercel.com')) {
      if (authHeader.includes('mock-') || authHeader === 'Bearer mock') {
        if (urlStr.includes('/v1/projects')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ projects: [] }),
            text: async () => JSON.stringify({ projects: [] })
          };
        }
        if (urlStr.includes('/v1/billing/charges')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({}),
            text: async () => MOCK_VERCEL_FOCUS_FIXTURE
          };
        }
      }
    }

    if (originalFetch) {
      return originalFetch(url, options);
    }
    throw new Error(`Unmocked fetch in test: ${urlStr}`);
  };

  return () => {
    globalThis.fetch = originalFetch;
  };
}
