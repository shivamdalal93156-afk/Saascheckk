import 'dotenv/config';
import { pool } from '../src/config/db.js';
import { fetchModelRoutingSummary } from '../src/services/weeklyDigestService.js';
import { calculateTotalSaved } from '../src/services/wasteLedgerService.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

const captured = [];
let activePhase = '';

const originalPoolQuery = pool.query.bind(pool);
pool.query = async function (textOrConfig, values, callback) {
  const start = performance.now();
  let text = typeof textOrConfig === 'string' ? textOrConfig : textOrConfig.text;
  let params = values || (typeof textOrConfig === 'object' ? textOrConfig.values : []);

  try {
    const res = await originalPoolQuery(textOrConfig, values, callback);
    const duration = (performance.now() - start).toFixed(2);
    captured.push({
      phase: activePhase,
      sql: text.replace(/\s+/g, ' ').trim(),
      params: params || [],
      durationMs: parseFloat(duration),
      rowCount: res?.rows?.length ?? 0
    });
    return res;
  } catch (err) {
    const duration = (performance.now() - start).toFixed(2);
    captured.push({
      phase: activePhase,
      sql: text.replace(/\s+/g, ' ').trim(),
      params: params || [],
      durationMs: parseFloat(duration),
      error: err.message
    });
    throw err;
  }
};

// 1. Budget Threshold query
async function queryBudgetThreshold() {
  return pool.query(
    'SELECT budget_threshold_usd::numeric as budget_threshold_usd, enforcement_mode FROM organizations WHERE id = $1',
    [ORG_ID]
  );
}

// 2. Members Budgets query
async function queryMembersBudgets() {
  const queryStr = `
    WITH UserProxySpend AS (
      SELECT dk.user_id, COALESCE(SUM(pl.cost_usd), 0)::numeric as proxy_spend
      FROM developer_keys dk
      JOIN prompt_logs pl ON dk.id = pl.developer_key_id
      WHERE dk.org_id = $1
      GROUP BY dk.user_id
    ),
    UserManualSpend AS (
      SELECT user_id, COALESCE(SUM(cost_usd), 0)::numeric as manual_spend
      FROM manual_spend
      WHERE org_id = $1 AND user_id IS NOT NULL
      GROUP BY user_id
    )
    SELECT 
      u.id as user_id,
      COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as name,
      u.email,
      ur.budget_limit,
      ur.enforcement_mode,
      COALESCE(ups.proxy_spend, 0) + COALESCE(ums.manual_spend, 0) as total_spend
    FROM auth.users u
    JOIN user_roles ur ON u.id = ur.user_id AND ur.workspace_id = $1
    LEFT JOIN UserProxySpend ups ON u.id = ups.user_id
    LEFT JOIN UserManualSpend ums ON u.id = ums.user_id
    ORDER BY name ASC;
  `;
  return pool.query(queryStr, [ORG_ID]);
}

// 3. OLD Rollup call (timeframe=all)
async function queryOldRollup() {
  const days = 3650;
  const rollupRes = await pool.query(
    `WITH 
       infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1),
       manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1),
       proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend, COUNT(*)::integer as request_count FROM prompt_logs WHERE org_id = $1),
       routes AS (SELECT COUNT(*)::integer as routes_count FROM proxy_routes WHERE org_id = $1),
       teams AS (SELECT COUNT(*)::integer as teams_count FROM teams WHERE org_id = $1)
     SELECT 
       infra.plane1_spend,
       manual.manual_spend,
       proxy.plane2_spend,
       proxy.request_count,
       routes.routes_count,
       teams.teams_count
     FROM infra, manual, proxy, routes, teams`,
    [ORG_ID]
  );
  const row = rollupRes.rows[0];

  const routingSummaryPromise = fetchModelRoutingSummary(ORG_ID, null, days);
  await Promise.all([
    routingSummaryPromise,
    calculateTotalSaved(ORG_ID, 'all', {
      routingSummaryPromise,
      plane2Spend: row.plane2_spend,
      requestCount: row.request_count
    })
  ]);
}

// 4. NEW Minimal Total-Spend query (timeframe=all)
async function queryNewTotalSpend() {
  return pool.query(
    `WITH 
       infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1),
       manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1),
       proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1)
     SELECT 
       infra.plane1_spend,
       manual.manual_spend,
       proxy.plane2_spend
     FROM infra, manual, proxy`,
    [ORG_ID]
  );
}

async function main() {
  // Phase 1: BEFORE
  activePhase = 'BEFORE (Budget & Alerts mount with /api/dashboard/rollup)';
  await Promise.all([
    queryBudgetThreshold(),
    queryOldRollup(),
    queryMembersBudgets()
  ]);

  // Phase 2: AFTER
  activePhase = 'AFTER (Budget & Alerts mount with /api/dashboard/total-spend)';
  await Promise.all([
    queryBudgetThreshold(),
    queryNewTotalSpend(),
    queryMembersBudgets()
  ]);

  const groups = {};
  for (const it of captured) {
    if (!groups[it.phase]) groups[it.phase] = [];
    groups[it.phase].push(it);
  }

  for (const [phase, items] of Object.entries(groups)) {
    console.log(`\n=============================================================`);
    console.log(`=== ${phase} ===`);
    console.log(`Total Queries: ${items.length}`);
    console.log(`=============================================================`);
    items.forEach((it, idx) => {
      console.log(`\n--- Query #${idx + 1} (${it.durationMs}ms, ${it.rowCount} rows) ---`);
      console.log(`SQL: ${it.sql}`);
      console.log(`PARAMS: ${JSON.stringify(it.params)}`);
    });
  }

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
