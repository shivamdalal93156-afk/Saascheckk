import assert from 'assert';
import { getModelRates, loadModelPricing } from '../src/services/modelPricingService.js';
import { getProviderForModel } from '../src/services/modelRoutingService.js';

async function runRegressionSuite() {
  console.log('================================================================');
  console.log('STANDING REGRESSION TEST SUITE: MODEL MATCHING & PROVIDER ISOLATION');
  console.log('================================================================\n');

  // Ensure DB cache is loaded if DB is reachable
  try {
    await loadModelPricing();
    console.log('Loaded active model pricing from DB cache.\n');
  } catch (err) {
    console.warn('DB load skipped, running against in-memory FALLBACK_PRICING.\n');
  }

  let passedCount = 0;
  let totalCount = 0;

  function testCase(description, testFn) {
    totalCount++;
    try {
      testFn();
      console.log(`[PASS] ${description}`);
      passedCount++;
    } catch (err) {
      console.error(`[FAIL] ${description}`);
      console.error(`       Error: ${err.message}`);
    }
  }

  // -------------------------------------------------------------
  // Test 1: Nova Pro Rate & Provider Scoping
  // -------------------------------------------------------------
  testCase('us.amazon.nova-pro-v1:0 resolves to Amazon Nova Pro ($0.80 / $3.20) and NOT Gemini Pro', () => {
    const rates = getModelRates('us.amazon.nova-pro-v1:0');
    assert.strictEqual(rates.inputRate, 0.80 / 1000000, `Input rate was ${rates.inputRate * 1000000}, expected 0.80`);
    assert.strictEqual(rates.outputRate, 3.20 / 1000000, `Output rate was ${rates.outputRate * 1000000}, expected 3.20`);
    assert.strictEqual(rates.cacheReadRate, 0.20 / 1000000, `Cache read was ${rates.cacheReadRate * 1000000}, expected 0.20`);
    assert.strictEqual(rates.isFallbackRate, false, 'Should be a confirmed rate, not fallback');
  });

  testCase('Short alias nova-pro resolves to Amazon Nova Pro ($0.80 / $3.20)', () => {
    const rates = getModelRates('nova-pro');
    assert.strictEqual(rates.inputRate, 0.80 / 1000000);
    assert.strictEqual(rates.outputRate, 3.20 / 1000000);
    assert.strictEqual(rates.isFallbackRate, false);
  });

  testCase('getProviderForModel identifies Amazon Nova models as "amazon"', () => {
    assert.strictEqual(getProviderForModel('us.amazon.nova-pro-v1:0'), 'amazon');
    assert.strictEqual(getProviderForModel('amazon.nova-lite-v1:0'), 'amazon');
    assert.strictEqual(getProviderForModel('nova-micro'), 'amazon');
  });

  // -------------------------------------------------------------
  // Test 2: Unpriced Amazon Models Do NOT Cross-Match to Google/OpenAI
  // -------------------------------------------------------------
  testCase('us.amazon.nova-lite-v1:0 falls back safely without matching any "lite" or Google/OpenAI entry', () => {
    const rates = getModelRates('us.amazon.nova-lite-v1:0');
    assert.strictEqual(rates.isFallbackRate, true, 'Unpriced nova-lite must return isFallbackRate: true');
    // Ensure it did NOT match gemini (1.25/5.00) or gpt-4o-mini (0.15/0.60)
    assert.strictEqual(rates.inputRate, 2.50 / 1000000, 'Must use standard unpriced fallback input rate');
    assert.strictEqual(rates.outputRate, 10.00 / 1000000, 'Must use standard unpriced fallback output rate');
  });

  testCase('us.amazon.nova-micro-v1:0 falls back safely without matching any "micro" entry', () => {
    const rates = getModelRates('us.amazon.nova-micro-v1:0');
    assert.strictEqual(rates.isFallbackRate, true);
    assert.strictEqual(rates.inputRate, 2.50 / 1000000);
  });

  testCase('us.amazon.nova-premier-v1:0 falls back safely without cross-matching', () => {
    const rates = getModelRates('us.amazon.nova-premier-v1:0');
    assert.strictEqual(rates.isFallbackRate, true);
    assert.strictEqual(rates.inputRate, 2.50 / 1000000);
  });

  // -------------------------------------------------------------
  // Test 3: Provider Identification for Other Bedrock / Non-OpenAI models
  // -------------------------------------------------------------
  testCase('getProviderForModel identifies Meta, Mistral, Anthropic Bedrock namespaces', () => {
    assert.strictEqual(getProviderForModel('meta.llama3-70b-instruct-v1:0'), 'meta');
    assert.strictEqual(getProviderForModel('mistral.mixtral-8x7b-instruct-v0:1'), 'mistral');
    assert.strictEqual(getProviderForModel('us.anthropic.claude-3-5-sonnet-20241022-v2:0'), 'anthropic');
  });

  testCase('meta.llama3-70b-instruct-v1:0 falls back safely to defensive unpriced rate', () => {
    const rates = getModelRates('meta.llama3-70b-instruct-v1:0');
    assert.strictEqual(rates.isFallbackRate, true);
    assert.strictEqual(rates.inputRate, 2.50 / 1000000);
  });

  testCase('mistral.mixtral-8x7b-instruct-v0:1 falls back safely to defensive unpriced rate', () => {
    const rates = getModelRates('mistral.mixtral-8x7b-instruct-v0:1');
    assert.strictEqual(rates.isFallbackRate, true);
    assert.strictEqual(rates.inputRate, 2.50 / 1000000);
  });

  // -------------------------------------------------------------
  // Test 4: Danger Substring Immunity (Solar, Pro, Mini, Flash, etc.)
  // -------------------------------------------------------------
  testCase('Arbitrary models containing "pro" (e.g. custom-pro-v1) do NOT match gemini-2.5-pro', () => {
    const rates = getModelRates('custom-pro-v1');
    assert.strictEqual(rates.isFallbackRate, true, 'Arbitrary pro model must not match gemini-2.5-pro');
    assert.notStrictEqual(rates.inputRate, 1.25 / 1000000, 'Must NOT match Gemini Pro input rate ($1.25)');
  });

  testCase('Upstage Solar models containing "sol" do NOT match gpt-5.6-sol', () => {
    const rates = getModelRates('upstage/solar-10.7b-instruct');
    assert.strictEqual(rates.isFallbackRate, true);
    assert.notStrictEqual(rates.inputRate, 3.00 / 1000000, 'Must NOT match gpt-5.6-sol rate ($3.00)');
  });

  testCase('Arbitrary models containing "flash" (e.g. lightning-flash-model) do NOT match gemini-2.5-flash', () => {
    const rates = getModelRates('lightning-flash-model');
    assert.strictEqual(rates.isFallbackRate, true);
    assert.notStrictEqual(rates.inputRate, 0.30 / 1000000, 'Must NOT match Gemini Flash rate');
  });

  // -------------------------------------------------------------
  // Test 5: Confirmed Official Models Resolve Correctly
  // -------------------------------------------------------------
  testCase('gemini-2.5-pro resolves accurately to Google Gemini Pro ($1.25 / $5.00)', () => {
    const rates = getModelRates('gemini-2.5-pro');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 1.25 / 1000000);
    assert.strictEqual(rates.outputRate, 5.00 / 1000000);
  });

  testCase('gpt-6-astra resolves accurately to OpenAI Astra ($10.00 / $50.00)', () => {
    const rates = getModelRates('gpt-6-astra');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 10.00 / 1000000);
    assert.strictEqual(rates.outputRate, 50.00 / 1000000);
    assert.strictEqual(rates.cacheReadRate, 1.00 / 1000000);
    assert.strictEqual(rates.cacheCreateRate, 12.50 / 1000000);
  });

  testCase('claude-opus-5-5 resolves to Anthropic rates ($4.00 / $20.00 / $0.20 / $5.00)', () => {
    const rates = getModelRates('claude-opus-5-5');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 4.00 / 1000000);
    assert.strictEqual(rates.outputRate, 20.00 / 1000000);
    assert.strictEqual(rates.cacheReadRate, 0.20 / 1000000);
    assert.strictEqual(rates.cacheCreateRate, 5.00 / 1000000);
  });

  testCase('claude-opus-5 resolves to Anthropic rates ($5.00 / $25.00 / $0.50 / $6.25) and NOT opus-5-5', () => {
    const rates = getModelRates('claude-opus-5');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 5.00 / 1000000);
    assert.strictEqual(rates.outputRate, 25.00 / 1000000);
    assert.strictEqual(rates.cacheReadRate, 0.50 / 1000000);
    assert.strictEqual(rates.cacheCreateRate, 6.25 / 1000000);
  });

  testCase('Unpriced claude-opus-5-6 falls back safely and does NOT match opus-5 or opus-5-5', () => {
    const rates = getModelRates('claude-opus-5-6');
    assert.strictEqual(rates.isFallbackRate, true, 'Unknown opus version must fall back to unpriced default');
    assert.strictEqual(rates.inputRate, 2.50 / 1000000);
    assert.strictEqual(rates.outputRate, 10.00 / 1000000);
  });

  testCase('claude-3-5-sonnet resolves accurately to Anthropic rates ($3.00 / $15.00)', () => {
    const rates = getModelRates('claude-3-5-sonnet');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 3.00 / 1000000);
    assert.strictEqual(rates.outputRate, 15.00 / 1000000);
  });

  testCase('us.anthropic.claude-3-5-sonnet-20241022-v2:0 resolves accurately to Anthropic Sonnet 3.5', () => {
    const rates = getModelRates('us.anthropic.claude-3-5-sonnet-20241022-v2:0');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 3.00 / 1000000);
    assert.strictEqual(rates.outputRate, 15.00 / 1000000);
  });

  console.log('\n================================================================');
  console.log(`RESULTS: ${passedCount}/${totalCount} tests passed.`);
  console.log('================================================================');

  if (passedCount !== totalCount) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runRegressionSuite().catch(err => {
  console.error('Fatal regression suite failure:', err);
  process.exit(1);
});
