import dotenv from 'dotenv';
import { query } from '../src/config/db.js';

dotenv.config();

// Standard Tier Subscription Base Valuations (USD / month)
export const TIER_SUBSCRIPTION_VALUES = {
  single_person: 29.00,
  starter: 29.00,
  team: 99.00,
  organisation: 99.00,
  organization: 99.00,
  growth: 99.00,
  enterprise: 299.00,
  custom: 299.00
};

export const CONSUMPTION_ALERT_THRESHOLD_RATIO = 0.80; // 80% of subscription value

/**
 * Ensures schema migration 053 is applied on the database.
 */
export async function applyBillingReviewMigration() {
  await query(`
    ALTER TABLE public.organizations 
    ADD COLUMN IF NOT EXISTS billing_review_required BOOLEAN DEFAULT FALSE NOT NULL;
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS idx_organizations_billing_review 
      ON public.organizations(billing_review_required) 
      WHERE billing_review_required = TRUE;
  `);
}

/**
 * Resolves monthly subscription valuation for an organization.
 */
export function resolveSubscriptionValue(org) {
  if (org.budget_threshold_usd && Number(org.budget_threshold_usd) > 0) {
    return Number(org.budget_threshold_usd);
  }
  const type = (org.account_type || 'organisation').toLowerCase();
  return TIER_SUBSCRIPTION_VALUES[type] || 99.00;
}

/**
 * Dispatches structural webhook alert for high consumption.
 */
export async function dispatchEngineeringBillingAlert(alertPayload) {
  const webhookUrl = process.env.ENGINEERING_LOG_WEBHOOK_URL || process.env.SLACK_WEBHOOK_URL;
  console.log(`🚨 [BILLING REVIEW ALERT] Organization '${alertPayload.org_name}' (${alertPayload.org_id}) consumed $${alertPayload.trailing_30d_cost_usd.toFixed(4)} (${(alertPayload.consumption_ratio * 100).toFixed(1)}% of $${alertPayload.subscription_tier_value_usd.toFixed(2)} subscription). Flagging billing_review_required = TRUE.`);

  if (webhookUrl) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `🚨 *[SaaSCheck Billing Warning]* Org *${alertPayload.org_name}* has consumed ${ (alertPayload.consumption_ratio * 100).toFixed(1) }% of subscription allowance ($${alertPayload.trailing_30d_cost_usd.toFixed(2)} / $${alertPayload.subscription_tier_value_usd.toFixed(2)}).`,
          ...alertPayload
        })
      });
    } catch (err) {
      console.warn(`[Billing Webhook Error] Failed to POST to webhook:`, err.message);
    }
  }
  return alertPayload;
}

/**
 * Reconciles trailing 30-day usage expenses against subscription tiers for all organizations.
 * 
 * @param {Object} [options] { dryRun: boolean }
 * @returns {Promise<{ processedCount: number, flaggedCount: number, entities: Array<Object> }>}
 */
export async function reconcileUsage(options = {}) {
  const { dryRun = false } = options;

  await applyBillingReviewMigration();

  // 1. Fetch all organizations
  const orgsRes = await query(`
    SELECT id, name, COALESCE(account_type, 'organisation') as account_type, budget_threshold_usd, billing_review_required
    FROM public.organizations
  `);

  if (orgsRes.rows.length === 0) {
    return { processedCount: 0, flaggedCount: 0, entities: [] };
  }

  // 2. Fetch trailing 30-day cost aggregated by org_id from prompt_logs
  const usageRes = await query(`
    SELECT org_id, 
           COALESCE(SUM(cost_usd), 0) AS trailing_30d_cost,
           COUNT(*) AS total_prompts,
           COALESCE(SUM(input_tokens + output_tokens), 0) AS total_tokens
    FROM public.prompt_logs
    WHERE created_at >= NOW() - INTERVAL '30 days'
    GROUP BY org_id
  `);

  const usageMap = new Map();
  for (const row of usageRes.rows) {
    usageMap.set(row.org_id, {
      cost: parseFloat(row.trailing_30d_cost) || 0,
      prompts: parseInt(row.total_prompts, 10) || 0,
      tokens: parseInt(row.total_tokens, 10) || 0
    });
  }

  const entities = [];
  let flaggedCount = 0;

  for (const org of orgsRes.rows) {
    const orgUsage = usageMap.get(org.id) || { cost: 0, prompts: 0, tokens: 0 };
    const subscriptionValuation = resolveSubscriptionValue(org);
    const alertThreshold = subscriptionValuation * CONSUMPTION_ALERT_THRESHOLD_RATIO;
    const consumptionRatio = subscriptionValuation > 0 ? orgUsage.cost / subscriptionValuation : 0;
    const shouldFlag = orgUsage.cost >= alertThreshold;

    const record = {
      org_id: org.id,
      org_name: org.name,
      account_type: org.account_type,
      trailing_30d_cost_usd: orgUsage.cost,
      subscription_tier_value_usd: subscriptionValuation,
      alert_threshold_usd: alertThreshold,
      consumption_ratio: consumptionRatio,
      exceeds_80_percent: shouldFlag,
      previously_flagged: Boolean(org.billing_review_required)
    };

    if (shouldFlag) {
      flaggedCount++;
      if (!dryRun) {
        await query(
          `UPDATE public.organizations SET billing_review_required = TRUE WHERE id = $1`,
          [org.id]
        );
        await dispatchEngineeringBillingAlert({
          event: 'BILLING_THRESHOLD_BREACH',
          ...record,
          timestamp: new Date().toISOString()
        });
      }
    }

    entities.push(record);
  }

  return {
    processedCount: orgsRes.rows.length,
    flaggedCount,
    entities
  };
}

// Self-executing verification CLI
async function main() {
  console.log('================================================================');
  console.log('FINANCIAL RECONCILIATION & CONSUMPTION GUARDRAIL UTILITY');
  console.log('================================================================\n');

  // 1. Ensure migration is applied
  console.log('[Step 1: Verifying & Applying Database Schema Expansion]');
  await applyBillingReviewMigration();
  console.log('✅ Schema migration 053 applied cleanly (billing_review_required + partial index).\n');

  // 2. Setup Test Org with >80% usage breach
  console.log('[Step 2: Synthesizing Test Consumption Breaches in saascheck-test-db]');
  const testOrgRes = await query(`
    INSERT INTO public.organizations (name, account_type, billing_review_required)
    VALUES ('Acme Subscription Heavy Corp', 'single_person', FALSE)
    RETURNING id, name, account_type
  `);
  const testOrg = testOrgRes.rows[0];

  const testKeyRes = await query(`
    INSERT INTO public.developer_keys (org_id, api_key, key_label, status)
    VALUES ($1, 'sk-reconcile-test-key-001', 'Reconcile Test Key', 'active')
    RETURNING id
  `, [testOrg.id]);
  const testKeyId = testKeyRes.rows[0].id;

  // Insert mock logs totaling $25.00 for single_person ($29 plan -> $25 / $29 = 86.2% > 80% threshold)
  await query(`
    INSERT INTO public.prompt_logs (
      org_id, developer_key_id, session_id, provider, model, prompt_text, completion_text, input_tokens, output_tokens, cost_usd, project_name, created_at
    ) VALUES (
      $1, $2, gen_random_uuid()::text, 'openai', 'gpt-4o', 'Bulk ingestion test prompt', 'Bulk completion text', 50000, 10000, 25.000000, 'billing-test', NOW() - INTERVAL '2 days'
    )
  `, [testOrg.id, testKeyId]);

  // 3. Run reconciliation routine
  console.log('[Step 3: Running Trailing 30-Day Aggregation & Reconciliation]');
  const result = await reconcileUsage({ dryRun: false });
  console.log(`Reconciliation Complete: Processed ${result.processedCount} organizations, Flagged ${result.flaggedCount} for review.`);

  const testOrgResult = result.entities.find(e => e.org_id === testOrg.id);
  console.log('Test Org Audit Result:', testOrgResult);

  if (!testOrgResult || !testOrgResult.exceeds_80_percent) {
    throw new Error('Test org consumption was not detected as exceeding 80% threshold!');
  }

  // 4. Verify DB flag was transitioned to TRUE
  const verifyDb = await query(`SELECT billing_review_required FROM public.organizations WHERE id = $1`, [testOrg.id]);
  if (!verifyDb.rows[0]?.billing_review_required) {
    throw new Error('Database flag billing_review_required was NOT set to TRUE!');
  }
  console.log('✅ Step 4: Verified database billing_review_required = TRUE in organizations table.\n');

  // 5. Cleanup test records
  await query(`DELETE FROM public.prompt_logs WHERE org_id = $1`, [testOrg.id]);
  await query(`DELETE FROM public.developer_keys WHERE id = $1`, [testKeyId]);
  await query(`DELETE FROM public.organizations WHERE id = $1`, [testOrg.id]);

  console.log('================================================================');
  console.log('ALL FINANCIAL RECONCILIATION TESTS PASSED (100%)!');
  console.log('================================================================\n');
}

if (process.argv[1]?.endsWith('reconcileUsage.js')) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ RECONCILIATION FAILED:', err);
      process.exit(1);
    });
}
