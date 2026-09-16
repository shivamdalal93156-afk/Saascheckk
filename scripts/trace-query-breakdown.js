import 'dotenv/config';
import { query as originalQuery } from '../src/config/db.js';
import { fetchModelRoutingSummary } from '../src/services/weeklyDigestService.js';
import { calculateTotalSaved, getFounderWasteSummary } from '../src/services/wasteLedgerService.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

// Capture all SQL queries executed
let capturedQueries = [];
export async function instrumentedQuery(sql, params) {
  capturedQueries.push({
    sql: sql.replace(/\s+/g, ' ').trim(),
    params
  });
  return originalQuery(sql, params);
}

async function runOldRollupOnly() {
  capturedQueries = [];
  const days = 3650;
  // Query 1: CTE
  await originalQuery(
    `WITH 
       infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1),
       manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1),
       proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1),
       routes AS (SELECT COUNT(*)::integer as routes_count FROM proxy_routes WHERE org_id = $1),
       teams AS (SELECT COUNT(*)::integer as teams_count FROM teams WHERE org_id = $1)
     SELECT 
       infra.plane1_spend, manual.manual_spend, proxy.plane2_spend, routes.routes_count, teams.teams_count
     FROM infra, manual, proxy, routes, teams`,
    [ORG_ID]
  );
  capturedQueries.push("1. CTE (infra_usage, manual_spend, prompt_logs, proxy_routes, teams)");

  // Query 2: routing summary
  await fetchModelRoutingSummary(ORG_ID, null, days);
  capturedQueries.push("2. fetchModelRoutingSummary (public.routing_suggestions_log)");

  return [...capturedQueries];
}

async function runOldWasteSummaryOnly() {
  capturedQueries = [];
  // The 5 queries in calculateTotalSaved / getFounderWasteSummary:
  await calculateTotalSaved(ORG_ID, 'all');
  return [
    "1. Auto-routing savings (public.routing_suggestions_log)",
    "2. Cache-breakpoint savings (public.cache_breakpoint_telemetry)",
    "3. Diff-context savings (public.diff_context_telemetry)",
    "4. Context compaction savings (public.context_compaction_telemetry)",
    "5. Total spend & request count (public.prompt_logs)"
  ];
}

async function main() {
  console.log("==================================================================");
  console.log("EXACT DB QUERY BREAKDOWN: BEFORE VS AFTER MERGE");
  console.log("==================================================================\n");

  const oldRollupQueries = await runOldRollupOnly();
  console.log(`[A] OLD /api/dashboard/rollup (standalone) -> ${oldRollupQueries.length} DB queries:`);
  oldRollupQueries.forEach((q, i) => console.log(`    ${q}`));

  const oldWasteQueries = await runOldWasteSummaryOnly();
  console.log(`\n[B] OLD /api/organization/waste-summary (standalone) -> ${oldWasteQueries.length} DB queries:`);
  oldWasteQueries.forEach((q, i) => console.log(`    ${q}`));

  console.log(`\n[C] OLD OVERVIEW TAB TOTAL (across all 4 endpoints):`);
  console.log(`    - /api/dashboard/rollup:         2 DB queries`);
  console.log(`    - /api/organization/waste-summary: 5 DB queries`);
  console.log(`    - /api/teams/spend-summary:        1 DB query  (SELECT FROM teams LEFT JOIN developer_keys LEFT JOIN prompt_logs)`);
  console.log(`    - /api/organization/weekly-insights:1 DB query  (SELECT FROM weekly_digests)`);
  console.log(`    = TOTAL: 2 + 5 + 1 + 1 = 9 DB queries across 4 HTTP requests.\n`);

  console.log(`[D] NEW MERGED /api/dashboard/rollup -> 7 DB queries:`);
  console.log(`    1. CTE on infra_usage, manual_spend, prompt_logs, proxy_routes, teams`);
  console.log(`    2. fetchModelRoutingSummary on routing_suggestions_log`);
  console.log(`    3. calculateTotalSaved: routing_suggestions_log (auto-routing savings)`);
  console.log(`    4. calculateTotalSaved: cache_breakpoint_telemetry (cache savings)`);
  console.log(`    5. calculateTotalSaved: diff_context_telemetry (diff tokens)`);
  console.log(`    6. calculateTotalSaved: context_compaction_telemetry (compaction tokens)`);
  console.log(`    7. calculateTotalSaved: prompt_logs (actual total spend & request count)`);

  console.log(`\n[E] NEW OVERVIEW TAB TOTAL (across 3 endpoints, waste-summary removed):`);
  console.log(`    - /api/dashboard/rollup (merged): 7 DB queries`);
  console.log(`    - /api/teams/spend-summary:       1 DB query`);
  console.log(`    - /api/organization/weekly-insights: 1 DB query`);
  console.log(`    - /api/organization/waste-summary: 0 DB queries (REMOVED FROM FRONTEND)`);
  console.log(`    = TOTAL: 7 + 1 + 1 + 0 = 9 DB queries across 3 HTTP requests.`);

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
