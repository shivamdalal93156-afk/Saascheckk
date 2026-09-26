import assert from 'assert';
import { getModelRates, loadModelPricing } from '../src/services/modelPricingService.js';
import { fetchLiveModelCatalog } from '../src/services/modelCatalogService.js';
import { modelSupportsReasoning, getModelSupportedEffortTiers } from '../src/services/modelRoutingService.js';
import { extractCanonicalReasoning, hubRequestToAnthropic } from '../src/services/schemaTranslationService.js';
import { applyOptimizedReasoningToPayload } from '../src/services/reasoningEffortOptimizer.js';
import { detectThinkingModeOverhead } from '../src/routes/proxy.js';

async function runVerification() {
  console.log('================================================================');
  console.log('COMPREHENSIVE AUDIT & VERIFICATION SUITE: OPUS 5.5 & ASTRA FIXES');
  console.log('================================================================\n');

  let passed = 0;
  let total = 0;

  function test(name, fn) {
    total++;
    try {
      fn();
      console.log(`[PASS] ${name}`);
      passed++;
    } catch (e) {
      console.error(`[FAIL] ${name}`);
      console.error(`       Error: ${e.message}`);
    }
  }

  // 1. Model Pricing & Match Order
  console.log('--- 1. Pricing & Match Order Tests ---');
  await loadModelPricing();

  test('claude-opus-5-5 resolves exact rates ($4/M in, $20/M out, $0.20/M read, $5/M 5m, $8/M 1h)', () => {
    const rates = getModelRates('claude-opus-5-5');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate * 1e6, 4.0);
    assert.strictEqual(rates.outputRate * 1e6, 20.0);
    assert.strictEqual(rates.cacheReadRate * 1e6, 0.20);
    assert.strictEqual(rates.cacheCreateRate5m * 1e6, 5.0);
    assert.strictEqual(rates.cacheCreateRate1h * 1e6, 8.0);
  });

  test('claude-opus-5 resolves to distinct rates ($5/M in, $25/M out) without pollution from 5.5', () => {
    const rates = getModelRates('claude-opus-5');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate * 1e6, 5.0);
    assert.strictEqual(rates.outputRate * 1e6, 25.0);
    assert.strictEqual(rates.cacheReadRate * 1e6, 0.50);
  });

  test('gpt-6-astra survives and resolves to ($10/M in, $50/M out, $1/M read, $12.50/M create)', () => {
    const rates = getModelRates('gpt-6-astra');
    assert.strictEqual(rates.isFallbackRate, false);
    assert.strictEqual(rates.inputRate * 1e6, 10.0);
    assert.strictEqual(rates.outputRate * 1e6, 50.0);
    assert.strictEqual(rates.cacheReadRate * 1e6, 1.0);
    assert.strictEqual(rates.cacheCreateRate * 1e6, 12.50);
  });

  // Synthetic Match-Order Immunity Suite
  console.log('\n--- 1b. Synthetic Regex Isolation Suite ---');
  const syntheticCases = [
    { model: 'claude-opus-5-6', expectedFallback: true, expectedTarget: null },
    { model: 'claude-opus-5-10', expectedFallback: true, expectedTarget: null },
    { model: 'claude-opus-5.5.1', expectedFallback: true, expectedTarget: null },
    { model: 'claude-opus-5-5-1', expectedFallback: true, expectedTarget: null },
    { model: 'claude-opus-5.0', expectedFallback: true, expectedTarget: null },
    { model: 'claude-opus-5.1', expectedFallback: true, expectedTarget: null },
    { model: 'claude-opus-5-preview', expectedFallback: false, expectedInput: 5.0 },
    { model: 'claude-opus-5-5-preview', expectedFallback: false, expectedInput: 4.0 },
    { model: 'claude-opus-5-20260723', expectedFallback: false, expectedInput: 5.0 },
    { model: 'claude-opus-5-5-20260920', expectedFallback: false, expectedInput: 4.0 },
    { model: 'us.anthropic.claude-opus-5-20260723-v1:0', expectedFallback: false, expectedInput: 5.0 },
    { model: 'us.anthropic.claude-opus-5-5-20260920-v1:0', expectedFallback: false, expectedInput: 4.0 },
    { model: 'anthropic/claude-opus-5', expectedFallback: false, expectedInput: 5.0 },
    { model: 'anthropic/claude-opus-5-5', expectedFallback: false, expectedInput: 4.0 }
  ];

  for (const sc of syntheticCases) {
    test(`Synthetic case: ${sc.model}`, () => {
      const rates = getModelRates(sc.model);
      if (sc.expectedFallback) {
        assert.strictEqual(rates.isFallbackRate, true, `${sc.model} must fall through to unpriced fallback`);
      } else {
        assert.strictEqual(rates.isFallbackRate, false, `${sc.model} should resolve to confirmed rate`);
        assert.strictEqual(rates.inputRate * 1e6, sc.expectedInput);
      }
    });
  }

  // 2. Model Catalog Static Fallback Lists
  console.log('\n--- 2. Model Catalog Tests ---');
  const catalog = await fetchLiveModelCatalog();
  const anthropicGroup = catalog.find(g => g.provider === 'Anthropic');
  const openaiGroup = catalog.find(g => g.provider === 'OpenAI');

  test('modelCatalogService includes claude-opus-5-5 in Anthropic group', () => {
    const found = anthropicGroup.models.some(m => m.id === 'claude-opus-5-5');
    assert.strictEqual(found, true, 'claude-opus-5-5 must be in Anthropic catalog');
  });

  test('modelCatalogService includes gpt-6-astra in OpenAI group', () => {
    const found = openaiGroup.models.some(m => m.id === 'gpt-6-astra');
    assert.strictEqual(found, true, 'gpt-6-astra must be in OpenAI catalog');
  });

  // 3. Reasoning Model Support & Tier Scoping
  console.log('\n--- 3. Reasoning Support Tests ---');
  test('modelSupportsReasoning reports TRUE for claude-opus-5-5', () => {
    assert.strictEqual(modelSupportsReasoning('claude-opus-5-5'), true);
  });

  test('modelSupportsReasoning reports TRUE for gpt-6-astra', () => {
    assert.strictEqual(modelSupportsReasoning('gpt-6-astra'), true);
  });

  test('getModelSupportedEffortTiers scopes xhigh and max to Astra, GPT-5.6, and Anthropic, NOT o1/o3', () => {
    const astraTiers = getModelSupportedEffortTiers('gpt-6-astra');
    assert.strictEqual(astraTiers.has('xhigh'), true);
    assert.strictEqual(astraTiers.has('max'), true);

    const solTiers = getModelSupportedEffortTiers('gpt-5.6-sol');
    assert.strictEqual(solTiers.has('xhigh'), true);
    assert.strictEqual(solTiers.has('max'), true);

    const opusTiers = getModelSupportedEffortTiers('claude-opus-5-5');
    assert.strictEqual(opusTiers.has('xhigh'), true);
    assert.strictEqual(opusTiers.has('max'), true);

    const o1Tiers = getModelSupportedEffortTiers('o1');
    assert.strictEqual(o1Tiers.has('high'), true);
    assert.strictEqual(o1Tiers.has('xhigh'), false, 'o1 must NOT support xhigh');
    assert.strictEqual(o1Tiers.has('max'), false, 'o1 must NOT support max');
  });

  // 4. Schema Translation & Parameter Integrity
  console.log('\n--- 4. Schema Translation Tests ---');
  test('extractCanonicalReasoning preserves reasoning_effort: xhigh for Astra and GPT-5.6 Sol', () => {
    const canonicalAstra = extractCanonicalReasoning({ model: 'gpt-6-astra', reasoning_effort: 'xhigh' });
    assert.ok(canonicalAstra);
    assert.strictEqual(canonicalAstra.effort, 'xhigh', 'xhigh must NOT be clamped on Astra');
    assert.strictEqual(canonicalAstra.budgetTokens, 32768);

    const canonicalSol = extractCanonicalReasoning({ model: 'gpt-5.6-sol', reasoning_effort: 'xhigh' });
    assert.ok(canonicalSol);
    assert.strictEqual(canonicalSol.effort, 'xhigh', 'xhigh must NOT be clamped on gpt-5.6-sol');
    assert.strictEqual(canonicalSol.budgetTokens, 32768);
  });

  test('extractCanonicalReasoning preserves reasoning_effort: max for Astra and GPT-5.6 Sol', () => {
    const canonicalAstra = extractCanonicalReasoning({ model: 'gpt-6-astra', reasoning: { effort: 'max' } });
    assert.ok(canonicalAstra);
    assert.strictEqual(canonicalAstra.effort, 'max', 'max must be preserved on Astra');
    assert.strictEqual(canonicalAstra.budgetTokens, 65536);

    const canonicalSol = extractCanonicalReasoning({ model: 'gpt-5.6-sol', reasoning: { effort: 'max' } });
    assert.ok(canonicalSol);
    assert.strictEqual(canonicalSol.effort, 'max', 'max must be preserved on gpt-5.6-sol');
    assert.strictEqual(canonicalSol.budgetTokens, 65536);
  });

  test('extractCanonicalReasoning safely normalizes xhigh/max to high for older OpenAI models (o1/o3)', () => {
    const canonicalXhigh = extractCanonicalReasoning({ model: 'o1', reasoning_effort: 'xhigh' });
    assert.strictEqual(canonicalXhigh.effort, 'high', 'o1 with xhigh must safely normalize to high');

    const canonicalMax = extractCanonicalReasoning({ model: 'o3-mini', reasoning_effort: 'max' });
    assert.strictEqual(canonicalMax.effort, 'high', 'o3-mini with max must safely normalize to high');

    const canonicalMed = extractCanonicalReasoning({ model: 'o1', reasoning_effort: 'medium' });
    assert.strictEqual(canonicalMed.effort, 'medium');
  });

  test('extractCanonicalReasoning parses Anthropic adaptive thinking { type: "adaptive", effort: "high" }', () => {
    const canonical = extractCanonicalReasoning({
      thinking: { type: 'adaptive', effort: 'high' }
    });
    assert.ok(canonical);
    assert.strictEqual(canonical.isDynamic, true);
    assert.strictEqual(canonical.adaptive, true);
    assert.strictEqual(canonical.effort, 'high');
  });

  test('hubRequestToAnthropic emits adaptive thinking for Opus 5.5', () => {
    const translated = hubRequestToAnthropic({
      model: 'claude-opus-5-5',
      messages: [{ role: 'user', content: 'Design an architecture' }],
      reasoning_effort: 'xhigh'
    });
    assert.deepStrictEqual(translated.thinking, { type: 'adaptive', effort: 'xhigh' });
    assert.strictEqual(translated.temperature, 1.0);
  });

  test('hubRequestToAnthropic emits enabled budget_tokens for non-adaptive Opus 5', () => {
    const translated = hubRequestToAnthropic({
      model: 'claude-opus-5',
      messages: [{ role: 'user', content: 'Debug this loop' }],
      reasoning_effort: 'high'
    });
    assert.deepStrictEqual(translated.thinking, { type: 'enabled', budget_tokens: 16384 });
    assert.strictEqual(translated.temperature, 1.0);
  });

  test('applyOptimizedReasoningToPayload formats adaptive payload for Opus 5.5', () => {
    const payload = applyOptimizedReasoningToPayload(
      { model: 'claude-opus-5-5', messages: [] },
      { effort: 'high', budgetTokens: 16384, adaptive: true },
      'anthropic'
    );
    assert.deepStrictEqual(payload.thinking, { type: 'adaptive', effort: 'high' });
    assert.strictEqual(payload.temperature, 1.0);
  });

  test('detectThinkingModeOverhead detects adaptive thinking and astra', () => {
    const astraCheck = detectThinkingModeOverhead({ model: 'gpt-6-astra', messages: [] }, 'hi');
    assert.strictEqual(astraCheck.isOverhead, true);

    const adaptiveCheck = detectThinkingModeOverhead({ model: 'claude-opus-5-5', thinking: { type: 'adaptive' } }, 'hi');
    assert.strictEqual(adaptiveCheck.isOverhead, true);
  });

  console.log('\n================================================================');
  console.log(`AUDIT RESULTS: ${passed}/${total} assertions passed.`);
  console.log('================================================================');

  if (passed !== total) process.exit(1);
  process.exit(0);
}

runVerification().catch(err => {
  console.error('Audit suite crashed:', err);
  process.exit(1);
});
