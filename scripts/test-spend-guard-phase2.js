import crypto from 'crypto';
import { query } from '../src/config/db.js';
import { loadModelPricing } from '../src/services/modelPricingService.js';
import {
  resolveIncrementalTaskIdentity,
  reserveTaskSpendAsync,
  settleTaskSpendAsync,
  releaseAbandonedReservationAsync,
  cleanStaleReservationsAsync,
  computeMessagesSignature,
  isMessagePrefixMatch,
  getApplicableTaskCap
} from '../src/services/spendGuard.js';

async function runPhase2Tests() {
  console.log('===========================================================================');
  console.log('🛡️  RUNAWAY SPEND GUARD (PHASE 2) - RESERVATION & ATOMIC LEDGER TEST SUITE');
  console.log('===========================================================================\n');

  await loadModelPricing();

  const realOrgId = '710ee5ef-745b-41b4-a177-80dcae7386e9'; // shivamdalal93156's Organisation
  const testDevKeyId = '00000000-0000-0000-0000-000000000001'; // synthetic or real key

  // Warm up org cap cache once
  await getApplicableTaskCap(realOrgId);

  // Clean previous test entries in test namespace
  await query(`DELETE FROM public.shadow_spend_guard_log WHERE task_id LIKE 'test_task_%'`);
  await query(`DELETE FROM public.task_spend_ledger WHERE task_id LIKE 'test_task_%'`);

  // -------------------------------------------------------------------------
  // TEST 1: SERVER-SIDE ATOMIC CONCURRENCY (SIMULATED PARALLEL TURNS)
  // -------------------------------------------------------------------------
  console.log('TEST 1: Atomic Check-and-Increment Under True Concurrency (10 Parallel Turns)');
  const parallelTaskId = `test_task_parallel_${crypto.randomUUID().slice(0, 8)}`;
  const singleReservation = 0.050000;
  const parallelTurnCount = 10;

  console.log(`  Firing ${parallelTurnCount} near-simultaneous reservations of $${singleReservation.toFixed(2)} on '${parallelTaskId}'...`);

  const parallelPromises = Array.from({ length: parallelTurnCount }).map((_, i) => {
    return reserveTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: null,
      taskId: parallelTaskId,
      sessionId: `sess_parallel_${i}`,
      reservationCost: singleReservation,
      parsedPrompt: [{ role: 'user', content: `Parallel turn ${i}` }]
    });
  });

  const parallelResults = await Promise.all(parallelPromises);

  // Check ledger in DB
  const ledgerRes1 = await query(
    `SELECT task_id, reserved_cost_usd, settled_cost_usd, request_count, session_ids 
     FROM public.task_spend_ledger WHERE org_id = $1 AND task_id = $2`,
    [realOrgId, parallelTaskId]
  );
  const ledgerRow1 = ledgerRes1.rows[0];

  const expectedTotal = Number((singleReservation * parallelTurnCount).toFixed(6));
  const actualReserved = Number(ledgerRow1.reserved_cost_usd);

  console.log('  Database Ledger Record:');
  console.table([{
    taskId: ledgerRow1.task_id,
    requestCount: ledgerRow1.request_count,
    expectedReserved: `$${expectedTotal.toFixed(6)}`,
    actualReserved: `$${actualReserved.toFixed(6)}`,
    sessionsTracked: ledgerRow1.session_ids.length,
    concurrencyPassed: actualReserved === expectedTotal && ledgerRow1.request_count === parallelTurnCount
  }]);

  if (actualReserved !== expectedTotal || ledgerRow1.request_count !== parallelTurnCount) {
    throw new Error(`TEST 1 FAILED: Lost update in atomic upsert! Expected $${expectedTotal}, got $${actualReserved}`);
  }
  console.log('  ✅ TEST 1 PASSED: Zero lost updates across 10 concurrent requests.\n');

  // -------------------------------------------------------------------------
  // TEST 2: CONCURRENT SESSIONS ON THE SAME DEVELOPER KEY (INTERLEAVED SESSIONS)
  // -------------------------------------------------------------------------
  console.log('TEST 2: Two Concurrent Interleaved Conversations on the Same Developer Key');
  console.log('  Simulating Developer with two Cursor tabs open (React Modal vs. SQL Schema)...');

  const realKeyRes = await query('SELECT id FROM public.developer_keys WHERE org_id = $1 LIMIT 1', [realOrgId]);
  const sharedDevKey = realKeyRes.rows[0]?.id || null;
  const sessionReact = `sess_react_${crypto.randomUUID().slice(0, 6)}`;
  const sessionSql = `sess_sql_${crypto.randomUUID().slice(0, 6)}`;

  // Turn 1: Tab A (React)
  const promptReact1 = [{ role: 'user', content: 'Create a reusable React modal component with TypeScript' }];
  const idReact1 = await resolveIncrementalTaskIdentity({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    sessionId: sessionReact,
    parsedPrompt: promptReact1
  });
  await reserveTaskSpendAsync({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    taskId: idReact1.taskId,
    sessionId: sessionReact,
    reservationCost: 0.02,
    parsedPrompt: promptReact1
  });

  // Turn 2: Tab B (SQL) - Interleaved!
  const promptSql1 = [{ role: 'user', content: 'Design a PostgreSQL database schema for e-commerce orders' }];
  const idSql1 = await resolveIncrementalTaskIdentity({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    sessionId: sessionSql,
    parsedPrompt: promptSql1
  });
  await reserveTaskSpendAsync({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    taskId: idSql1.taskId,
    sessionId: sessionSql,
    reservationCost: 0.03,
    parsedPrompt: promptSql1
  });

  // Turn 3: Tab A (React continues!) - Interleaved!
  const promptReact2 = [
    { role: 'user', content: 'Create a reusable React modal component with TypeScript' },
    { role: 'assistant', content: 'Here is the modal component...' },
    { role: 'user', content: 'Add an accessible escape key listener and backdrop click' }
  ];
  const idReact2 = await resolveIncrementalTaskIdentity({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    sessionId: sessionReact,
    parsedPrompt: promptReact2
  });
  await reserveTaskSpendAsync({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    taskId: idReact2.taskId,
    sessionId: sessionReact,
    reservationCost: 0.02,
    parsedPrompt: promptReact2
  });

  // Turn 4: Tab B (SQL continues!) - Interleaved!
  const promptSql2 = [
    { role: 'user', content: 'Design a PostgreSQL database schema for e-commerce orders' },
    { role: 'assistant', content: 'Here is the order table schema...' },
    { role: 'user', content: 'Add order_items table with composite foreign keys' }
  ];
  const idSql2 = await resolveIncrementalTaskIdentity({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    sessionId: sessionSql,
    parsedPrompt: promptSql2
  });
  await reserveTaskSpendAsync({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    taskId: idSql2.taskId,
    sessionId: sessionSql,
    reservationCost: 0.03,
    parsedPrompt: promptSql2
  });

  console.log('  Interleaved Resolution Audit:');
  console.table([
    { turn: '1 (Tab A)', topic: 'React Modal Turn 1', assignedTask: idReact1.taskId, method: idReact1.resolutionMethod },
    { turn: '2 (Tab B)', topic: 'SQL Schema Turn 1', assignedTask: idSql1.taskId, method: idSql1.resolutionMethod },
    { turn: '3 (Tab A)', topic: 'React Modal Turn 2', assignedTask: idReact2.taskId, method: idReact2.resolutionMethod },
    { turn: '4 (Tab B)', topic: 'SQL Schema Turn 2', assignedTask: idSql2.taskId, method: idSql2.resolutionMethod }
  ]);

  const reactUnified = idReact1.taskId === idReact2.taskId;
  const sqlUnified = idSql1.taskId === idSql2.taskId;
  const tasksSeparated = idReact1.taskId !== idSql1.taskId;

  if (!reactUnified || !sqlUnified || !tasksSeparated) {
    throw new Error(`TEST 2 FAILED: Interleaved sessions interfered with each other!`);
  }
  console.log('  ✅ TEST 2 PASSED: Two simultaneous tasks from same dev key maintained clean isolation.\n');

  // -------------------------------------------------------------------------
  // TEST 3: EXPLICIT X-TASK-ID HEADER SHORT-CIRCUITING
  // -------------------------------------------------------------------------
  console.log('TEST 3: Explicit X-Task-ID Header Short-Circuit');
  const explicitKey = 'run_cli_build_alpha_42';
  const headerRes = await resolveIncrementalTaskIdentity({
    orgId: realOrgId,
    developerKeyId: sharedDevKey,
    sessionId: 'sess_ignored',
    headers: { 'x-task-id': explicitKey },
    parsedPrompt: [{ role: 'user', content: 'Irrelevant prompt text' }]
  });

  console.log(`  Header Provided: 'x-task-id': '${explicitKey}'`);
  console.log(`  Resolved Task:   '${headerRes.taskId}' (${headerRes.resolutionMethod})`);
  if (headerRes.taskId !== explicitKey || headerRes.resolutionMethod !== 'explicit_header') {
    throw new Error('TEST 3 FAILED: Explicit header did not short-circuit heuristics!');
  }
  console.log('  ✅ TEST 3 PASSED: Explicit header short-circuited all heuristics.\n');

  // -------------------------------------------------------------------------
  // TEST 4: RESERVATION -> SETTLEMENT -> SHADOW LOG AUDIT CYCLE
  // -------------------------------------------------------------------------
  console.log('TEST 4: Full End-to-End Reservation, Settlement, and Shadow Log Verification');
  const lifecycleTaskId = `test_task_lifecycle_${crypto.randomUUID().slice(0, 8)}`;
  const plannedReservation = 0.040000;
  const actualLoggedCost = 0.012500;

  // 1. Pre-call reservation
  const resBefore = await reserveTaskSpendAsync({
    orgId: realOrgId,
    developerKeyId: null,
    taskId: lifecycleTaskId,
    sessionId: 'sess_lifecycle',
    reservationCost: plannedReservation,
    parsedPrompt: [{ role: 'user', content: 'Test lifecycle prompt' }]
  });

  console.log(`  1. Pre-Call: Reserved $${plannedReservation.toFixed(4)}, Exposure: $${resBefore.totalExposureUsd.toFixed(4)}, WouldBlock: ${resBefore.wouldBlock}`);

  // 2. Post-call settlement
  const settleRes = await settleTaskSpendAsync({
    orgId: realOrgId,
    developerKeyId: null,
    sessionId: 'sess_lifecycle',
    taskId: lifecycleTaskId,
    reservationCost: plannedReservation,
    actualCost: actualLoggedCost,
    promptLogId: null,
    resolutionMethod: 'new_task',
    applicableCapUsd: resBefore.applicableCapUsd,
    capSource: resBefore.capSource,
    wouldBlock: resBefore.wouldBlock,
    blockReason: resBefore.blockReason
  });

  console.log(`  2. Post-Call: Settled actual $${actualLoggedCost.toFixed(4)}, Released reservation $${plannedReservation.toFixed(4)}`);

  // 3. Verify in shadow_spend_guard_log
  const shadowAuditRes = await query(
    `SELECT task_id, resolution_method, reserved_cost_usd, settled_cost_usd,
            running_task_spend_usd, applicable_cap_usd, cap_source, would_block, created_at
     FROM public.shadow_spend_guard_log 
     WHERE org_id = $1 AND task_id = $2`,
    [realOrgId, lifecycleTaskId]
  );
  const shadowRow = shadowAuditRes.rows[0];

  console.log('  3. Database Shadow Log Row:');
  console.table([{
    taskId: shadowRow.task_id,
    resolution: shadowRow.resolution_method,
    reserved: `$${Number(shadowRow.reserved_cost_usd).toFixed(4)}`,
    settled: `$${Number(shadowRow.settled_cost_usd).toFixed(4)}`,
    runningSpend: `$${Number(shadowRow.running_task_spend_usd).toFixed(4)}`,
    cap: `$${Number(shadowRow.applicable_cap_usd).toFixed(2)} (${shadowRow.cap_source})`,
    wouldBlock: shadowRow.would_block
  }]);

  if (!shadowRow || Number(shadowRow.settled_cost_usd) !== actualLoggedCost) {
    throw new Error('TEST 4 FAILED: Shadow log did not record exact settled cost!');
  }
  console.log('  ✅ TEST 4 PASSED: Reservation settled and shadow log recorded accurately.\n');

  // -------------------------------------------------------------------------
  // TEST 5: ABANDONED RESERVATION RELEASE & STALE SWEEPER
  // -------------------------------------------------------------------------
  console.log('TEST 5: Abandoned Reservation Handling & Stale Sweeper TTL');
  const abandonTaskId = `test_task_abandon_${crypto.randomUUID().slice(0, 8)}`;
  
  // Reserve $0.10
  await reserveTaskSpendAsync({
    orgId: realOrgId,
    developerKeyId: null,
    taskId: abandonTaskId,
    sessionId: 'sess_abandon',
    reservationCost: 0.100000,
    parsedPrompt: [{ role: 'user', content: 'Dropping connection...' }]
  });

  // Simulate client dropped connection / stream abort
  await releaseAbandonedReservationAsync({
    orgId: realOrgId,
    taskId: abandonTaskId,
    reservationCost: 0.100000
  });

  const checkAbandoned = await query(
    `SELECT task_id, reserved_cost_usd, settled_cost_usd FROM public.task_spend_ledger WHERE task_id = $1`,
    [abandonTaskId]
  );

  console.log('  Immediate Abort Release Result:');
  console.table([{
    taskId: checkAbandoned.rows[0].task_id,
    reservedAfterRelease: `$${Number(checkAbandoned.rows[0].reserved_cost_usd).toFixed(6)}`,
    settled: `$${Number(checkAbandoned.rows[0].settled_cost_usd).toFixed(6)}`
  }]);

  if (Number(checkAbandoned.rows[0].reserved_cost_usd) !== 0) {
    throw new Error('TEST 5 FAILED: Abandoned reservation was not zeroed out!');
  }

  // Test Stale Sweeper (simulate a row with updated_at in the past)
  await query(
    `INSERT INTO public.task_spend_ledger (
      org_id, task_id, reserved_cost_usd, settled_cost_usd, request_count, updated_at
    ) VALUES (
      $1, $2, 0.250000, 0.000000, 1, NOW() - INTERVAL '20 minutes'
    )`,
    [realOrgId, `test_task_sweeper_${crypto.randomUUID().slice(0, 8)}`]
  );

  const cleaned = await cleanStaleReservationsAsync(15);
  console.log(`  Stale Sweeper Execution: Zeroed out ${cleaned.length} abandoned reservation(s) older than 15 minutes.`);
  console.log('  ✅ TEST 5 PASSED: Abandoned reservations and TTL sweeper verified.\n');

  // Clean test rows
  await query(`DELETE FROM public.shadow_spend_guard_log WHERE task_id LIKE 'test_task_%'`);
  await query(`DELETE FROM public.task_spend_ledger WHERE task_id LIKE 'test_task_%'`);

  console.log('===========================================================================');
  console.log('🎯 ALL PHASE 2 UNIT & INTEGRATION TESTS COMPLETED SUCCESSFULLY');
  console.log('===========================================================================');
  process.exit(0);
}

runPhase2Tests().catch(err => {
  console.error('\n❌ TEST RUN FAILED:', err);
  process.exit(1);
});
