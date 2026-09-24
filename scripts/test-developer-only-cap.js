import dotenv from 'dotenv';
dotenv.config();

import { query } from '../src/config/db.js';
import {
  getApplicableTaskCap,
  invalidateOrgCapCache,
  getComputedDefaultCap,
  CONSERVATIVE_FLAT_FALLBACK_CAP_USD
} from '../src/services/spendGuard.js';
import fs from 'fs';
import path from 'path';

async function runVerification() {
  console.log('================================================================');
  console.log('🧪 VERIFYING DEVELOPER-ONLY TASK SPEND CAP (NO ADMIN / ORG TIER)');
  console.log('================================================================\n');

  const targetOrgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';
  const keyAId = '44f0be25-d763-4ef8-ba90-ca27960eb5b2'; // Developer Key 1
  const keyBId = 'b7e567d2-ce8b-443b-a28c-33bcf7b0e3f4'; // kimi final test

  const orgRes = await query('SELECT id, name, manual_task_cap_usd FROM organizations WHERE id = $1', [targetOrgId]);
  if (orgRes.rows.length === 0) {
    console.error('❌ Org not found:', targetOrgId);
    process.exit(1);
  }
  console.log(`[Target Org] ID: ${targetOrgId}, Name: "${orgRes.rows[0].name}"`);

  const keyARes = await query('SELECT id, key_label, user_id, manual_task_cap_usd FROM developer_keys WHERE id = $1', [keyAId]);
  const keyBRes = await query('SELECT id, key_label, user_id, manual_task_cap_usd FROM developer_keys WHERE id = $1', [keyBId]);
  const keyA = keyARes.rows[0];
  const keyB = keyBRes.rows[0];

  console.log(`[Key A] ID: ${keyA.id}, Label: "${keyA.key_label}", Current Cap: ${keyA.manual_task_cap_usd}`);
  console.log(`[Key B] ID: ${keyB.id}, Label: "${keyB.key_label}", Current Cap: ${keyB.manual_task_cap_usd}`);

  // -------------------------------------------------------------------------
  // TEST 1: Confirm UI Removal in BudgetAlertsTab.jsx & Route Cleanup in orgs.js
  // -------------------------------------------------------------------------
  console.log('\n----------------------------------------------------------------');
  console.log('TEST 1: Confirm Admin UI & Endpoints are Completely Removed');
  console.log('----------------------------------------------------------------');
  const budgetTabPath = path.resolve('frontend/src/BudgetAlertsTab.jsx');
  const budgetTabSrc = fs.readFileSync(budgetTabPath, 'utf8');

  const hasTaskCapCard = budgetTabSrc.includes('Runaway Spend Guard — Task Cap Override');
  const hasTaskCapFetch = budgetTabSrc.includes('/api/org-settings/task-spend-cap');
  const hasTaskCapState = budgetTabSrc.includes('inputTaskCap');

  if (!hasTaskCapCard && !hasTaskCapFetch && !hasTaskCapState) {
    console.log('✅ PASS: BudgetAlertsTab.jsx has zero occurrences of task spend cap UI, state, or endpoints.');
  } else {
    console.error('❌ FAIL: Found leftover task cap code in BudgetAlertsTab.jsx:', {
      hasTaskCapCard,
      hasTaskCapFetch,
      hasTaskCapState
    });
    process.exit(1);
  }

  const orgsRoutePath = path.resolve('src/routes/orgs.js');
  const orgsRouteSrc = fs.readFileSync(orgsRoutePath, 'utf8');
  const hasAdminEndpoint = orgsRouteSrc.includes('/org-settings/task-spend-cap');
  const hasSpendGuardImport = orgsRouteSrc.includes('spendGuard.js');

  if (!hasAdminEndpoint && !hasSpendGuardImport) {
    console.log('✅ PASS: src/routes/orgs.js has zero admin task-spend-cap endpoints or spendGuard imports.');
  } else {
    console.error('❌ FAIL: src/routes/orgs.js still contains admin task-spend-cap endpoints or imports.');
    process.exit(1);
  }

  // -------------------------------------------------------------------------
  // TEST 2: Three-Tier Precedence Proof: Key B Fallthrough (Org Cap Ignored)
  // Even if organizations.manual_task_cap_usd has a value in DB, spendGuard MUST IGNORE IT
  // -------------------------------------------------------------------------
  console.log('\n----------------------------------------------------------------');
  console.log('TEST 2: Three-Tier Precedence Proof: Key B Fallthrough (Org Cap Ignored)');
  console.log('----------------------------------------------------------------');

  // Set dormant org cap to $35.00 in DB
  await query('UPDATE organizations SET manual_task_cap_usd = 35.00 WHERE id = $1', [targetOrgId]);
  // Set Key A to $60.00 override
  await query('UPDATE developer_keys SET manual_task_cap_usd = 60.00 WHERE id = $1', [keyA.id]);
  // Ensure Key B has NO override (NULL)
  await query('UPDATE developer_keys SET manual_task_cap_usd = NULL WHERE id = $1', [keyB.id]);

  invalidateOrgCapCache(targetOrgId, keyA.id);
  invalidateOrgCapCache(targetOrgId, keyB.id);
  invalidateOrgCapCache(targetOrgId);

  // Evaluate Key A
  const capInfoKeyA = await getApplicableTaskCap(targetOrgId, keyA.id);
  console.log('[Key A Evaluation Result]:', JSON.stringify(capInfoKeyA, null, 2));

  if (capInfoKeyA.strategy === 'dev_key_override' && capInfoKeyA.proposedCapUsd === 60.00 && capInfoKeyA.scope === 'developer_key') {
    console.log('✅ PASS: Key A resolves to Tier 1 dev_key_override ($60.00).');
  } else {
    console.error('❌ FAIL: Key A did not resolve to dev_key_override ($60.00).');
    process.exit(1);
  }

  // Evaluate Key B (MUST NOT resolve to org_override or $35.00!)
  const capInfoKeyB = await getApplicableTaskCap(targetOrgId, keyB.id);
  console.log('[Key B Evaluation Result]:', JSON.stringify(capInfoKeyB, null, 2));

  if (capInfoKeyB.strategy === 'org_override' || capInfoKeyB.proposedCapUsd === 35.00 || capInfoKeyB.scope === 'organization') {
    console.error('❌ CRITICAL FAIL: Key B used defunct org_override ($35.00)! Org tier was NOT eliminated!');
    process.exit(1);
  }

  if (['percentile_derived', 'flat_default'].includes(capInfoKeyB.strategy)) {
    console.log(`✅ PASS: Key B correctly skipped dormant org cap ($35.00) and resolved directly to ${capInfoKeyB.strategy} ($${capInfoKeyB.proposedCapUsd.toFixed(2)}). Org tier is completely eliminated.`);
  } else {
    console.error('❌ FAIL: Unexpected Key B resolution:', capInfoKeyB);
    process.exit(1);
  }

  // -------------------------------------------------------------------------
  // TEST 3: Clearing Key A Override -> Falls directly to System Default (Zero Org Influence)
  // -------------------------------------------------------------------------
  console.log('\n----------------------------------------------------------------');
  console.log('TEST 3: Clearing Key A Override -> Falls directly to System Default');
  console.log('----------------------------------------------------------------');
  await query('UPDATE developer_keys SET manual_task_cap_usd = NULL WHERE id = $1', [keyA.id]);
  invalidateOrgCapCache(targetOrgId, keyA.id);

  const capInfoKeyACleared = await getApplicableTaskCap(targetOrgId, keyA.id);
  console.log('[Key A Cleared Evaluation Result]:', JSON.stringify(capInfoKeyACleared, null, 2));

  if (capInfoKeyACleared.strategy === 'org_override' || capInfoKeyACleared.proposedCapUsd === 35.00) {
    console.error('❌ CRITICAL FAIL: Cleared Key A fell back to org_override! Org tier still active!');
    process.exit(1);
  }

  if (['percentile_derived', 'flat_default'].includes(capInfoKeyACleared.strategy)) {
    console.log(`✅ PASS: Cleared Key A resolved to ${capInfoKeyACleared.strategy} ($${capInfoKeyACleared.proposedCapUsd.toFixed(2)}), zero org influence.`);
  } else {
    console.error('❌ FAIL: Unexpected Cleared Key A resolution:', capInfoKeyACleared);
    process.exit(1);
  }

  // Restore Key A to $60.00 to keep developer key verified
  await query('UPDATE developer_keys SET manual_task_cap_usd = 60.00 WHERE id = $1', [keyA.id]);
  invalidateOrgCapCache(targetOrgId, keyA.id);
  const capInfoKeyARestored = await getApplicableTaskCap(targetOrgId, keyA.id);
  if (capInfoKeyARestored.strategy === 'dev_key_override' && capInfoKeyARestored.proposedCapUsd === 60.00) {
    console.log('✅ PASS: Key A re-set to $60.00 dev_key_override verified.');
  }

  // -------------------------------------------------------------------------
  // TEST 4: Developer Portal UI & Component Contract
  // -------------------------------------------------------------------------
  console.log('\n----------------------------------------------------------------');
  console.log('TEST 4: Developer Portal UI Contract Verification');
  console.log('----------------------------------------------------------------');
  const devPortalPath = path.resolve('frontend/src/DeveloperPortal.jsx');
  const devPortalSrc = fs.readFileSync(devPortalPath, 'utf8');

  const hasDevCard = devPortalSrc.includes('Runaway Task Spend Guard');
  const hasPerKeyEndpoint = devPortalSrc.includes('/api/developer/task-spend-cap');
  const hasOrgOverrideInBadge = devPortalSrc.includes('Organization Default');

  if (hasDevCard && hasPerKeyEndpoint && !hasOrgOverrideInBadge) {
    console.log('✅ PASS: DeveloperPortal.jsx has the Runaway Task Spend Guard card with per-key endpoint and no defunct org badge.');
  } else {
    console.error('❌ FAIL: DeveloperPortal.jsx contract check failed:', {
      hasDevCard,
      hasPerKeyEndpoint,
      hasOrgOverrideInBadge
    });
    process.exit(1);
  }

  console.log('\n================================================================');
  console.log('🎉 ALL TESTS PASSED: Admin-level control completely removed.');
  console.log('   Precedence is strictly Developer-Key -> Percentile -> Flat $25.00.');
  console.log('================================================================\n');

  process.exit(0);
}

runVerification().catch(err => {
  console.error('Unhandled error during verification:', err);
  process.exit(1);
});
