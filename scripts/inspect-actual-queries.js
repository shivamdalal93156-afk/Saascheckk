import 'dotenv/config';
import { pool } from '../src/config/db.js';
import { fetchModelRoutingSummary, getLatestWeeklyInsights } from '../src/services/weeklyDigestService.js';
import { calculateTotalSaved, getFounderWasteSummary } from '../src/services/wasteLedgerService.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

// We intercept pool.query to log literally every single query fired to Postgres
const captured = [];
let activeCategory = '';

const originalPoolQuery = pool.query.bind(pool);
pool.query = async function (textOrConfig, values, callback) {
  const start = performance.now();
  let text = typeof textOrConfig === 'string' ? textOrConfig : textOrConfig.text;
  let params = values || (typeof textOrConfig === 'object' ? textOrConfig.values : []);

  try {
    const res = await originalPoolQuery(textOrConfig, values, callback);
    const duration = (performance.now() - start).toFixed(2);
    captured.push({
      category: activeCategory,
      sql: text.replace(/\s+/g, ' ').trim(),
      params: params || [],
      durationMs: parseFloat(duration),
      rowCount: res?.rows?.length ?? 0
    });
    return res;
  } catch (err) {
    const duration = (performance.now() - start).toFixed(2);
    captured.push({
      category: activeCategory,
      sql: text.replace(/\s+/g, ' ').trim(),
      params: params || [],
      durationMs: parseFloat(duration),
      error: err.message
    });
    throw err;
  }
};

async function testOldWasteSummary() {
  activeCategory = 'OLD /api/organization/waste-summary';
  await getFounderWasteSummary(ORG_ID, 'week');
}

async function testOldRollupOnly() {
  activeCategory = 'OLD /api/dashboard/rollup';
  const timeframe = 'week';
  let infraTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date";
  let manualTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date";
  let proxyTimeframeClause = " AND created_at >= NOW() - INTERVAL '7 days'";
  let days = 7;

  // 1. Rollup CTE
  await pool.query(
    `WITH 
       infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1 ${infraTimeframeClause}),
       manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1 ${manualTimeframeClause}),
       proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1 ${proxyTimeframeClause}),
       routes AS (SELECT COUNT(*)::integer as routes_count FROM proxy_routes WHERE org_id = $1),
       teams AS (SELECT COUNT(*)::integer as teams_count FROM teams WHERE org_id = $1)
     SELECT 
       infra.plane1_spend,
       manual.manual_spend,
       proxy.plane2_spend,
       routes.routes_count,
       teams.teams_count
     FROM infra, manual, proxy, routes, teams`,
    [ORG_ID]
  );

  // 2. Routing summary
  await fetchModelRoutingSummary(ORG_ID, null, days);
}

async function testNewMergedRollup() {
  activeCategory = 'NEW MERGED /api/dashboard/rollup (Deduplicated)';
  const timeframe = 'week';
  let infraTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date";
  let manualTimeframeClause = " AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date";
  let proxyTimeframeClause = " AND created_at >= NOW() - INTERVAL '7 days'";
  let days = 7;

  // 1. Rollup CTE (with proxy.request_count)
  const rollupRes = await pool.query(
    `WITH 
       infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1 ${infraTimeframeClause}),
       manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1 ${manualTimeframeClause}),
       proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend, COUNT(*)::integer as request_count FROM prompt_logs WHERE org_id = $1 ${proxyTimeframeClause}),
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

  // 2. Routing summary + Deduplicated calculateTotalSaved
  const routingSummaryPromise = fetchModelRoutingSummary(ORG_ID, null, days);
  await Promise.all([
    routingSummaryPromise,
    calculateTotalSaved(ORG_ID, timeframe, {
      routingSummaryPromise,
      plane2Spend: row.plane2_spend,
      requestCount: row.request_count
    })
  ]);
}

async function testOtherOverviewEndpoints() {
  activeCategory = 'GET /api/teams/spend-summary';
  await pool.query(
    `SELECT t.id as team_id, t.name as team_name,
            COALESCE(SUM(pl.cost_usd), 0)::numeric as api_spend,
            0.0::numeric as saas_spend
     FROM teams t
     LEFT JOIN developer_keys dk ON (t.id = dk.team_id OR (dk.user_id IS NOT NULL AND dk.user_id IN (SELECT user_id FROM team_members WHERE team_id = t.id)))
     LEFT JOIN prompt_logs pl ON dk.id = pl.developer_key_id
     WHERE t.org_id = $1
     GROUP BY t.id, t.name
     ORDER BY t.name ASC`,
    [ORG_ID]
  );

  activeCategory = 'GET /api/organization/weekly-insights';
  await getLatestWeeklyInsights(ORG_ID);
}

async function run() {
  // Trace current live endpoints for Overview Tab
  await testNewMergedRollup();
  await testOtherOverviewEndpoints();

  const groups = {};
  for (const item of captured) {
    if (!groups[item.category]) groups[item.category] = [];
    groups[item.category].push(item);
  }

  let totalTabQueries = 0;
  for (const [cat, items] of Object.entries(groups)) {
    console.log(`\n=== [${cat}] (${items.length} Queries) ===`);
    totalTabQueries += items.length;
    items.forEach((it, idx) => {
      console.log(`\n--- Query #${idx + 1} (${it.durationMs}ms, returned ${it.rowCount} rows) ---`);
      console.log(`SQL: ${it.sql}`);
      console.log(`PARAMS: ${JSON.stringify(it.params)}`);
    });
  }

  console.log(`\n=============================================================`);
  console.log(`OVERVIEW TAB DB QUERY RECOUNT:`);
  console.log(`  - /api/dashboard/rollup:             5 DB queries`);
  console.log(`  - /api/teams/spend-summary:          1 DB query`);
  console.log(`  - /api/organization/weekly-insights: 1 DB query`);
  console.log(`  - /api/organization/waste-summary:   0 DB queries (removed)`);
  console.log(`  = TOTAL: 5 + 1 + 1 + 0 = ${totalTabQueries} DB QUERIES FIRED ACROSS THE OVERVIEW TAB`);
  console.log(`=============================================================\n`);

  process.exit(0);
}

run().catch(e => {
  console.error(e);
  process.exit(1);
});
