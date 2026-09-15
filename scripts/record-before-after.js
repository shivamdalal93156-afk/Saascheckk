import { query } from '../src/config/db.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

async function runExplain(title, sql, params = [ORG_ID]) {
  console.log(`\n================================================================`);
  console.log(`[QUERY] ${title}`);
  console.log(`================================================================`);
  console.log(`SQL: ${sql.replace(/\s+/g, ' ').trim()}`);
  const res = await query(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params);
  const plan = res.rows.map(r => r['QUERY PLAN']).join('\n');
  console.log(plan);

  // Extract execution time line
  const match = plan.match(/Execution Time: ([\d\.]+) ms/);
  const execTime = match ? parseFloat(match[1]) : null;
  return { plan, execTime };
}

export async function runAllBenchmarks(phase = 'BEFORE') {
  console.log(`\n################################################################`);
  console.log(`RUNNING BENCHMARKS: PHASE = ${phase}`);
  console.log(`################################################################`);

  // Query 1: proxy_routes.org_id filter and count
  const q1 = await runExplain(
    '1. proxy_routes by org_id (routes_count & list)',
    `SELECT COUNT(*)::integer as routes_count, MAX(label) as sample_label 
     FROM public.proxy_routes 
     WHERE org_id = $1`
  );

  // Query 2: user_roles.workspace_id lookup (from /api/members/budgets)
  const q2 = await runExplain(
    '2. user_roles by workspace_id',
    `SELECT user_id, workspace_id, app_role, budget_limit, enforcement_mode 
     FROM public.user_roles 
     WHERE workspace_id = $1`
  );

  // Query 3: developer_keys.proxy_route_id join (from /api/services/summary)
  const q3 = await runExplain(
    '3. developer_keys join on proxy_route_id',
    `SELECT pr.id, pr.label, COUNT(dk.id) as key_count
     FROM public.proxy_routes pr
     LEFT JOIN public.developer_keys dk ON pr.id = dk.proxy_route_id
     WHERE pr.org_id = $1
     GROUP BY pr.id, pr.label`
  );

  // Query 4a: infra_usage date_bucket query in /api/dashboard/rollup
  const q4a = await runExplain(
    '4a. infra_usage date_bucket (original cast)',
    `SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend 
     FROM public.infra_usage 
     WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'`
  );

  // Query 4b: manual_spend date_bucket query in /api/dashboard/rollup
  const q4b = await runExplain(
    '4b. manual_spend date_bucket (original cast)',
    `SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend 
     FROM public.manual_spend 
     WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'`
  );

  // Query 4c: Full dashboard/rollup CTE (original)
  const q4c = await runExplain(
    '4c. Full Dashboard Rollup CTE (original query with casts)',
    `WITH 
       infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM public.infra_usage WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'),
       manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM public.manual_spend WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'),
       proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM public.prompt_logs WHERE org_id = $1 AND created_at >= NOW() - INTERVAL '7 days'),
       routes AS (SELECT COUNT(*)::integer as routes_count FROM public.proxy_routes WHERE org_id = $1),
       teams AS (SELECT COUNT(*)::integer as teams_count FROM public.teams WHERE org_id = $1)
     SELECT infra.plane1_spend, manual.manual_spend, proxy.plane2_spend, routes.routes_count, teams.teams_count
     FROM infra, manual, proxy, routes, teams`
  );

  return { q1, q2, q3, q4a, q4b, q4c };
}

if (process.argv[1].endsWith('record-before-after.js')) {
  runAllBenchmarks('BEFORE').then(() => process.exit(0)).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
