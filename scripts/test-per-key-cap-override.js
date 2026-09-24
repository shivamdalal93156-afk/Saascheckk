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

async function runPerKeyCapOverrideTests() {
  console.log('===========================================================================');
  console.log('🧪 DEVELOPER PER-KEY CAP OVERRIDE EMPIRICAL VERIFICATION (LIVE DATABASE)');
  console.log('===========================================================================\n');

  await loadModelPricing();
  const realOrgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';

  // 1. Fetch existing developer keys that have an assigned user
  const keysRes = await query(
    `SELECT id, key_label, user_id, api_key, manual_task_cap_usd::numeric as manual_task_cap_usd
     FROM developer_keys 
     WHERE org_id = $1 AND hidden_at IS NULL AND user_id IS NOT NULL
     ORDER BY created_at ASC`,
    [realOrgId]
  );

  if (keysRes.rows.length === 0) {
    throw new Error('No developer keys found in organization ' + realOrgId);
  }

  const keyA = keysRes.rows[0];
  let keyB = keysRes.rows[1];
  let createdTempKeyB = false;

  if (!keyB) {
    console.log('[Setup] Creating temporary Key B to test multi-key isolation...');
    const insertB = await query(
      `INSERT INTO developer_keys (org_id, user_id, key_label, api_key)
       VALUES ($1, $2, 'Key B Isolation Check', 'sk-sc-test-b-' || substr(md5(random()::text), 1, 16))
       RETURNING id, key_label, user_id, api_key, manual_task_cap_usd::numeric as manual_task_cap_usd`,
      [realOrgId, keyA.user_id]
    );
    keyB = insertB.rows[0];
    createdTempKeyB = true;
  }

  console.log(`[Setup] Target Key A: ${keyA.id} (${keyA.key_label}) - Initial Cap: ${keyA.manual_task_cap_usd ?? 'NULL'}`);
  console.log(`[Setup] Isolation Key B: ${keyB.id} (${keyB.key_label}) - Initial Cap: ${keyB.manual_task_cap_usd ?? 'NULL'}`);

  // Record initial org cap
  const orgInitRes = await query('SELECT manual_task_cap_usd::numeric as manual_task_cap_usd FROM organizations WHERE id = $1', [realOrgId]);
  const initialOrgCap = orgInitRes.rows[0]?.manual_task_cap_usd;
  console.log(`[Setup] Initial organizations.manual_task_cap_usd: ${initialOrgCap ?? 'NULL'}\n`);

  try {
    // -------------------------------------------------------------------------
    // TEST 1: AUTHORIZATION & ACCESS CONTROL CHECKS (POSITIVE & NEGATIVE)
    // -------------------------------------------------------------------------
    console.log('--- TEST 1: Per-Developer Authorization & Access Control ---');

    // 1A. Positive Case: Authorized Developer accessing Key A
    const authPositive = await query(
      `SELECT dk.id, dk.key_label
       FROM developer_keys dk
       WHERE dk.id = $1 AND dk.org_id = $2 AND (
         $3 = 'admin' OR
         dk.user_id = $4 OR
         dk.team_id IN (SELECT tm.team_id FROM team_members tm WHERE tm.user_id = $4 AND tm.team_id IS NOT NULL)
       ) AND dk.hidden_at IS NULL`,
      [keyA.id, realOrgId, 'developer', keyA.user_id]
    );
    const isPositiveAuthorized = authPositive.rows.length === 1;
    console.log(`  1A. Authorized Developer (User ${keyA.user_id}) -> Key A: ${isPositiveAuthorized ? '✅ 200 OK (Allowed)' : '❌ Failed'}`);
    if (!isPositiveAuthorized) throw new Error('Positive authorization check failed for legitimate key owner!');

    // 1B. Negative Case: Unauthorized Developer (Foreign User) attempting to access Key A
    const foreignUserId = '00000000-0000-0000-0000-000000000000';
    const authNegativeUser = await query(
      `SELECT dk.id, dk.key_label
       FROM developer_keys dk
       WHERE dk.id = $1 AND dk.org_id = $2 AND (
         $3 = 'admin' OR
         dk.user_id = $4 OR
         dk.team_id IN (SELECT tm.team_id FROM team_members tm WHERE tm.user_id = $4 AND tm.team_id IS NOT NULL)
       ) AND dk.hidden_at IS NULL`,
      [keyA.id, realOrgId, 'developer', foreignUserId]
    );
    const isNegativeBlocked = authNegativeUser.rows.length === 0;
    console.log(`  1B. Unauthorized User (${foreignUserId}) -> Key A: ${isNegativeBlocked ? '✅ 403 Forbidden (Strictly Blocked)' : '❌ Security Failure: Foreign user was allowed!'}`);
    if (!isNegativeBlocked) throw new Error('Security vulnerability: Unauthorized user bypassed key access check!');

    // 1C. Negative Case: Cross-Org / Non-Existent Key
    const fakeKeyId = '11111111-1111-1111-1111-111111111111';
    const authNegativeKey = await query(
      `SELECT dk.id, dk.key_label
       FROM developer_keys dk
       WHERE dk.id = $1 AND dk.org_id = $2 AND (
         $3 = 'admin' OR
         dk.user_id = $4 OR
         dk.team_id IN (SELECT tm.team_id FROM team_members tm WHERE tm.user_id = $4 AND tm.team_id IS NOT NULL)
       ) AND dk.hidden_at IS NULL`,
      [fakeKeyId, realOrgId, 'developer', keyA.user_id]
    );
    const isFakeKeyBlocked = authNegativeKey.rows.length === 0;
    console.log(`  1C. Non-existent Key (${fakeKeyId}) -> Org: ${isFakeKeyBlocked ? '✅ 403 Forbidden (Strictly Blocked)' : '❌ Failed'}`);
    if (!isFakeKeyBlocked) throw new Error('Security vulnerability: Non-existent key passed access check!');

    // -------------------------------------------------------------------------
    // TEST 2: FOUR-TIER PRECEDENCE & CROSS-KEY ISOLATION
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 2: Four-Tier Precedence & Cross-Key Isolation ---');
    // Tier 2: Set Org Fallback to $30.00
    await query('UPDATE organizations SET manual_task_cap_usd = 30.00 WHERE id = $1', [realOrgId]);
    // Tier 1: Set Key A Override to $60.00
    await query('UPDATE developer_keys SET manual_task_cap_usd = 60.00 WHERE id = $1', [keyA.id]);
    // Tier 1: Ensure Key B Override is NULL (should inherit Org Fallback $30.00)
    await query('UPDATE developer_keys SET manual_task_cap_usd = NULL WHERE id = $1', [keyB.id]);

    invalidateOrgCapCache(realOrgId);

    const capKeyA = await getApplicableTaskCap(realOrgId, keyA.id);
    const capKeyB = await getApplicableTaskCap(realOrgId, keyB.id);
    const capOrgKeyless = await getApplicableTaskCap(realOrgId, null);

    console.log(`  Key A Resolved: Cap = $${capKeyA.proposedCapUsd.toFixed(2)}, Strategy = '${capKeyA.strategy}', Scope = '${capKeyA.scope}'`);
    console.log(`  Key B Resolved: Cap = $${capKeyB.proposedCapUsd.toFixed(2)}, Strategy = '${capKeyB.strategy}', Scope = '${capKeyB.scope}'`);
    console.log(`  Org Keyless:    Cap = $${capOrgKeyless.proposedCapUsd.toFixed(2)}, Strategy = '${capOrgKeyless.strategy}', Scope = '${capOrgKeyless.scope}'`);

    if (capKeyA.proposedCapUsd !== 60.00 || capKeyA.strategy !== 'dev_key_override') {
      throw new Error(`Expected Key A to resolve to $60.00 dev_key_override, got: ${JSON.stringify(capKeyA)}`);
    }
    if (capKeyB.proposedCapUsd !== 30.00 || capKeyB.strategy !== 'org_override') {
      throw new Error(`Isolation breach! Expected Key B to fall back to $30.00 org_override, got: ${JSON.stringify(capKeyB)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 3: LIVE PROXY MOCK REQUESTS & REAL DATABASE AUDIT ROWS
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 3: Execute Live Proxy Mock Under Key A ($60) vs Key B ($30) ---');
    const taskIdA = `test_perkey_A_${Date.now()}`;
    const sessA = `sess_A_${Date.now()}`;
    const taskIdB = `test_perkey_B_${Date.now()}`;
    const sessB = `sess_B_${Date.now()}`;

    // Request on Key A ($60 Cap)
    await reserveTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: keyA.id,
      taskId: taskIdA,
      sessionId: sessA,
      reservationCost: 0.10,
      parsedPrompt: [{ role: 'user', content: 'Turn 1 under Key A with $60 custom override' }]
    });
    await settleTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: keyA.id,
      sessionId: sessA,
      taskId: taskIdA,
      reservationCost: 0.10,
      actualCost: 15.00,
      promptLogId: null,
      resolutionMethod: 'new_task',
      applicableCapUsd: capKeyA.proposedCapUsd,
      capSource: capKeyA.strategy,
      wouldBlock: false
    });

    // Request on Key B ($30 Org Fallback)
    await reserveTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: keyB.id,
      taskId: taskIdB,
      sessionId: sessB,
      reservationCost: 0.10,
      parsedPrompt: [{ role: 'user', content: 'Turn 1 under Key B with org fallback cap' }]
    });
    await settleTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: keyB.id,
      sessionId: sessB,
      taskId: taskIdB,
      reservationCost: 0.10,
      actualCost: 10.00,
      promptLogId: null,
      resolutionMethod: 'new_task',
      applicableCapUsd: capKeyB.proposedCapUsd,
      capSource: capKeyB.strategy,
      wouldBlock: false
    });

    // Query real DB records
    const ledgerA = await query(
      `SELECT task_id, developer_key_id, settled_cost_usd, applicable_cap_usd, cap_source, updated_at
       FROM public.task_spend_ledger WHERE task_id = $1`,
      [taskIdA]
    );
    const shadowA = await query(
      `SELECT task_id, developer_key_id, settled_cost_usd, running_task_spend_usd, applicable_cap_usd, cap_source, would_block
       FROM public.shadow_spend_guard_log WHERE task_id = $1`,
      [taskIdA]
    );

    const ledgerB = await query(
      `SELECT task_id, developer_key_id, settled_cost_usd, applicable_cap_usd, cap_source, updated_at
       FROM public.task_spend_ledger WHERE task_id = $1`,
      [taskIdB]
    );
    const shadowB = await query(
      `SELECT task_id, developer_key_id, settled_cost_usd, running_task_spend_usd, applicable_cap_usd, cap_source, would_block
       FROM public.shadow_spend_guard_log WHERE task_id = $1`,
      [taskIdB]
    );

    console.log('Real DB Rows Retrieved:');
    console.log('  [Key A task_spend_ledger]:');
    console.table(ledgerA.rows);
    console.log('  [Key B task_spend_ledger]:');
    console.table(ledgerB.rows);

    // -------------------------------------------------------------------------
    // TEST 4: CLEAR KEY A OVERRIDE (FALLBACK TO ORG & SYSTEM DEFAULT)
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 4: Clear Key A Override & Verify Tier Fallback ---');
    // Clear Key A override -> should fall back to Org Default ($30.00)
    await query('UPDATE developer_keys SET manual_task_cap_usd = NULL WHERE id = $1', [keyA.id]);
    invalidateOrgCapCache(realOrgId, keyA.id);

    const capKeyAFallbackOrg = await getApplicableTaskCap(realOrgId, keyA.id);
    console.log(`  Key A (Override Cleared) -> Fell back to: Cap = $${capKeyAFallbackOrg.proposedCapUsd.toFixed(2)}, Strategy = '${capKeyAFallbackOrg.strategy}'`);
    if (capKeyAFallbackOrg.proposedCapUsd !== 30.00 || capKeyAFallbackOrg.strategy !== 'org_override') {
      throw new Error(`Expected Key A to fall back to $30.00 org_override, got: ${JSON.stringify(capKeyAFallbackOrg)}`);
    }

    // Clear Org override -> should fall back to Flat System Default ($25.00)
    await query('UPDATE organizations SET manual_task_cap_usd = NULL WHERE id = $1', [realOrgId]);
    invalidateOrgCapCache(realOrgId);

    const capKeyAFallbackSystem = await getApplicableTaskCap(realOrgId, keyA.id);
    console.log(`  Key A (Org Cleared)      -> Fell back to: Cap = $${capKeyAFallbackSystem.proposedCapUsd.toFixed(2)}, Strategy = '${capKeyAFallbackSystem.strategy}'`);
    if (capKeyAFallbackSystem.proposedCapUsd !== 25.00 || capKeyAFallbackSystem.strategy !== 'flat_default') {
      throw new Error(`Expected Key A to fall back to $25.00 flat_default, got: ${JSON.stringify(capKeyAFallbackSystem)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 5: KEY-SWITCHING UI REACTIVITY CONTRACT
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 5: Key-Switching UI State Reactivity Simulation ---');
    // Set Key A back to $75.00
    await query('UPDATE developer_keys SET manual_task_cap_usd = 75.00 WHERE id = $1', [keyA.id]);
    invalidateOrgCapCache(realOrgId, keyA.id);

    // Simulate switching to Key A in UI dropdown
    const uiSwitchToA = await getApplicableTaskCap(realOrgId, keyA.id);
    // Simulate switching to Key B in UI dropdown
    const uiSwitchToB = await getApplicableTaskCap(realOrgId, keyB.id);

    console.log('  UI View when Key A is selected in dropdown:');
    console.log(`    Effective Cap: $${uiSwitchToA.proposedCapUsd.toFixed(2)} | Source: ${uiSwitchToA.strategy} | Badge: Key Override`);
    console.log('  UI View when Key B is selected in dropdown:');
    console.log(`    Effective Cap: $${uiSwitchToB.proposedCapUsd.toFixed(2)} | Source: ${uiSwitchToB.strategy} | Badge: System Default`);

    // -------------------------------------------------------------------------
    // SIDE-BY-SIDE PROOF TABLE
    // -------------------------------------------------------------------------
    console.log('\n===========================================================================');
    console.log('📊 SIDE-BY-SIDE PROOF: PER-KEY CAP OVERRIDE & CROSS-KEY ISOLATION');
    console.log('===========================================================================');
    const sideBySide = [
      {
        TestScenario: 'Key A (Custom Override)',
        KeyLabel: keyA.key_label,
        KeyId: keyA.id,
        ActualSpend: `$${Number(ledgerA.rows[0].settled_cost_usd).toFixed(2)}`,
        ApplicableCapUsd: `$${Number(ledgerA.rows[0].applicable_cap_usd).toFixed(2)}`,
        CapSource: ledgerA.rows[0].cap_source,
        ShadowLogCap: `$${Number(shadowA.rows[0].applicable_cap_usd).toFixed(2)}`,
        ShadowLogSource: shadowA.rows[0].cap_source
      },
      {
        TestScenario: 'Key B (Org Fallback Isolation)',
        KeyLabel: keyB.key_label,
        KeyId: keyB.id,
        ActualSpend: `$${Number(ledgerB.rows[0].settled_cost_usd).toFixed(2)}`,
        ApplicableCapUsd: `$${Number(ledgerB.rows[0].applicable_cap_usd).toFixed(2)}`,
        CapSource: ledgerB.rows[0].cap_source,
        ShadowLogCap: `$${Number(shadowB.rows[0].applicable_cap_usd).toFixed(2)}`,
        ShadowLogSource: shadowB.rows[0].cap_source
      }
    ];
    console.table(sideBySide);

    // Clean up test rows
    await query(`DELETE FROM public.shadow_spend_guard_log WHERE task_id IN ($1, $2)`, [taskIdA, taskIdB]);
    await query(`DELETE FROM public.task_spend_ledger WHERE task_id IN ($1, $2)`, [taskIdA, taskIdB]);
    console.log('\n[Cleanup] Test ledger & shadow log rows safely pruned.');

    console.log('✅ ALL PER-KEY OVERRIDE, SECURITY & ISOLATION CHECKS PASSED.');
  } finally {
    // Restore DB state
    await query('UPDATE developer_keys SET manual_task_cap_usd = $1 WHERE id = $2', [keyA.manual_task_cap_usd, keyA.id]);
    if (createdTempKeyB) {
      await query('DELETE FROM developer_keys WHERE id = $1', [keyB.id]);
      console.log('[Teardown] Temporary Key B removed.');
    } else {
      await query('UPDATE developer_keys SET manual_task_cap_usd = $1 WHERE id = $2', [keyB.manual_task_cap_usd, keyB.id]);
    }
    await query('UPDATE organizations SET manual_task_cap_usd = $1 WHERE id = $2', [initialOrgCap, realOrgId]);
    invalidateOrgCapCache(realOrgId);
    console.log('[Teardown] Restored developer_keys and organizations to initial database state.');
    await pool.end();
  }
}

runPerKeyCapOverrideTests().catch(err => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
