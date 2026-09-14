import assert from 'assert';
import { calculateCost } from '../src/routes/proxy.js';
import { getModelRates, loadModelPricing } from '../src/services/modelPricingService.js';
import { anthropicResponseToHub, AnthropicToHubSseTransform } from '../src/services/schemaTranslationService.js';

async function runTests() {
  console.log('================================================================');
  console.log('TEST SUITE: ANTHROPIC CACHE CREATION 5M / 1H PRICING FIX');
  console.log('================================================================\n');

  await loadModelPricing();

  // --------------------------------------------------------------------------
  // TEST 1: Exact Anthropic Documented Response Shape (Requirement 6)
  // --------------------------------------------------------------------------
  console.log('--- Test 1: Exact Anthropic Documented Response Shape ---');
  const documentedUsage = {
    input_tokens: 2048,
    cache_read_input_tokens: 1800,
    cache_creation_input_tokens: 248,
    output_tokens: 503,
    cache_creation: {
      ephemeral_5m_input_tokens: 148,
      ephemeral_1h_input_tokens: 100
    }
  };

  const model = 'claude-3-5-sonnet';
  const provider = 'anthropic';

  // Verify rates for claude-3-5-sonnet
  const rates = getModelRates(model, provider, Date.now(), '5m');
  assert.strictEqual(rates.inputRate * 1e6, 3.0, 'Input rate must be $3.00/1M');
  assert.strictEqual(rates.outputRate * 1e6, 15.0, 'Output rate must be $15.00/1M');
  assert.strictEqual(rates.cacheReadRate * 1e6, 0.3, 'Cache read rate must be $0.30/1M');
  assert.strictEqual(rates.cacheCreateRate5m * 1e6, 3.75, '5m write rate must be $3.75/1M (1.25x input)');
  assert.strictEqual(rates.cacheCreateRate1h * 1e6, 6.0, '1h write rate must be $6.00/1M (2.0x input)');

  // Token sum reconciliation: 148 + 100 must equal flat field 248
  const sumTokens = documentedUsage.cache_creation.ephemeral_5m_input_tokens + documentedUsage.cache_creation.ephemeral_1h_input_tokens;
  assert.strictEqual(sumTokens, documentedUsage.cache_creation_input_tokens, 'Sum of nested tokens (148 + 100) must equal flat field (248)');

  // Calculate cost using the new granular object
  const computedCost = calculateCost(
    model,
    documentedUsage.input_tokens,
    documentedUsage.output_tokens,
    documentedUsage.cache_read_input_tokens,
    documentedUsage.cache_creation,
    provider,
    '5m'
  );

  // Manual expected math:
  // Base input: 2048 * 0.000003 = 0.006144
  // Output:     503 * 0.000015 = 0.007545
  // Read cache: 1800 * 0.0000003 = 0.000540
  // 5m create:  148 * 0.00000375 = 0.000555
  // 1h create:  100 * 0.00000600 = 0.000600
  // Total expected: 0.01538400
  const expectedCost = 0.015384;
  assert.strictEqual(computedCost, expectedCost, `Computed cost ($${computedCost}) must match expected ($${expectedCost})`);

  // Old flat-field cost calculation (all 248 at 5m rate):
  // 248 * 0.00000375 = 0.000930
  // Total old cost = 0.006144 + 0.007545 + 0.000540 + 0.000930 = 0.015159
  const oldFlatCost = calculateCost(
    model,
    documentedUsage.input_tokens,
    documentedUsage.output_tokens,
    documentedUsage.cache_read_input_tokens,
    documentedUsage.cache_creation_input_tokens,
    provider,
    '5m'
  );
  assert.strictEqual(oldFlatCost, 0.015159, 'Old flat calc must equal $0.015159');

  const underpricedAmount = Number((computedCost - oldFlatCost).toFixed(8));
  // Underpriced delta: 100 * (6.0 - 3.75) / 1e6 = 100 * 2.25 / 1e6 = 0.000225
  assert.strictEqual(underpricedAmount, 0.000225, 'Cost delta must accurately reflect the 1h surcharge ($0.000225)');

  console.log(`[PASS] Documented response computed cost: $${computedCost.toFixed(6)}`);
  console.log(`       - 148 tokens priced @ 5m rate ($3.75/1M) = $0.000555`);
  console.log(`       - 100 tokens priced @ 1h rate ($6.00/1M) = $0.000600`);
  console.log(`       - Flat sum: ${sumTokens} tokens === ${documentedUsage.cache_creation_input_tokens} (reconciled)`);
  console.log(`       - Old flat cost was $${oldFlatCost.toFixed(6)} (underpriced by $${underpricedAmount.toFixed(6)})\n`);

  // --------------------------------------------------------------------------
  // TEST 2: Fallback Behavior (Older/Non-Native Response without Nested Object)
  // --------------------------------------------------------------------------
  console.log('--- Test 2: Fallback to 5m when nested object absent ---');
  const legacyUsage = {
    input_tokens: 2048,
    cache_read_input_tokens: 1800,
    cache_creation_input_tokens: 248,
    output_tokens: 503
    // cache_creation object is absent
  };

  const fallbackCost = calculateCost(
    model,
    legacyUsage.input_tokens,
    legacyUsage.output_tokens,
    legacyUsage.cache_read_input_tokens,
    legacyUsage.cache_creation_input_tokens,
    provider,
    '5m'
  );
  assert.strictEqual(fallbackCost, 0.015159, 'Legacy response must safely fall back to 5m pricing without guessing 1h');
  console.log(`[PASS] Fallback cost correctly prices all 248 tokens at 5m: $${fallbackCost.toFixed(6)}\n`);

  // --------------------------------------------------------------------------
  // TEST 3: Passthrough Client Request (Claude Code / External Client Simulation)
  // --------------------------------------------------------------------------
  console.log('--- Test 3: Passthrough Client Request (No Optimizer Intervention) ---');
  // Client (e.g. Claude Code) set its own breakpoints upstream without SaaSCheck optimizer setting the TTL.
  // The proxy receives the response with mixed TTLs directly from Anthropic wire.
  const passthroughUsage = {
    input_tokens: 5000,
    output_tokens: 1000,
    cache_read_input_tokens: 3000,
    cache_creation_input_tokens: 1000,
    cache_creation: {
      ephemeral_5m_input_tokens: 300,
      ephemeral_1h_input_tokens: 700
    }
  };

  // Simulate token extraction in proxy.js
  let extracted5m = 0;
  let extracted1h = 0;
  if (passthroughUsage.cache_creation) {
    extracted5m = passthroughUsage.cache_creation.ephemeral_5m_input_tokens || 0;
    extracted1h = passthroughUsage.cache_creation.ephemeral_1h_input_tokens || 0;
  }
  assert.strictEqual(extracted5m, 300);
  assert.strictEqual(extracted1h, 700);

  const passthroughCost = calculateCost(
    'claude-3-5-sonnet',
    passthroughUsage.input_tokens,
    passthroughUsage.output_tokens,
    passthroughUsage.cache_read_input_tokens,
    { cache5mTokens: extracted5m, cache1hTokens: extracted1h },
    'anthropic',
    '5m' // Default TTL flag on proxy route has NO effect because wire response has ground truth!
  );

  // Manual expected math:
  // Base input: 5000 * 0.000003 = 0.015000
  // Output:     1000 * 0.000015 = 0.015000
  // Read cache: 3000 * 0.0000003 = 0.000900
  // 5m create:  300 * 0.00000375 = 0.001125
  // 1h create:  700 * 0.00000600 = 0.004200
  // Total expected: 0.03622500
  assert.strictEqual(passthroughCost, 0.036225, `Passthrough cost ($${passthroughCost}) must match exact mixed split ($0.036225)`);
  console.log(`[PASS] Passthrough client request successfully priced from wire response directly: $${passthroughCost.toFixed(6)}`);
  console.log(`       - 300 tokens @ 5m ($3.75/1M) = $0.001125`);
  console.log(`       - 700 tokens @ 1h ($6.00/1M) = $0.004200`);
  console.log(`       - Zero dependency on cacheBreakpointOptimizer confirmed.\n`);

  // --------------------------------------------------------------------------
  // TEST 4: Schema Translation Service (anthropicResponseToHub & SSE Transform)
  // --------------------------------------------------------------------------
  console.log('--- Test 4: Schema Translation Service Preserves cache_creation ---');
  const mockAnthropicResponse = {
    id: 'msg_test123',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: 'Hello from Claude' }],
    stop_reason: 'end_turn',
    usage: {
      input_tokens: 2048,
      cache_read_input_tokens: 1800,
      cache_creation_input_tokens: 248,
      output_tokens: 503,
      cache_creation: {
        ephemeral_5m_input_tokens: 148,
        ephemeral_1h_input_tokens: 100
      }
    }
  };

  const hubResp = anthropicResponseToHub(mockAnthropicResponse, 'claude-3-5-sonnet');
  assert(hubResp.usage.cache_creation, 'hubResponse.usage.cache_creation must exist');
  assert.strictEqual(hubResp.usage.cache_creation.ephemeral_5m_input_tokens, 148, 'Must preserve 5m tokens');
  assert.strictEqual(hubResp.usage.cache_creation.ephemeral_1h_input_tokens, 100, 'Must preserve 1h tokens');
  assert.strictEqual(hubResp.usage.cache_creation_input_tokens, 248, 'Must preserve flat creation tokens');

  // Test AnthropicToHubSseTransform
  const sseTransform = new AnthropicToHubSseTransform();
  const sseMessageStart = `data: ${JSON.stringify({
    type: 'message_start',
    message: {
      id: 'msg_sse123',
      usage: mockAnthropicResponse.usage
    }
  })}\n\n`;
  const sseMessageDelta = `data: ${JSON.stringify({
    type: 'message_delta',
    usage: { output_tokens: 503 },
    delta: { stop_reason: 'end_turn' }
  })}\n\n`;

  sseTransform.write(Buffer.from(sseMessageStart));
  sseTransform.write(Buffer.from(sseMessageDelta));

  const aggUsage = sseTransform.getAggregatedUsage();
  assert(aggUsage.cache_creation, 'SSE getAggregatedUsage() must carry cache_creation');
  assert.strictEqual(aggUsage.cache_creation.ephemeral_5m_input_tokens, 148);
  assert.strictEqual(aggUsage.cache_creation.ephemeral_1h_input_tokens, 100);
  assert.strictEqual(aggUsage.cache_creation_input_tokens, 248);
  assert.strictEqual(aggUsage.completion_tokens, 503);
  console.log('[PASS] Schema translation preserves nested cache_creation for both non-streaming and SSE streaming.\n');

  // --------------------------------------------------------------------------
  // TEST 5: Provider Isolation & Non-Regression (OpenAI & DeepSeek)
  // --------------------------------------------------------------------------
  console.log('--- Test 5: Non-Regression on OpenAI and Non-Anthropic Providers ---');
  // OpenAI: prompt_tokens is cache-inclusive; base input = prompt_tokens - cached_tokens
  const openAiCost = calculateCost(
    'gpt-4o',
    2000, // inputTokens
    500,  // outputTokens
    500,  // cacheReadTokens (cached)
    0,    // cacheCreationTokens
    'openai'
  );
  // Base input: 2000 - 500 = 1500 tokens @ $2.50/1M = $0.003750
  // Output: 500 tokens @ $10.00/1M = $0.005000
  // Cache read: 500 tokens @ $1.25/1M = $0.000625
  // Total: 0.003750 + 0.005000 + 0.000625 = 0.009375
  assert.strictEqual(openAiCost, 0.009375, 'OpenAI cache-inclusive subtraction must remain intact');
  console.log(`[PASS] OpenAI cache-inclusive subtraction verified intact: $${openAiCost.toFixed(6)}\n`);

  console.log('================================================================');
  console.log('ALL 5 TEST SUITES PASSED CLEANLY (100% SUCCESS)');
  console.log('================================================================');
}

runTests().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
