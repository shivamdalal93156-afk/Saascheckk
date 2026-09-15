import { query } from '../src/config/db.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

async function runExplain(sql, params = [ORG_ID]) {
  const res = await query(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params);
  const plan = res.rows.map(r => r['QUERY PLAN']).join('\n');
  const match = plan.match(/Execution Time: ([\d\.]+) ms/);
  const planMatch = plan.match(/Planning Time: ([\d\.]+) ms/);
  return {
    plan,
    executionTime: match ? parseFloat(match[1]) : null,
    planningTime: planMatch ? parseFloat(planMatch[1]) : null
  };
}

async function main() {
  console.log('================================================================');
  console.log('BENCHMARK: BEFORE VS AFTER EXPLAIN (ANALYZE, BUFFERS)');
  console.log('Org ID:', ORG_ID);
  console.log('================================================================\n');

  // Define the 4 query scenarios:
  const queries = {
    q1_proxy_routes: {
      name: 'Change 1: proxy_routes.org_id (routes_count & list)',
      sql: `SELECT COUNT(*)::integer as routes_count, MAX(label) as sample_label 
            FROM public.proxy_routes 
            WHERE org_id = $1`
    },
    q2_user_roles: {
      name: 'Change 2: user_roles.workspace_id (workspace member roles)',
      sql: `SELECT user_id, workspace_id, app_role, budget_limit, enforcement_mode 
            FROM public.user_roles 
            WHERE workspace_id = $1`
    },
    q3_developer_keys: {
      name: 'Change 3: developer_keys.proxy_route_id (route key join & count)',
      sql: `SELECT pr.id, pr.label, COUNT(dk.id) as key_count
            FROM public.proxy_routes pr
            LEFT JOIN public.developer_keys dk ON pr.id = dk.proxy_route_id
            WHERE pr.org_id = $1
            GROUP BY pr.id, pr.label`
    },
    q4a_infra_usage: {
      name: 'Change 4a: infra_usage date_bucket in rollup',
      sql_before: `SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend 
                   FROM public.infra_usage 
                   WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'`,
      sql_after: `SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend 
                  FROM public.infra_usage 
                  WHERE org_id = $1 AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date`
    },
    q4b_manual_spend: {
      name: 'Change 4b: manual_spend date_bucket in rollup',
      sql_before: `SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend 
                   FROM public.manual_spend 
                   WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'`,
      sql_after: `SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend 
                  FROM public.manual_spend 
                  WHERE org_id = $1 AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date`
    },
    q4c_full_rollup: {
      name: 'Change 4c: Full /api/dashboard/rollup CTE query',
      sql_before: `WITH 
                     infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM public.infra_usage WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'),
                     manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM public.manual_spend WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'),
                     proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM public.prompt_logs WHERE org_id = $1 AND created_at >= NOW() - INTERVAL '7 days'),
                     routes AS (SELECT COUNT(*)::integer as routes_count FROM public.proxy_routes WHERE org_id = $1),
                     teams AS (SELECT COUNT(*)::integer as teams_count FROM public.teams WHERE org_id = $1)
                   SELECT infra.plane1_spend, manual.manual_spend, proxy.plane2_spend, routes.routes_count, teams.teams_count
                   FROM infra, manual, proxy, routes, teams`,
      sql_after: `WITH 
                    infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM public.infra_usage WHERE org_id = $1 AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date),
                    manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM public.manual_spend WHERE org_id = $1 AND date_bucket >= (CURRENT_DATE - INTERVAL '7 days')::date),
                    proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM public.prompt_logs WHERE org_id = $1 AND created_at >= NOW() - INTERVAL '7 days'),
                    routes AS (SELECT COUNT(*)::integer as routes_count FROM public.proxy_routes WHERE org_id = $1),
                    teams AS (SELECT COUNT(*)::integer as teams_count FROM public.teams WHERE org_id = $1)
                  SELECT infra.plane1_spend, manual.manual_spend, proxy.plane2_spend, routes.routes_count, teams.teams_count
                  FROM infra, manual, proxy, routes, teams`
    }
  };

  // 1. MEASURE BEFORE:
  // Run inside a transaction where new indexes are dropped temporarily
  console.log('>>> [PHASE 1] COLLECTING BEFORE (WITHOUT INDEXES / ORIGINAL CAST) ...');
  await query('BEGIN');
  await query(`
    DROP INDEX IF EXISTS idx_proxy_routes_org_id;
    DROP INDEX IF EXISTS idx_user_roles_workspace_id;
    DROP INDEX IF EXISTS idx_developer_keys_proxy_route_id;
    DROP INDEX IF EXISTS idx_manual_spend_org_date;
    DROP INDEX IF EXISTS idx_infra_usage_org_date_ts;
    DROP INDEX IF EXISTS idx_manual_spend_org_date_ts;
  `);

  const beforeResults = {};
  for (const [key, q] of Object.entries(queries)) {
    const sql = q.sql_before || q.sql;
    beforeResults[key] = await runExplain(sql);
  }
  await query('ROLLBACK'); // Restores all indexes!

  console.log('>>> [PHASE 2] COLLECTING AFTER (WITH MIGRATION 061 INDEXES & UPDATED QUERIES) ...');
  const afterResults = {};
  for (const [key, q] of Object.entries(queries)) {
    const sql = q.sql_after || q.sql;
    afterResults[key] = await runExplain(sql);
  }

  // Also collect index scan plans for large table scalability (enable_seqscan = off)
  console.log('>>> [PHASE 3] COLLECTING AFTER INDEX SCAN DETAIL (INDEX COND PROOF) ...');
  await query('SET enable_seqscan = off');
  const indexScanResults = {};
  for (const [key, q] of Object.entries(queries)) {
    const sql = q.sql_after || q.sql;
    indexScanResults[key] = await runExplain(sql);
  }
  await query('SET enable_seqscan = on');

  // Print full report
  for (const [key, q] of Object.entries(queries)) {
    console.log(`\n================================================================================`);
    console.log(`REPORT: ${q.name}`);
    console.log(`================================================================================`);
    console.log(`\n--- [BEFORE PLAN] Execution Time: ${beforeResults[key].executionTime} ms | Planning Time: ${beforeResults[key].planningTime} ms ---`);
    console.log(beforeResults[key].plan);
    console.log(`\n--- [AFTER PLAN - Default Planner] Execution Time: ${afterResults[key].executionTime} ms | Planning Time: ${afterResults[key].planningTime} ms ---`);
    console.log(afterResults[key].plan);
    console.log(`\n--- [AFTER PLAN - Index Seek Detail] Execution Time: ${indexScanResults[key].executionTime} ms | Planning Time: ${indexScanResults[key].planningTime} ms ---`);
    console.log(indexScanResults[key].plan);
  }

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
