import dotenv from 'dotenv';
import { query, pool } from '../src/config/db.js';
import { loadModelPricing } from '../src/services/modelPricingService.js';
import {
  getApplicableTaskCap,
  getComputedDefaultCap,
  invalidateOrgCapCache,
  reserveTaskSpendAsync,
  settleTaskSpendAsync
} from '../src/services/spendGuard.js';

dotenv.config();

async function runManualCapOverrideTests() {
  console.log('===========================================================================');
  console.log('🧪 MANUAL CAP OVERRIDE EMPIRICAL VERIFICATION (LIVE DATABASE)');
  console.log('===========================================================================\n');

  await loadModelPricing();
  const realOrgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';

  // Record initial state so we can restore it at the end
  const initialOrgRes = await query('SELECT manual_task_cap_usd FROM organizations WHERE id = $1', [realOrgId]);
  const initialCap = initialOrgRes.rows[0]?.manual_task_cap_usd;
  console.log(`[Setup] Initial organizations.manual_task_cap_usd in DB: ${initialCap ?? 'NULL'}`);

  try {
    // -------------------------------------------------------------------------
    // STEP 1: VERIFY BASELINE (NULL OVERRIDE -> COMPUTED/FLAT DEFAULT)
    // -------------------------------------------------------------------------
    console.log('\n--- STEP 1: Verify Baseline (No Override) ---');
    await query('UPDATE organizations SET manual_task_cap_usd = NULL WHERE id = $1', [realOrgId]);
    invalidateOrgCapCache(realOrgId);

    const baselineCap = await getApplicableTaskCap(realOrgId);
    const computedDef = await getComputedDefaultCap(realOrgId);
    console.log('Resolved Task Cap from spendGuard:');
    console.log(`  Strategy:            ${baselineCap.strategy}`);
    console.log(`  Proposed Cap USD:    $${baselineCap.proposedCapUsd.toFixed(2)}`);
    console.log(`  Is Manual Override:  ${Boolean(baselineCap.isManualOverride)}`);
    console.log(`  Computed Default:    $${computedDef.proposedCapUsd.toFixed(2)} (${computedDef.strategy})`);

    if (baselineCap.strategy !== 'flat_default' && baselineCap.strategy !== 'percentile_derived') {
      throw new Error(`Expected default strategy, got: ${baselineCap.strategy}`);
    }

    // -------------------------------------------------------------------------
    // STEP 2: SET MANUAL OVERRIDE TO $50.00 & VERIFY IMMEDIATE CACHE INVALIDATION
    // -------------------------------------------------------------------------
    console.log('\n--- STEP 2: Set Manual Override ($50.00) & Cache Invalidation ---');
    const updateRes = await query(
      'UPDATE organizations SET manual_task_cap_usd = $1 WHERE id = $2 RETURNING id, manual_task_cap_usd::numeric',
      [50.00, realOrgId]
    );
    console.log(`DB Update confirmed: manual_task_cap_usd = ${updateRes.rows[0].manual_task_cap_usd}`);

    // Invalidate cache immediately (as the PUT endpoint does)
    invalidateOrgCapCache(realOrgId);

    const overrideCap = await getApplicableTaskCap(realOrgId);
    console.log('Resolved Task Cap after $50.00 override:');
    console.log(`  Strategy:            ${overrideCap.strategy}`);
    console.log(`  Proposed Cap USD:    $${overrideCap.proposedCapUsd.toFixed(2)}`);
    console.log(`  Is Manual Override:  ${Boolean(overrideCap.isManualOverride)}`);
    console.log(`  Justification:       ${overrideCap.justification}`);

    if (overrideCap.strategy !== 'manual_override' || overrideCap.proposedCapUsd !== 50.00) {
      throw new Error(`Expected manual_override with $50.00 cap, got: ${JSON.stringify(overrideCap)}`);
    }

    // -------------------------------------------------------------------------
    // STEP 3: LIVE PROXY REQUEST UNDER $50.00 OVERRIDE (REAL LEDGER & SHADOW LOG)
    // -------------------------------------------------------------------------
    console.log('\n--- STEP 3: Execute Live Proxy Mock Under Override ($50.00) ---');
    const taskIdOverride = `test_cap_override_${Date.now()}`;
    const sessOverride = `sess_override_${Date.now()}`;

    // Reserve spend
    await reserveTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: null,
      taskId: taskIdOverride,
      sessionId: sessOverride,
      reservationCost: 0.10,
      parsedPrompt: [{ role: 'user', content: 'Autonomous task turn 1 with $50 manual cap' }]
    });

    // Settle spend ($12.50 actual cost)
    await settleTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: null,
      sessionId: sessOverride,
      taskId: taskIdOverride,
      reservationCost: 0.10,
      actualCost: 12.50,
      promptLogId: null,
      resolutionMethod: 'new_task',
      applicableCapUsd: overrideCap.proposedCapUsd,
      capSource: overrideCap.strategy,
      wouldBlock: false
    });

    // Query real DB rows from both tables
    const ledgerRowOverride = await query(
      `SELECT task_id, request_count, settled_cost_usd, reserved_cost_usd, applicable_cap_usd, cap_source, updated_at
       FROM public.task_spend_ledger WHERE task_id = $1`,
      [taskIdOverride]
    );
    const shadowRowOverride = await query(
      `SELECT task_id, settled_cost_usd, running_task_spend_usd, applicable_cap_usd, cap_source, would_block, created_at
       FROM public.shadow_spend_guard_log WHERE task_id = $1`,
      [taskIdOverride]
    );

    console.log('Real DB Rows Retrieved under $50.00 Override:');
    console.log('  [task_spend_ledger]:');
    console.table(ledgerRowOverride.rows);
    console.log('  [shadow_spend_guard_log]:');
    console.table(shadowRowOverride.rows);

    // -------------------------------------------------------------------------
    // STEP 4: CLEAR MANUAL OVERRIDE (NULL) & VERIFY FALLBACK TO SYSTEM DEFAULT
    // -------------------------------------------------------------------------
    console.log('\n--- STEP 4: Clear Manual Override (Reset to System Default) ---');
    await query('UPDATE organizations SET manual_task_cap_usd = NULL WHERE id = $1', [realOrgId]);
    invalidateOrgCapCache(realOrgId);

    const clearedCap = await getApplicableTaskCap(realOrgId);
    console.log('Resolved Task Cap after clearing override:');
    console.log(`  Strategy:            ${clearedCap.strategy}`);
    console.log(`  Proposed Cap USD:    $${clearedCap.proposedCapUsd.toFixed(2)}`);
    console.log(`  Is Manual Override:  ${Boolean(clearedCap.isManualOverride)}`);

    if (clearedCap.strategy === 'manual_override' || clearedCap.proposedCapUsd !== 25.00) {
      throw new Error(`Expected fallback to $25.00 flat_default, got: ${JSON.stringify(clearedCap)}`);
    }

    // -------------------------------------------------------------------------
    // STEP 5: LIVE PROXY REQUEST UNDER CLEARED DEFAULT ($25.00)
    // -------------------------------------------------------------------------
    console.log('\n--- STEP 5: Execute Live Proxy Mock Under Default ($25.00) ---');
    const taskIdDefault = `test_cap_default_${Date.now()}`;
    const sessDefault = `sess_default_${Date.now()}`;

    // Reserve spend
    await reserveTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: null,
      taskId: taskIdDefault,
      sessionId: sessDefault,
      reservationCost: 0.10,
      parsedPrompt: [{ role: 'user', content: 'Autonomous task turn 1 with cleared system default cap' }]
    });

    // Settle spend ($8.75 actual cost)
    await settleTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: null,
      sessionId: sessDefault,
      taskId: taskIdDefault,
      reservationCost: 0.10,
      actualCost: 8.75,
      promptLogId: null,
      resolutionMethod: 'new_task',
      applicableCapUsd: clearedCap.proposedCapUsd,
      capSource: clearedCap.strategy,
      wouldBlock: false
    });

    // Query real DB rows from both tables
    const ledgerRowDefault = await query(
      `SELECT task_id, request_count, settled_cost_usd, reserved_cost_usd, applicable_cap_usd, cap_source, updated_at
       FROM public.task_spend_ledger WHERE task_id = $1`,
      [taskIdDefault]
    );
    const shadowRowDefault = await query(
      `SELECT task_id, settled_cost_usd, running_task_spend_usd, applicable_cap_usd, cap_source, would_block, created_at
       FROM public.shadow_spend_guard_log WHERE task_id = $1`,
      [taskIdDefault]
    );

    console.log('Real DB Rows Retrieved under Cleared Default ($25.00):');
    console.log('  [task_spend_ledger]:');
    console.table(ledgerRowDefault.rows);
    console.log('  [shadow_spend_guard_log]:');
    console.table(shadowRowDefault.rows);

    // -------------------------------------------------------------------------
    // STEP 6: SIDE-BY-SIDE AUDIT PROOF
    // -------------------------------------------------------------------------
    console.log('\n===========================================================================');
    console.log('📊 SIDE-BY-SIDE PROOF: OVERRIDE ($50.00) VS SYSTEM DEFAULT ($25.00)');
    console.log('===========================================================================');
    const auditSummary = [
      {
        Condition: 'Manual Override Set',
        TaskId: taskIdOverride,
        SpendRecorded: `$${Number(ledgerRowOverride.rows[0].settled_cost_usd).toFixed(2)}`,
        ApplicableCapUsd: `$${Number(ledgerRowOverride.rows[0].applicable_cap_usd).toFixed(2)}`,
        CapSource: ledgerRowOverride.rows[0].cap_source,
        ShadowLogCap: `$${Number(shadowRowOverride.rows[0].applicable_cap_usd).toFixed(2)}`,
        ShadowLogSource: shadowRowOverride.rows[0].cap_source
      },
      {
        Condition: 'Override Cleared (Default)',
        TaskId: taskIdDefault,
        SpendRecorded: `$${Number(ledgerRowDefault.rows[0].settled_cost_usd).toFixed(2)}`,
        ApplicableCapUsd: `$${Number(ledgerRowDefault.rows[0].applicable_cap_usd).toFixed(2)}`,
        CapSource: ledgerRowDefault.rows[0].cap_source,
        ShadowLogCap: `$${Number(shadowRowDefault.rows[0].applicable_cap_usd).toFixed(2)}`,
        ShadowLogSource: shadowRowDefault.rows[0].cap_source
      }
    ];
    console.table(auditSummary);

    // Clean up test rows
    await query(`DELETE FROM public.shadow_spend_guard_log WHERE task_id IN ($1, $2)`, [taskIdOverride, taskIdDefault]);
    await query(`DELETE FROM public.task_spend_ledger WHERE task_id IN ($1, $2)`, [taskIdOverride, taskIdDefault]);
    console.log('\n[Cleanup] Test ledger & shadow rows safely pruned.');

    console.log('\n✅ ALL VERIFICATION CHECKS PASSED WITH REAL DB VALUES.');
  } finally {
    // Restore original org setting
    await query('UPDATE organizations SET manual_task_cap_usd = $1 WHERE id = $2', [initialCap ?? null, realOrgId]);
    invalidateOrgCapCache(realOrgId);
    console.log(`[Teardown] Restored organizations.manual_task_cap_usd to ${initialCap ?? 'NULL'}`);
    await pool.end();
  }
}

runManualCapOverrideTests().catch(err => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
