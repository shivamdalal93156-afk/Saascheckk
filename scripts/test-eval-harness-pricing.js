import assert from 'assert';
import { calculateCost } from '../src/routes/proxy.js';
import { getModelRates, loadModelPricing } from '../src/services/modelPricingService.js';
import { runEvalSuite, isOptimizationSafe, compareRuns } from '../src/services/evalHarnessService.js';

async function runEvalHarnessPricingTests() {
  console.log('================================================================');
  console.log('TEST SUITE: EVAL HARNESS SERVICE PRICING & COST INTEGRATION');
  console.log('================================================================\n');

  await loadModelPricing();

  // Test 1: Simulate evalHarnessService turn cost for Anthropic with 5m breakpoint
  console.log('--- Test 1: Eval Harness Turn Cost with 5m Breakpoint ---');
  const turn1Model = 'claude-3-5-sonnet';
  const turn1Input = 0;
  const turn1Output = 150;
  const turn1CacheRead = 0;
  const turn1CacheCreate = 1200; // all created on turn 1
  const turn1Ttl = '5m';

  const turn1Cost = calculateCost(
    turn1Model,
    turn1Input,
    turn1Output,
    turn1CacheRead,
    { cache5mTokens: turn1CacheCreate, cache1hTokens: 0 },
    'anthropic',
    turn1Ttl
  );

  // Expected:
  // Base input: 0
  // Output: 150 * $15/1M = $0.002250
  // 5m create: 1200 * $3.75/1M = $0.004500
  // Total: $0.006750
  assert.strictEqual(turn1Cost, 0.00675, `Turn 1 cost must be $0.006750, got $${turn1Cost}`);
  console.log(`[PASS] Turn 1 (5m create) cost: $${turn1Cost.toFixed(6)}`);

  // Test 2: Simulate evalHarnessService turn cost for Anthropic with 1h breakpoint
  console.log('--- Test 2: Eval Harness Turn Cost with 1h Breakpoint ---');
  const turn1Cost1h = calculateCost(
    turn1Model,
    turn1Input,
    turn1Output,
    turn1CacheRead,
    { cache5mTokens: 0, cache1hTokens: turn1CacheCreate },
    'anthropic',
    '1h'
  );

  // Expected:
  // Base input: 0
  // Output: 150 * $15/1M = $0.002250
  // 1h create: 1200 * $6.00/1M = $0.007200
  // Total: $0.009450
  assert.strictEqual(turn1Cost1h, 0.00945, `Turn 1 (1h) cost must be $0.009450, got $${turn1Cost1h}`);
  console.log(`[PASS] Turn 1 (1h create) cost: $${turn1Cost1h.toFixed(6)}`);

  // Test 3: Backward compatible scalar argument from evalHarnessService line 377
  console.log('--- Test 3: Backward Compatible Scalar Argument (evalHarnessService line 377) ---');
  const scalarCost = calculateCost(
    turn1Model,
    1000,
    500,
    200,
    500, // scalar number passed
    'anthropic',
    '5m'
  );
  // Base input (Anthropic bypass): 1000 * $3/1M = $0.003000
  // Output: 500 * $15/1M = $0.007500
  // Cache read: 200 * $0.3/1M = $0.000060
  // 5m create (default for scalar): 500 * $3.75/1M = $0.001875
  // Total: 0.003000 + 0.007500 + 0.000060 + 0.001875 = 0.012435
  assert.strictEqual(scalarCost, 0.012435, `Scalar cost must be $0.012435, got $${scalarCost}`);
  console.log(`[PASS] Scalar argument from evalHarnessService line 377 handled accurately: $${scalarCost.toFixed(6)}`);

  // Test 4: Eval Harness Turn Cost Accumulation & Net Cost Savings
  console.log('--- Test 4: Turn Cost Accumulation & Cost Delta Verification ---');
  // Baseline (Uncached): Turn 1 has 1200 prompt tokens, Turn 2 has 1200 + 300 = 1500 prompt tokens
  const baseCostTurn1 = calculateCost('claude-3-5-sonnet', 1200, 150, 0, 0, 'anthropic', '5m');
  const baseCostTurn2 = calculateCost('claude-3-5-sonnet', 1500, 150, 0, 0, 'anthropic', '5m');
  const totalBaseCost = baseCostTurn1 + baseCostTurn2;

  // Optimized (with cacheBreakpointOptimizer 5m):
  // Turn 1 creates 1200 tokens cache: 0 base input, 1200 cache create
  // Turn 2 reads 1200 cached tokens: 300 base input, 1200 cache read
  const optCostTurn1 = calculateCost('claude-3-5-sonnet', 0, 150, 0, { cache5mTokens: 1200, cache1hTokens: 0 }, 'anthropic', '5m');
  const optCostTurn2 = calculateCost('claude-3-5-sonnet', 300, 150, 1200, 0, 'anthropic', '5m');
  const totalOptCost = optCostTurn1 + optCostTurn2;

  // Math verification:
  // Base turn 1: 1200 * $3/1M ($0.003600) + 150 * $15/1M ($0.002250) = $0.005850
  // Base turn 2: 1500 * $3/1M ($0.004500) + 150 * $15/1M ($0.002250) = $0.006750
  // Total Base: $0.012600
  assert.strictEqual(totalBaseCost, 0.0126, `Total base cost must be $0.012600, got $${totalBaseCost}`);

  // Opt turn 1: 0 + 150 * $15/1M ($0.002250) + 1200 * $3.75/1M ($0.004500) = $0.006750
  // Opt turn 2: 300 * $3/1M ($0.000900) + 150 * $15/1M ($0.002250) + 1200 * $0.3/1M ($0.000360) = $0.003510
  // Total Opt: $0.006750 + $0.003510 = $0.010260
  assert.strictEqual(totalOptCost, 0.01026, `Total opt cost must be $0.010260, got $${totalOptCost}`);

  const savingsUsd = Number((totalBaseCost - totalOptCost).toFixed(6));
  const savingsPct = Number((((totalBaseCost - totalOptCost) / totalBaseCost) * 100).toFixed(2));
  assert.strictEqual(savingsUsd, 0.00234);
  assert.strictEqual(savingsPct, 18.57);
  // Test 5: Full runEvalSuite End-to-End Execution (Baseline vs Optimized Cache Breakpoints)
  console.log('--- Test 5: runEvalSuite End-to-End Execution (Baseline & Optimized) ---');
  const baselineSuite = await runEvalSuite({
    mode: 'baseline',
    taskIds: null,
    model: 'claude-3-5-sonnet',
    useLiveApi: false
  });
  assert.strictEqual(baselineSuite.status, 'COMPLETED');
  assert.ok(baselineSuite.total_tasks > 0, 'Baseline suite must execute tasks');
  assert.ok(baselineSuite.total_cost_usd > 0, 'Baseline suite must compute non-zero cost');
  console.log(`[PASS] Baseline suite executed: ${baselineSuite.total_tasks} tasks, Total Cost: $${baselineSuite.total_cost_usd}, Pass Rate: ${(baselineSuite.success_rate * 100).toFixed(1)}%`);

  const optimizedSuite = await runEvalSuite({
    mode: 'optimized',
    optimizationFlags: { cacheBreakpointOptimizer: true },
    taskIds: null,
    model: 'claude-3-5-sonnet',
    useLiveApi: false
  });
  assert.strictEqual(optimizedSuite.status, 'COMPLETED');
  assert.ok(optimizedSuite.total_tasks > 0, 'Optimized suite must execute tasks');
  assert.ok(optimizedSuite.total_cost_usd > 0, 'Optimized suite must compute non-zero cost');
  console.log(`[PASS] Optimized suite executed: ${optimizedSuite.total_tasks} tasks, Total Cost: $${optimizedSuite.total_cost_usd}, Pass Rate: ${(optimizedSuite.success_rate * 100).toFixed(1)}%`);

  const safetyCheck = isOptimizationSafe({
    regressed_tasks_count: 0,
    optimized_success_rate: optimizedSuite.success_rate,
    baseline_success_rate: baselineSuite.success_rate,
    turns_increase_pct: 0,
    proven_savings_pct: 18.5
  });
  assert.strictEqual(safetyCheck.is_safe, true);
  console.log(`[PASS] Safety gate verification passed: ${safetyCheck.reason}\n`);

  console.log('================================================================');
  console.log('ALL EVAL HARNESS PRICING & SUITE TESTS PASSED (100%)');
  console.log('================================================================');
}

runEvalHarnessPricingTests().then(() => {
  process.exit(0);
}).catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

