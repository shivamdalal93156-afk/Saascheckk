import fs from 'fs';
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
  const queries = {
    q1_proxy_routes: {
      id: '1',
      title: 'Query 1: proxy_routes.org_id',
      sql: `SELECT COUNT(*)::integer as routes_count, MAX(label) as sample_label 
            FROM public.proxy_routes 
            WHERE org_id = $1`
    },
    q2_user_roles: {
      id: '2',
      title: 'Query 2: user_roles.workspace_id',
      sql: `SELECT user_id, workspace_id, app_role, budget_limit, enforcement_mode 
            FROM public.user_roles 
            WHERE workspace_id = $1`
    },
    q3_developer_keys: {
      id: '3',
      title: 'Query 3: developer_keys.proxy_route_id (join)',
      sql: `SELECT pr.id, pr.label, COUNT(dk.id) as key_count
            FROM public.proxy_routes pr
            LEFT JOIN public.developer_keys dk ON pr.id = dk.proxy_route_id
            WHERE pr.org_id = $1
            GROUP BY pr.id, pr.label`
    },
    q4_dashboard_rollup: {
      id: '4',
      title: 'Query 4: /api/dashboard/rollup CTE with date_bucket comparison',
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

  // Phase 1: Before (temporarily drop newly added indexes inside transaction)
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
    // Warmup
    await runExplain(q.sql_before || q.sql);
    beforeResults[key] = await runExplain(q.sql_before || q.sql);
  }
  await query('ROLLBACK');

  // Phase 2: After
  const afterResults = {};
  for (const [key, q] of Object.entries(queries)) {
    // Warmup
    await runExplain(q.sql_after || q.sql);
    afterResults[key] = await runExplain(q.sql_after || q.sql);
  }

  // Phase 3: Index Seek Plan (enable_seqscan = off)
  await query('SET enable_seqscan = off');
  const indexScanResults = {};
  for (const [key, q] of Object.entries(queries)) {
    indexScanResults[key] = await runExplain(q.sql_after || q.sql);
  }
  await query('SET enable_seqscan = on');

  let output = '';
  for (const [key, q] of Object.entries(queries)) {
    output += `\n################################################################################\n`;
    output += `CHANGE ${q.id}: ${q.title}\n`;
    output += `################################################################################\n\n`;
    output += `--- [BEFORE] (Execution Time: ${beforeResults[key].executionTime} ms | Planning: ${beforeResults[key].planningTime} ms) ---\n`;
    output += `${beforeResults[key].plan}\n\n`;
    output += `--- [AFTER - Default Planner] (Execution Time: ${afterResults[key].executionTime} ms | Planning: ${afterResults[key].planningTime} ms) ---\n`;
    output += `${afterResults[key].plan}\n\n`;
    output += `--- [AFTER - Forced Index Seek Plan] (Execution Time: ${indexScanResults[key].executionTime} ms | Planning: ${indexScanResults[key].planningTime} ms) ---\n`;
    output += `${indexScanResults[key].plan}\n\n`;
  }

  fs.writeFileSync('scripts/explain_results.txt', output, 'utf8');
  console.log('Saved to scripts/explain_results.txt');
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
