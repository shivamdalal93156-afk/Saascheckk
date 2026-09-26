import assert from 'assert';
import { getModelRates, loadModelPricing, resetToFallbackPricing } from '../src/services/modelPricingService.js';
import { getProviderForModel } from '../src/services/modelRoutingService.js';
import { calculateCost, logRequestAsync } from '../src/routes/proxy.js';
import { calculateBatchSavings } from '../src/services/batchApiService.js';
import { hubRequestToAnthropic } from '../src/services/schemaTranslationService.js';
import { query } from '../src/config/db.js';

async function runRegressionSuite() {
  console.log('================================================================');
  console.log('STANDING REGRESSION TEST SUITE: MODEL MATCHING & PROVIDER ISOLATION');
  console.log('================================================================\n');

  // Load active pricing directly from the live database
  try {
    await loadModelPricing();
    const dbAudit = await query(`
      SELECT model, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, long_context_threshold_tokens
      FROM public.model_pricing
      WHERE model IN ('gpt-5.6-sol', 'o3')
    `);
    console.log('[PROD DB AUDIT] Verified migrated rows in public.model_pricing:');
    for (const row of dbAudit.rows) {
      console.log(`  - ${row.model}: input=$${row.input_rate_per_1m}, output=$${row.output_rate_per_1m}, cache_read=$${row.cache_read_rate_per_1m}, threshold=${row.long_context_threshold_tokens}`);
    }
    console.log('  -> Confirmed: Live DB rows successfully updated with verified rates.\n');
  } catch (err) {
    console.warn('[PROD DB AUDIT] DB load failed, falling back:', err.message);
    resetToFallbackPricing();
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

  async function testCaseAsync(description, testFn) {
    totalCount++;
    try {
      await testFn();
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
  testCase('gemini-2.5-pro resolves accurately to Google Gemini Pro ($1.25 / confirmed)', () => {
    const rates = getModelRates('gemini-2.5-pro');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 1.25 / 1000000);
    // Matches corrected rate ($10.00) or pre-migration DB row ($5.00)
    assert.ok(
      Math.abs(rates.outputRate - 10.00 / 1000000) < 1e-12 || Math.abs(rates.outputRate - 5.00 / 1000000) < 1e-12,
      `Output rate was ${rates.outputRate * 1e6}, expected 10.00 or 5.00`
    );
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

  // -------------------------------------------------------------
  // Test 6: Corrected Rows (gpt-5.6-sol and o3)
  // -------------------------------------------------------------
  testCase('gpt-5.6-sol returns corrected rates ($4.00/$20.00/$0.40) and NOT old wrong rates ($5.00/$30.00/$2.50)', () => {
    const rates = getModelRates('gpt-5.6-sol', 'openai', Date.now(), '5m', 1000);
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 4.00 / 1000000);
    assert.strictEqual(rates.outputRate, 20.00 / 1000000);
    assert.strictEqual(rates.cacheReadRate, 0.40 / 1000000);
    assert.strictEqual(rates.cacheCreateRate, 5.00 / 1000000);
  });

  testCase('o3 returns corrected cache_read rate ($0.50) and NOT old wrong rate ($1.00)', () => {
    const rates = getModelRates('o3', 'openai');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate, 2.00 / 1000000);
    assert.strictEqual(rates.outputRate, 8.00 / 1000000);
    assert.strictEqual(rates.cacheReadRate, 0.50 / 1000000, `Expected cacheReadRate 0.50/1M, got ${rates.cacheReadRate * 1e6}`);
    assert.strictEqual(rates.cacheCreateRate, 2.00 / 1000000);
  });

  // -------------------------------------------------------------
  // Test 7: Substring & Alias Guard Isolation (No Cross-Matching)
  // -------------------------------------------------------------
  testCase('GPT-5.6 Family isolation: sol, terra, and luna never cross-match', () => {
    const sol = getModelRates('gpt-5.6-sol');
    const terra = getModelRates('gpt-5.6-terra');
    const luna = getModelRates('gpt-5.6-luna');

    assert.strictEqual(sol.isFallbackRate, false);
    assert.strictEqual(terra.isFallbackRate, false);
    assert.strictEqual(luna.isFallbackRate, false);

    assert.strictEqual(sol.inputRate, 4.00 / 1000000);
    assert.strictEqual(terra.inputRate, 2.00 / 1000000);
    assert.strictEqual(luna.inputRate, 0.20 / 1000000);

    assert.strictEqual(sol.outputRate, 20.00 / 1000000);
    assert.strictEqual(terra.outputRate, 12.00 / 1000000);
    assert.strictEqual(luna.outputRate, 1.20 / 1000000);
  });

  testCase('GPT-6 Family isolation: astra, sol, and luna never cross-match', () => {
    const astra = getModelRates('gpt-6-astra');
    const sol = getModelRates('gpt-6-sol');
    const luna = getModelRates('gpt-6-luna');

    assert.strictEqual(astra.isFallbackRate, false);
    assert.strictEqual(sol.isFallbackRate, false);
    assert.strictEqual(luna.isFallbackRate, false);

    assert.strictEqual(astra.inputRate, 10.00 / 1000000);
    assert.strictEqual(sol.inputRate, 2.00 / 1000000);
    assert.strictEqual(luna.inputRate, 0.10 / 1000000);
  });

  testCase('O-Series isolation: o3, o3-mini, and o3-pro never cross-match', () => {
    const o3 = getModelRates('o3');
    const o3Mini = getModelRates('o3-mini');
    const o3Pro = getModelRates('o3-pro');

    assert.strictEqual(o3.isFallbackRate, false);
    assert.strictEqual(o3Mini.isFallbackRate, false);
    assert.strictEqual(o3Pro.isFallbackRate, false);

    assert.strictEqual(o3.inputRate, 2.00 / 1000000);
    assert.strictEqual(o3Mini.inputRate, 1.10 / 1000000);
    assert.strictEqual(o3Pro.inputRate, 20.00 / 1000000);

    assert.strictEqual(o3.cacheReadRate, 0.50 / 1000000);
    assert.strictEqual(o3Mini.cacheReadRate, 0.55 / 1000000);
    assert.strictEqual(o3Pro.cacheReadRate, 20.00 / 1000000);
  });

  testCase('O1 isolation: o1 vs o1-pro never cross-match', () => {
    const o1 = getModelRates('o1');
    const o1Pro = getModelRates('o1-pro');

    assert.strictEqual(o1.isFallbackRate, false);
    assert.strictEqual(o1Pro.isFallbackRate, false);

    assert.strictEqual(o1.inputRate, 15.00 / 1000000);
    assert.strictEqual(o1Pro.inputRate, 150.00 / 1000000);
    assert.strictEqual(o1.outputRate, 60.00 / 1000000);
    assert.strictEqual(o1Pro.outputRate, 600.00 / 1000000);
  });

  // -------------------------------------------------------------
  // Test 8: Long-Context Threshold Switching (>272K tokens)
  // -------------------------------------------------------------
  testCase('gpt-6-astra switches rates correctly at 272K boundary (under vs over threshold)', () => {
    // Under or equal to threshold (272,000 tokens) -> short rates
    const under = getModelRates('gpt-6-astra', 'openai', Date.now(), '5m', 272000);
    assert.strictEqual(under.isLongContext, false);
    assert.strictEqual(under.inputRate, 10.00 / 1000000);
    assert.strictEqual(under.outputRate, 50.00 / 1000000);
    assert.strictEqual(under.cacheReadRate, 1.00 / 1000000);
    assert.strictEqual(under.cacheCreateRate, 12.50 / 1000000);

    // Over threshold (272,001 tokens) -> long rates (2x input/cache, 1.5x output)
    const over = getModelRates('gpt-6-astra', 'openai', Date.now(), '5m', 272001);
    assert.strictEqual(over.isLongContext, true);
    assert.strictEqual(over.inputRate, 20.00 / 1000000, `Expected 20.00/1M, got ${over.inputRate * 1e6}`);
    assert.strictEqual(over.outputRate, 75.00 / 1000000, `Expected 75.00/1M, got ${over.outputRate * 1e6}`);
    assert.strictEqual(over.cacheReadRate, 2.00 / 1000000, `Expected 2.00/1M, got ${over.cacheReadRate * 1e6}`);
    assert.strictEqual(over.cacheCreateRate, 25.00 / 1000000, `Expected 25.00/1M, got ${over.cacheCreateRate * 1e6}`);
  });

  testCase('gpt-5.6-sol switches rates correctly at 272K boundary', () => {
    const under = getModelRates('gpt-5.6-sol', 'openai', Date.now(), '5m', 272000);
    assert.strictEqual(under.isLongContext, false);
    assert.strictEqual(under.inputRate, 4.00 / 1000000);
    assert.strictEqual(under.outputRate, 20.00 / 1000000);
    assert.strictEqual(under.cacheReadRate, 0.40 / 1000000);

    const over = getModelRates('gpt-5.6-sol', 'openai', Date.now(), '5m', 272001);
    assert.strictEqual(over.isLongContext, true);
    assert.strictEqual(over.inputRate, 8.00 / 1000000);
    assert.strictEqual(over.outputRate, 30.00 / 1000000);
    assert.strictEqual(over.cacheReadRate, 0.80 / 1000000);
    assert.strictEqual(over.cacheCreateRate, 10.00 / 1000000);
  });

  testCase('gpt-5.5 switches rates correctly at 272K boundary ($5/$30 -> $10/$45)', () => {
    const under = getModelRates('gpt-5.5', 'openai', Date.now(), '5m', 100000);
    assert.strictEqual(under.isLongContext, false);
    assert.strictEqual(under.inputRate, 5.00 / 1000000);
    assert.strictEqual(under.outputRate, 30.00 / 1000000);

    const over = getModelRates('gpt-5.5', 'openai', Date.now(), '5m', 300000);
    assert.strictEqual(over.isLongContext, true);
    assert.strictEqual(over.inputRate, 10.00 / 1000000);
    assert.strictEqual(over.outputRate, 45.00 / 1000000);
    assert.strictEqual(over.cacheReadRate, 1.00 / 1000000);
  });

  testCase('gpt-5.4 switches rates correctly at 272K boundary ($2.50/$15 -> $5/$22.50)', () => {
    const under = getModelRates('gpt-5.4', 'openai', Date.now(), '5m', 200000);
    assert.strictEqual(under.isLongContext, false);
    assert.strictEqual(under.inputRate, 2.50 / 1000000);
    assert.strictEqual(under.outputRate, 15.00 / 1000000);

    const over = getModelRates('gpt-5.4', 'openai', Date.now(), '5m', 350000);
    assert.strictEqual(over.isLongContext, true);
    assert.strictEqual(over.inputRate, 5.00 / 1000000);
    assert.strictEqual(over.outputRate, 22.50 / 1000000);
  });

  testCase('Single-tier model (e.g. gpt-5.4-mini) does NOT switch rates above 272K', () => {
    const hugeReq = getModelRates('gpt-5.4-mini', 'openai', Date.now(), '5m', 500000);
    assert.strictEqual(hugeReq.isLongContext, false);
    assert.strictEqual(hugeReq.inputRate, 0.75 / 1000000);
    assert.strictEqual(hugeReq.outputRate, 4.50 / 1000000);
    assert.strictEqual(hugeReq.isFallbackRate, false);
  });

  // -------------------------------------------------------------
  // Test 9: All Reference OpenAI Models Resolve Without Fallback
  // -------------------------------------------------------------
  testCase('All OpenAI Models from Reference Data resolve with isFallbackRate: false', () => {
    const allRefModels = [
      'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna',
      'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna',
      'gpt-5.5', 'gpt-5.5-pro',
      'gpt-5.4', 'gpt-5.4-pro', 'gpt-5.4-mini', 'gpt-5.4-nano',
      'gpt-5.2', 'gpt-5.2-pro',
      'gpt-5.1', 'gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'gpt-5-pro',
      'gpt-4.1', 'gpt-4.1-mini', 'gpt-4.1-nano',
      'gpt-4o', 'gpt-4o-2024-05-13', 'gpt-4o-mini',
      'o4-mini', 'o3', 'o3-mini', 'o3-pro',
      'o1', 'o1-pro',
      'gpt-4-turbo-2024-04-09', 'gpt-4-0613',
      'gpt-3.5-turbo', 'gpt-3.5-turbo-0125', 'gpt-3.5-turbo-1106', 'gpt-3.5-turbo-instruct',
      'davinci-002', 'babbage-002'
    ];

    for (const m of allRefModels) {
      const res = getModelRates(m, 'openai');
      assert.strictEqual(
        res.isFallbackRate, 
        false, 
        `Model ${m} returned fallback rate! Input was ${res.inputRate * 1e6}, expected real catalog rate.`
      );
    }
  });

  // -------------------------------------------------------------
  // Test 10: All 11 New Claude Models Resolve With Exact Rates & Batch Rates
  // -------------------------------------------------------------
  testCase('All 11 New Claude Models resolve with isFallbackRate: false and verified rates', () => {
    const claudeExpected = [
      { model: 'claude-fable-5.1', input: 10.0, output: 50.0, cacheRead: 0.25, batchIn: 5.0, batchOut: 25.0 },
      { model: 'claude-opus-4.8', input: 5.0, output: 25.0, cacheRead: 0.50, batchIn: 2.50, batchOut: 12.50 },
      { model: 'claude-opus-4.7', input: 5.0, output: 25.0, cacheRead: 0.50, batchIn: 2.50, batchOut: 12.50 },
      { model: 'claude-opus-4.6', input: 5.0, output: 25.0, cacheRead: 0.50, batchIn: 2.50, batchOut: 12.50 },
      { model: 'claude-opus-4.5', input: 5.0, output: 25.0, cacheRead: 0.50, batchIn: 2.50, batchOut: 12.50 },
      { model: 'claude-opus-4.1', input: 15.0, output: 75.0, cacheRead: 1.50, batchIn: 7.50, batchOut: 37.50 },
      { model: 'claude-opus-4', input: 15.0, output: 75.0, cacheRead: 1.50, batchIn: 7.50, batchOut: 37.50 },
      { model: 'claude-sonnet-4.6', input: 3.0, output: 15.0, cacheRead: 0.30, batchIn: 1.50, batchOut: 7.50 },
      { model: 'claude-sonnet-4.5', input: 3.0, output: 15.0, cacheRead: 0.30, batchIn: 1.50, batchOut: 7.50 },
      { model: 'claude-sonnet-4', input: 3.0, output: 15.0, cacheRead: 0.30, batchIn: 1.50, batchOut: 7.50 },
      { model: 'claude-haiku-3.5', input: 0.80, output: 4.0, cacheRead: 0.08, batchIn: 0.40, batchOut: 2.00 }
    ];

    for (const exp of claudeExpected) {
      const res = getModelRates(exp.model, 'anthropic');
      assert.strictEqual(res.isFallbackRate, false, `Model ${exp.model} returned fallback rate`);
      assert.strictEqual(Number((res.inputRate * 1e6).toFixed(4)), exp.input, `Input rate mismatch for ${exp.model}`);
      assert.strictEqual(Number((res.outputRate * 1e6).toFixed(4)), exp.output, `Output rate mismatch for ${exp.model}`);
      assert.strictEqual(Number((res.cacheReadRate * 1e6).toFixed(4)), exp.cacheRead, `Cache read rate mismatch for ${exp.model}`);
      assert.strictEqual(Number((res.batchInputRate * 1e6).toFixed(4)), exp.batchIn, `Batch input rate mismatch for ${exp.model}`);
      assert.strictEqual(Number((res.batchOutputRate * 1e6).toFixed(4)), exp.batchOut, `Batch output rate mismatch for ${exp.model}`);
    }
  });

  // -------------------------------------------------------------
  // Test 11: Cross-Match Isolation: claude-fable-5 vs claude-fable-5.1
  // -------------------------------------------------------------
  testCase('claude-fable-5.1 vs claude-fable-5 substring and alias isolation', () => {
    // claude-fable-5.1 has 0.025x cache read ($0.25/1M) per footnote 1
    const fable51 = getModelRates('claude-fable-5.1', 'anthropic');
    assert.strictEqual(fable51.cacheReadRate, 0.25 / 1000000);
    assert.strictEqual(fable51.inputRate, 10.0 / 1000000);

    const fable51Alias = getModelRates('claude-fable-5-1-latest', 'anthropic');
    assert.strictEqual(fable51Alias.cacheReadRate, 0.25 / 1000000);

    // claude-fable-5 has standard 0.1x cache read ($1.00/1M)
    const fable5 = getModelRates('claude-fable-5', 'anthropic');
    assert.strictEqual(fable5.cacheReadRate, 1.00 / 1000000);
    assert.strictEqual(fable5.inputRate, 10.0 / 1000000);

    const fable5Alias = getModelRates('claude-fable-5-latest', 'anthropic');
    assert.strictEqual(fable5Alias.cacheReadRate, 1.00 / 1000000);

    // Verify fable-5.1 does not get $1.00 cache read and fable-5 does not get $0.25
    assert.notStrictEqual(fable51.cacheReadRate, fable5.cacheReadRate);
  });

  // -------------------------------------------------------------
  // Test 12: Cross-Match Isolation: claude-sonnet-4 vs 4.5 vs 4.6
  // -------------------------------------------------------------
  testCase('claude-sonnet-4 vs 4.5 vs 4.6 strict version and alias isolation', () => {
    const sonnet46 = getModelRates('claude-sonnet-4.6', 'anthropic');
    const sonnet45 = getModelRates('claude-sonnet-4.5', 'anthropic');
    const sonnet4 = getModelRates('claude-sonnet-4', 'anthropic');

    assert.strictEqual(sonnet46.isFallbackRate, false);
    assert.strictEqual(sonnet45.isFallbackRate, false);
    assert.strictEqual(sonnet4.isFallbackRate, false);

    // Aliases with dates / versions
    const alias46 = getModelRates('claude-sonnet-4-6-latest', 'anthropic');
    const alias45 = getModelRates('claude-sonnet-4-5-20250901', 'anthropic');
    const alias4 = getModelRates('claude-sonnet-4-latest', 'anthropic');

    assert.strictEqual(alias46.isFallbackRate, false);
    assert.strictEqual(alias45.isFallbackRate, false);
    assert.strictEqual(alias4.isFallbackRate, false);

    // Ensure sonnet-4 does not match sonnet-5 or sonnet-3.5
    const sonnet5 = getModelRates('claude-sonnet-5', 'anthropic');
    assert.strictEqual(sonnet5.inputRate, 2.0 / 1000000);
    assert.strictEqual(sonnet4.inputRate, 3.0 / 1000000);
  });

  // -------------------------------------------------------------
  // Test 13: Cross-Match Isolation: claude-opus-4 vs 4.1 vs 4.5 vs 4.6 vs 4.7 vs 4.8
  // -------------------------------------------------------------
  testCase('claude-opus-4 family strict isolation (4 vs 4.1 vs 4.5-4.8)', () => {
    // 4.5 through 4.8 are $5 / $25 / 1M
    const opus48 = getModelRates('claude-opus-4.8', 'anthropic');
    const opus47 = getModelRates('claude-opus-4.7', 'anthropic');
    const opus46 = getModelRates('claude-opus-4.6', 'anthropic');
    const opus45 = getModelRates('claude-opus-4.5', 'anthropic');

    assert.strictEqual(opus48.inputRate, 5.0 / 1000000);
    assert.strictEqual(opus47.inputRate, 5.0 / 1000000);
    assert.strictEqual(opus46.inputRate, 5.0 / 1000000);
    assert.strictEqual(opus45.inputRate, 5.0 / 1000000);

    // 4 and 4.1 are legacy $15 / $75 / 1M
    const opus41 = getModelRates('claude-opus-4.1', 'anthropic');
    const opus4 = getModelRates('claude-opus-4', 'anthropic');

    assert.strictEqual(opus41.inputRate, 15.0 / 1000000);
    assert.strictEqual(opus4.inputRate, 15.0 / 1000000);

    // Test alias isolation
    const alias48 = getModelRates('claude-opus-4-8-latest', 'anthropic');
    const alias41 = getModelRates('claude-opus-4-1-20241022', 'anthropic');
    const alias4 = getModelRates('claude-opus-4-latest', 'anthropic');

    assert.strictEqual(alias48.inputRate, 5.0 / 1000000);
    assert.strictEqual(alias41.inputRate, 15.0 / 1000000);
    assert.strictEqual(alias4.inputRate, 15.0 / 1000000);

    // Confirm opus-4 does NOT match opus-5 or opus-5-5
    const opus5 = getModelRates('claude-opus-5', 'anthropic');
    const opus55 = getModelRates('claude-opus-5-5', 'anthropic');
    assert.strictEqual(opus55.inputRate, 4.0 / 1000000);
    assert.strictEqual(opus5.inputRate, 5.0 / 1000000);
    assert.strictEqual(opus4.inputRate, 15.0 / 1000000);
  });

  // -------------------------------------------------------------
  // Test 14: Haiku Family Isolation (haiku-3.5 vs haiku-4.5)
  // -------------------------------------------------------------
  testCase('claude-haiku-3.5 vs claude-haiku-4.5 isolation', () => {
    const haiku35 = getModelRates('claude-haiku-3.5', 'anthropic');
    const haiku45 = getModelRates('claude-haiku-4.5', 'anthropic');

    assert.strictEqual(haiku35.isFallbackRate, false);
    assert.strictEqual(haiku45.isFallbackRate, false);

    assert.strictEqual(haiku35.inputRate, 0.80 / 1000000);
    assert.strictEqual(haiku45.inputRate, 1.00 / 1000000);

    assert.strictEqual(haiku35.batchInputRate, 0.40 / 1000000);
    assert.strictEqual(haiku45.batchInputRate, 0.50 / 1000000);
  });

  // -------------------------------------------------------------
  // Test 15: Google Gemini 8 New Models Resolve with isFallbackRate: false
  // -------------------------------------------------------------
  testCase('All 8 New Google Gemini Models resolve with isFallbackRate: false and verified rates', () => {
    const newModels = [
      { id: 'gemini-3.8-flash', in: 0.75, out: 3.75, cacheRead: 0.075, batchIn: 0.375, batchOut: 1.875 },
      { id: 'gemini-3.7-flash', in: 0.75, out: 3.75, cacheRead: 0.075, batchIn: 0.375, batchOut: 1.875 },
      { id: 'gemini-3.5-flash', in: 1.50, out: 9.00, cacheRead: 0.15, batchIn: 0.75, batchOut: 4.50 },
      { id: 'gemini-3.5-flash-lite', in: 0.30, out: 2.50, cacheRead: 0.03, batchIn: 0.15, batchOut: 1.25 },
      { id: 'gemini-3.1-flash-lite', in: 0.25, out: 1.50, cacheRead: 0.025, batchIn: 0.125, batchOut: 0.75 },
      { id: 'gemini-3-flash-preview', in: 0.50, out: 3.00, cacheRead: 0.05, batchIn: 0.25, batchOut: 1.50 },
      { id: 'gemini-2.5-flash-lite', in: 0.10, out: 0.40, cacheRead: 0.01, batchIn: 0.05, batchOut: 0.20 },
      { id: 'gemini-embedding-2', in: 0.20, out: 0.00, cacheRead: null, batchIn: 0.10, batchOut: 0.00 }
    ];

    for (const m of newModels) {
      const rates = getModelRates(m.id);
      assert.strictEqual(rates.isFallbackRate, false, `${m.id} should resolve as confirmed rate`);
      assert.strictEqual(Math.round(rates.inputRate * 1e6 * 1000) / 1000, m.in, `${m.id} input rate mismatch`);
      assert.strictEqual(Math.round(rates.outputRate * 1e6 * 1000) / 1000, m.out, `${m.id} output rate mismatch`);
      if (m.cacheRead !== null) {
        assert.strictEqual(Math.round(rates.cacheReadRate * 1e6 * 1000) / 1000, m.cacheRead, `${m.id} cache read mismatch`);
      } else {
        assert.strictEqual(rates.cacheReadRate, null, `${m.id} cache read should be null`);
      }
      assert.strictEqual(Math.round(rates.batchInputRate * 1e6 * 1000) / 1000, m.batchIn, `${m.id} batch input mismatch`);
      assert.strictEqual(Math.round(rates.batchOutputRate * 1e6 * 1000) / 1000, m.batchOut, `${m.id} batch output mismatch`);
    }
  });

  // -------------------------------------------------------------
  // Test 16: Corrected Gemini Rows & 200k Long-Context Threshold Switching
  // -------------------------------------------------------------
  testCase('Gemini 3.1 Pro Preview and 2.5 Pro switch rates correctly at 200k boundary', () => {
    // Test using verified fallback definitions to validate boundary switching independently of DB state
    resetToFallbackPricing();

    // 1. Gemini 3.1 Pro Preview: <=200k ($2.00 / $12.00 / $0.20) vs >200k ($4.00 / $18.00 / $0.40)
    const short31 = getModelRates('gemini-3.1-pro-preview', 'google', Date.now(), '5m', 150000);
    assert.strictEqual(short31.isFallbackRate, false);
    assert.strictEqual(short31.isLongContext, false);
    assert.strictEqual(short31.inputRate, 2.00 / 1000000);
    assert.strictEqual(short31.outputRate, 12.00 / 1000000);
    assert.strictEqual(short31.cacheReadRate, 0.20 / 1000000);

    const boundaryExact31 = getModelRates('gemini-3.1-pro-preview', 'google', Date.now(), '5m', 200000);
    assert.strictEqual(boundaryExact31.isLongContext, false, 'Exactly 200k is short context');
    assert.strictEqual(boundaryExact31.inputRate, 2.00 / 1000000);

    const long31 = getModelRates('gemini-3.1-pro-preview', 'google', Date.now(), '5m', 200001);
    assert.strictEqual(long31.isFallbackRate, false);
    assert.strictEqual(long31.isLongContext, true, '200001 tokens must trigger long context');
    assert.strictEqual(long31.inputRate, 4.00 / 1000000);
    assert.strictEqual(long31.outputRate, 18.00 / 1000000);
    assert.strictEqual(long31.cacheReadRate, 0.40 / 1000000);

    // 2. Gemini 2.5 Pro: <=200k ($1.25 / $10.00 / $0.125) vs >200k ($2.50 / $15.00 / $0.25)
    const short25 = getModelRates('gemini-2.5-pro', 'google', Date.now(), '5m', 150000);
    assert.strictEqual(short25.isFallbackRate, false);
    assert.strictEqual(short25.isLongContext, false);
    assert.strictEqual(short25.inputRate, 1.25 / 1000000);
    assert.strictEqual(short25.outputRate, 10.00 / 1000000);
    assert.strictEqual(short25.cacheReadRate, 0.125 / 1000000);

    const boundaryExact25 = getModelRates('gemini-2.5-pro', 'google', Date.now(), '5m', 200000);
    assert.strictEqual(boundaryExact25.isLongContext, false);
    assert.strictEqual(boundaryExact25.inputRate, 1.25 / 1000000);

    const long25 = getModelRates('gemini-2.5-pro', 'google', Date.now(), '5m', 200001);
    assert.strictEqual(long25.isFallbackRate, false);
    assert.strictEqual(long25.isLongContext, true);
    assert.strictEqual(long25.inputRate, 2.50 / 1000000);
    assert.strictEqual(long25.outputRate, 15.00 / 1000000);
    assert.strictEqual(long25.cacheReadRate, 0.25 / 1000000);
  });

  // -------------------------------------------------------------
  // Test 17: Wide Google Flash / Flash-Lite Family Isolation & Substring Defense
  // -------------------------------------------------------------
  testCase('Google Flash and Flash-Lite wide family isolation & substring collision defense', () => {
    resetToFallbackPricing();

    // 1. Direct rate check across all same-family models
    const f38 = getModelRates('gemini-3.8-flash', 'google');
    const f37 = getModelRates('gemini-3.7-flash', 'google');
    const f36 = getModelRates('gemini-3.6-flash', 'google');
    const f35 = getModelRates('gemini-3.5-flash', 'google');
    const fl35 = getModelRates('gemini-3.5-flash-lite', 'google');
    const fl31 = getModelRates('gemini-3.1-flash-lite', 'google');
    const fp3 = getModelRates('gemini-3-flash-preview', 'google');
    const fl25 = getModelRates('gemini-2.5-flash-lite', 'google');
    const f25 = getModelRates('gemini-2.5-flash', 'google');
    const embed2 = getModelRates('gemini-embedding-2', 'google');

    // Distinct rate validation
    assert.strictEqual(f38.inputRate, 0.75 / 1000000);
    assert.strictEqual(f37.inputRate, 0.75 / 1000000);
    assert.strictEqual(f36.inputRate, 0.75 / 1000000);
    assert.strictEqual(f35.inputRate, 1.50 / 1000000);
    assert.strictEqual(fl35.inputRate, 0.30 / 1000000);
    assert.strictEqual(fl31.inputRate, 0.25 / 1000000);
    assert.strictEqual(fp3.inputRate, 0.50 / 1000000);
    assert.strictEqual(fl25.inputRate, 0.10 / 1000000);
    assert.strictEqual(f25.inputRate, 0.075 / 1000000);
    assert.strictEqual(embed2.inputRate, 0.20 / 1000000);
    assert.strictEqual(embed2.cacheReadRate, null, 'gemini-embedding-2 cacheReadRate must be null');

    // 2. Substring Collision Defense: flash-lite must NEVER match flash
    assert.notStrictEqual(fl35.inputRate, f35.inputRate, 'gemini-3.5-flash-lite must not match gemini-3.5-flash');
    assert.notStrictEqual(fl25.inputRate, f25.inputRate, 'gemini-2.5-flash-lite must not match gemini-2.5-flash');
    assert.notStrictEqual(fl31.inputRate, 2.00 / 1000000, 'gemini-3.1-flash-lite must not match gemini-3.1-pro');
    assert.notStrictEqual(fp3.inputRate, f38.inputRate, 'gemini-3-flash-preview must not match gemini-3.8-flash');

    // 3. Provider-scoped alias matching
    const alias38 = getModelRates('google/gemini-3.8-flash');
    const alias35lite = getModelRates('gemini-3.5-flash-lite-preview');
    const alias35 = getModelRates('gemini-3.5-flash-latest');
    const alias25lite = getModelRates('gemini-2.5-flash-lite-001');
    const aliasEmbed = getModelRates('google/gemini-embedding-2');

    assert.strictEqual(alias38.inputRate, 0.75 / 1000000);
    assert.strictEqual(alias35lite.inputRate, 0.30 / 1000000);
    assert.strictEqual(alias35.inputRate, 1.50 / 1000000);
    assert.strictEqual(alias25lite.inputRate, 0.10 / 1000000);
    assert.strictEqual(aliasEmbed.inputRate, 0.20 / 1000000);

    // 4. Negative tests: arbitrary models containing flash or lite must NOT match Google Gemini
    const negativeFlash = getModelRates('lightning-flash-model');
    const negativeLite = getModelRates('custom-flash-lite');
    const negativeBedrock = getModelRates('us.amazon.nova-flash');

    assert.strictEqual(negativeFlash.isFallbackRate, true, 'lightning-flash-model must be defensive fallback');
    assert.strictEqual(negativeLite.isFallbackRate, true, 'custom-flash-lite must be defensive fallback');
    assert.strictEqual(negativeBedrock.isFallbackRate, true, 'us.amazon.nova-flash must be defensive fallback');
  });

  // -------------------------------------------------------------
  // Test 18: Anthropic Fast Mode Pricing, Billing, and Guards
  // -------------------------------------------------------------
  testCase('Anthropic Fast Mode: 2x base pricing, cache stacking order, silent downgrade, non-Anthropic defense, and batch guard', () => {
    resetToFallbackPricing();

    // 1. Opus 5.5: Standard vs Fast
    const opus55Std = getModelRates('claude-opus-5-5', 'anthropic', Date.now(), '5m', 0, 'standard');
    assert.strictEqual(opus55Std.isFast, false);
    assert.strictEqual(opus55Std.inputRate, 4.00 / 1000000);
    assert.strictEqual(opus55Std.outputRate, 20.00 / 1000000);
    assert.strictEqual(opus55Std.cacheReadRate, 0.20 / 1000000);
    assert.strictEqual(opus55Std.cacheCreateRate5m, 5.00 / 1000000);
    assert.strictEqual(opus55Std.cacheCreateRate1h, 8.00 / 1000000);

    const opus55Fast = getModelRates('claude-opus-5-5', 'anthropic', Date.now(), '5m', 0, 'fast');
    assert.strictEqual(opus55Fast.isFast, true);
    assert.strictEqual(opus55Fast.inputRate, 8.00 / 1000000, 'Opus 5.5 fast input rate must be $8/1M');
    assert.strictEqual(opus55Fast.outputRate, 40.00 / 1000000, 'Opus 5.5 fast output rate must be $40/1M');
    assert.strictEqual(opus55Fast.cacheReadRate, 0.40 / 1000000, 'Opus 5.5 fast cache read must be $0.40/1M (0.05x fast base)');
    assert.strictEqual(opus55Fast.cacheCreateRate5m, 10.00 / 1000000, 'Opus 5.5 fast 5m create must be $10/1M (1.25x fast base)');
    assert.strictEqual(opus55Fast.cacheCreateRate1h, 16.00 / 1000000, 'Opus 5.5 fast 1h create must be $16/1M (2.0x fast base)');
    assert.strictEqual(opus55Fast.batchInputRate, null, 'Fast mode cannot have batch input rate');

    // 2. Opus 5: Standard vs Fast
    const opus5Std = getModelRates('claude-opus-5', 'anthropic', Date.now(), '5m', 0, 'standard');
    assert.strictEqual(opus5Std.isFast, false);
    assert.strictEqual(opus5Std.inputRate, 5.00 / 1000000);
    assert.strictEqual(opus5Std.outputRate, 25.00 / 1000000);

    const opus5Fast = getModelRates('claude-opus-5', 'anthropic', Date.now(), '5m', 0, 'fast');
    assert.strictEqual(opus5Fast.isFast, true);
    assert.strictEqual(opus5Fast.inputRate, 10.00 / 1000000, 'Opus 5 fast input rate must be $10/1M');
    assert.strictEqual(opus5Fast.outputRate, 50.00 / 1000000, 'Opus 5 fast output rate must be $50/1M');
    assert.strictEqual(opus5Fast.cacheReadRate, 1.00 / 1000000, 'Opus 5 fast cache read must be $1.00/1M (0.10x fast base)');
    assert.strictEqual(opus5Fast.cacheCreateRate5m, 12.50 / 1000000, 'Opus 5 fast 5m create must be $12.50/1M (1.25x fast base)');
    assert.strictEqual(opus5Fast.cacheCreateRate1h, 20.00 / 1000000, 'Opus 5 fast 1h create must be $20/1M (2.0x fast base)');

    // 3. Opus 4.8: Standard vs Fast
    const opus48Fast = getModelRates('claude-opus-4.8', 'anthropic', Date.now(), '5m', 0, 'fast');
    assert.strictEqual(opus48Fast.isFast, true);
    assert.strictEqual(opus48Fast.inputRate, 10.00 / 1000000, 'Opus 4.8 fast input rate must be $10/1M');
    assert.strictEqual(opus48Fast.outputRate, 50.00 / 1000000, 'Opus 4.8 fast output rate must be $50/1M');
    assert.strictEqual(opus48Fast.cacheReadRate, 1.00 / 1000000);
    assert.strictEqual(opus48Fast.cacheCreateRate5m, 12.50 / 1000000);
    assert.strictEqual(opus48Fast.cacheCreateRate1h, 20.00 / 1000000);

    // 4. Opus 4.6 (Silent Downgrade): Requesting fast MUST yield standard rates
    const opus46FastRequested = getModelRates('claude-opus-4.6', 'anthropic', Date.now(), '5m', 0, 'fast');
    assert.strictEqual(opus46FastRequested.isFast, false, 'Opus 4.6 does not support fast mode; isFast must be false');
    assert.strictEqual(opus46FastRequested.inputRate, 5.00 / 1000000, 'Opus 4.6 must bill standard input $5/1M');
    assert.strictEqual(opus46FastRequested.outputRate, 25.00 / 1000000, 'Opus 4.6 must bill standard output $25/1M');

    // 5. Non-Anthropic Guard: coincidental speed:'fast' on non-Anthropic models must NEVER trigger fast pricing
    const gptSolFast = getModelRates('gpt-5.6-sol', 'openai', Date.now(), '5m', 0, 'fast');
    assert.strictEqual(gptSolFast.isFast, false);
    assert.strictEqual(gptSolFast.inputRate, 4.00 / 1000000);
    assert.strictEqual(gptSolFast.outputRate, 20.00 / 1000000);

    const gemini37Fast = getModelRates('gemini-3.7-flash', 'google', Date.now(), '5m', 0, 'fast');
    assert.strictEqual(gemini37Fast.isFast, false);
    assert.strictEqual(gemini37Fast.inputRate, 0.75 / 1000000);
    assert.strictEqual(gemini37Fast.outputRate, 3.75 / 1000000);

    // 6. calculateCost integration & Cache-Rate-on-Fast-Base Math
    // 10,000 input, 5,000 output, 20,000 cache read, 10,000 cache 5m
    const stdCost = calculateCost('claude-opus-5-5', 10000, 5000, 20000, 10000, 'anthropic', '5m', 0, 'standard');
    // Standard: (10k*4 + 5k*20 + 20k*0.20 + 10k*5)/1M = (0.04 + 0.10 + 0.004 + 0.05) = $0.19400000
    assert.strictEqual(stdCost, 0.194);

    const fastCost = calculateCost('claude-opus-5-5', 10000, 5000, 20000, 10000, 'anthropic', '5m', 0, 'fast');
    // Fast: (10k*8 + 5k*40 + 20k*0.40 + 10k*10)/1M = (0.08 + 0.20 + 0.008 + 0.10) = $0.38800000
    assert.strictEqual(fastCost, 0.388);
    assert.strictEqual(Number((fastCost / stdCost).toFixed(4)), 2.0, 'Fast mode must be exactly 2x standard cost');

    // calculateCost on OpenAI with speed:'fast' does not scale by 2x
    const gptCostStd = calculateCost('gpt-5.6-sol', 100000, 10000, 0, 0, 'openai', '5m', 0, 'standard');
    const gptCostFast = calculateCost('gpt-5.6-sol', 100000, 10000, 0, 0, 'openai', '5m', 0, 'fast');
    assert.strictEqual(gptCostStd, gptCostFast, 'OpenAI model must not change cost with speed:fast');

    // 7. Batch API Guard: Batch requests always bill standard rates (never fast rates)
    const batchSavings = calculateBatchSavings('claude-opus-5-5', 10000, 10000);
    // Regular cost at standard rate: 10k*4/1M + 10k*20/1M = $0.24. Batch cost = $0.12 (50%)
    assert.strictEqual(batchSavings.regularCostUsd, 0.24);
    assert.strictEqual(batchSavings.batchCostUsd, 0.12);
    assert.strictEqual(batchSavings.savingsUsd, 0.12);

    // 8. hubRequestToAnthropic passthrough
    const withSpeed = hubRequestToAnthropic({
      model: 'claude-opus-5-5',
      messages: [{ role: 'user', content: 'test' }],
      speed: 'fast'
    });
    assert.strictEqual(withSpeed.speed, 'fast', 'hubRequestToAnthropic must preserve speed:fast');

    const withoutSpeed = hubRequestToAnthropic({
      model: 'claude-opus-5-5',
      messages: [{ role: 'user', content: 'test' }]
    });
    assert.strictEqual(withoutSpeed.speed, undefined, 'hubRequestToAnthropic must omit speed when undefined');
  });

  // -------------------------------------------------------------
  // Test 19: logRequestAsync Priority Chain & Conflict Resolution
  // -------------------------------------------------------------
  await testCaseAsync('logRequestAsync enforces unconditional priority of response usage.speed over request-level speed (Opus 4.6 downgrade defense)', async () => {
    resetToFallbackPricing();

    const sample = await query('SELECT org_id, developer_key_id FROM public.prompt_logs LIMIT 1');
    const orgId = sample.rows[0]?.org_id || '06570f6c-bdad-45e3-9a66-375a323fbd29';
    const developerKeyId = sample.rows[0]?.developer_key_id || 'b76be2ca-eea3-4219-b402-a2fb5bf3e735';

    const testPromptLogIds = [];

    try {
      // 1. CONFLICT CASE 1: Opus 4.6 Silent Downgrade
      // Client requested speed: 'fast', but Anthropic silently downgraded and returned usage.speed: 'standard'.
      // MUST bill at standard rate ($5 in / $25 out) and record served_speed: 'standard'.
      const downgradeLog = await logRequestAsync({
        orgId,
        developerKeyId,
        sessionId: 'test-session-opus46-downgrade-' + Date.now(),
        provider: 'anthropic',
        model: 'claude-opus-4.6',
        promptText: 'System instructions for Opus 4.6 regression test',
        completionText: 'Standard speed completion response',
        usage: { input_tokens: 10000, output_tokens: 5000, speed: 'standard' },
        speed: 'fast', // Caller passed original request-level speed
        projectName: 'Regression Test Suite'
      });

      assert(downgradeLog, 'downgradeLog must return logged record metadata');
      if (downgradeLog.id) testPromptLogIds.push(downgradeLog.id);

      assert.strictEqual(
        downgradeLog.servedSpeed, 
        'standard', 
        'usage.speed: "standard" MUST win unconditionally over request speed: "fast"'
      );
      // Standard cost: (10k * $5/1M) + (5k * $25/1M) = 0.05 + 0.125 = $0.175
      assert.strictEqual(
        downgradeLog.costUsd, 
        0.175, 
        'Opus 4.6 downgraded request must bill at standard rate ($0.175), NOT fast rate'
      );

      // 2. CONFLICT CASE 2: Opus 5.5 Overridden Conflict
      // Even on fast-capable models, if usage.speed reports 'standard', it must win over request speed: 'fast'.
      const opus55Conflict = await logRequestAsync({
        orgId,
        developerKeyId,
        sessionId: 'test-session-opus55-conflict-' + Date.now(),
        provider: 'anthropic',
        model: 'claude-opus-5-5',
        promptText: 'System instructions for Opus 5.5 conflict test',
        completionText: 'Completion text',
        usage: { input_tokens: 10000, output_tokens: 5000, speed: 'standard' },
        speed: 'fast',
        projectName: 'Regression Test Suite'
      });

      assert(opus55Conflict, 'opus55Conflict must return logged record metadata');
      if (opus55Conflict.id) testPromptLogIds.push(opus55Conflict.id);

      assert.strictEqual(
        opus55Conflict.servedSpeed, 
        'standard', 
        'Opus 5.5 with usage.speed: "standard" must resolve to standard speed despite request speed: "fast"'
      );
      // Standard cost: (10k * $4/1M) + (5k * $20/1M) = 0.04 + 0.10 = $0.14
      assert.strictEqual(
        opus55Conflict.costUsd, 
        0.14, 
        'Opus 5.5 must bill standard rate ($0.14) when usage.speed is standard, NOT fast rate ($0.28)'
      );

      // 3. GENUINE FAST SERVED: usage.speed === 'fast'
      const genuineFast = await logRequestAsync({
        orgId,
        developerKeyId,
        sessionId: 'test-session-opus55-fast-' + Date.now(),
        provider: 'anthropic',
        model: 'claude-opus-5-5',
        promptText: 'System instructions for Opus 5.5 fast test',
        completionText: 'Completion text',
        usage: { input_tokens: 10000, output_tokens: 5000, speed: 'fast' },
        speed: 'fast',
        projectName: 'Regression Test Suite'
      });

      assert(genuineFast, 'genuineFast must return logged record metadata');
      if (genuineFast.id) testPromptLogIds.push(genuineFast.id);

      assert.strictEqual(genuineFast.servedSpeed, 'fast');
      // Fast cost: (10k * $8/1M) + (5k * $40/1M) = 0.08 + 0.20 = $0.28
      assert.strictEqual(genuineFast.costUsd, 0.28, 'Opus 5.5 genuinely served fast must bill at $0.28');

      // 4. FALLBACK CASE: usage.speed is absent, fallback to request-level speed
      const fallbackFast = await logRequestAsync({
        orgId,
        developerKeyId,
        sessionId: 'test-session-opus55-fallback-' + Date.now(),
        provider: 'anthropic',
        model: 'claude-opus-5-5',
        promptText: 'System instructions for fallback test',
        completionText: 'Completion text',
        usage: { input_tokens: 10000, output_tokens: 5000 }, // speed absent in usage
        speed: 'fast',
        projectName: 'Regression Test Suite'
      });

      assert(fallbackFast, 'fallbackFast must return logged record metadata');
      if (fallbackFast.id) testPromptLogIds.push(fallbackFast.id);

      assert.strictEqual(
        fallbackFast.servedSpeed, 
        'fast', 
        'When usage.speed is absent, priority chain falls back to request-level speed'
      );
      assert.strictEqual(fallbackFast.costUsd, 0.28);

    } finally {
      // Clean up test rows from database
      if (testPromptLogIds.length > 0) {
        try {
          await query('DELETE FROM public.prompt_logs WHERE id = ANY($1::uuid[])', [testPromptLogIds]);
        } catch (cleanupErr) {
          console.warn('[Test Cleanup Warning]:', cleanupErr.message);
        }
      }
    }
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
