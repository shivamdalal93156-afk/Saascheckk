import { query } from '../src/config/db.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9'; // shivamdalal93156's Organisation

async function explain(label, sql, params) {
  console.log(`\n================================================================`);
  console.log(`EXPLAIN ANALYZE: ${label}`);
  console.log(`================================================================`);
  try {
    const res = await query(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params);
    res.rows.forEach(r => console.log(r['QUERY PLAN']));
  } catch (err) {
    console.error(`Error explaining ${label}:`, err.message);
  }
}

async function run() {
  // Query 1: Dashboard Rollup CTE
  await explain(
    'Dashboard Rollup CTE (Week)',
    `WITH 
       infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'),
       manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1 AND date_bucket::timestamp >= CURRENT_DATE - INTERVAL '7 days'),
       proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1 AND created_at >= NOW() - INTERVAL '7 days'),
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

  // Query 2: Model Routing Summary
  await explain(
    'Model Routing Summary',
    `SELECT 
       COUNT(*)::integer as total_evaluations,
       COUNT(*) FILTER (WHERE was_auto_routed = true)::integer as total_auto_routed,
       COUNT(*) FILTER (WHERE was_auto_routed = false)::integer as total_passthrough,
       COALESCE(SUM(estimated_savings_usd) FILTER (WHERE was_auto_routed = true), 0)::numeric as aggregate_routing_savings_usd,
       COUNT(*) FILTER (WHERE routing_miss = true OR escalated_to_original = true)::integer as cascade_escalation_count,
       COALESCE(SUM(wasted_cheap_cost_usd) FILTER (WHERE routing_miss = true OR escalated_to_original = true), 0)::numeric as cascade_wasted_cost_usd,
       COALESCE(SUM(wasted_cheap_tokens) FILTER (WHERE routing_miss = true OR escalated_to_original = true), 0)::integer as cascade_wasted_tokens,
       ROUND(COALESCE(AVG(complexity_score), 0), 2)::numeric as avg_complexity_score,
       COUNT(*) FILTER (WHERE complexity_score <= 2)::integer as simple_task_count,
       COUNT(*) FILTER (WHERE complexity_score = 3)::integer as moderate_task_count,
       COUNT(*) FILTER (WHERE complexity_score >= 4)::integer as complex_task_count
     FROM public.routing_suggestions_log
     WHERE org_id = $1 AND created_at >= NOW() - INTERVAL '7 days'`,
    [ORG_ID]
  );

  // Query 3: Teams Spend Summary
  await explain(
    'Teams Spend Summary',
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

  // Query 4: Services Summary
  await explain(
    'Services Summary (Section A)',
    `SELECT pr.id, pr.label, pr.compatibility_mode, pr.upstream_base_url, pr.created_at,
            COALESCE(SUM(pl.input_tokens + pl.output_tokens), 0)::bigint as tokens_used,
            COALESCE(SUM(pl.cost_usd), 0)::numeric as total_cost,
            COUNT(DISTINCT lr.id)::integer as anomalies_count
     FROM proxy_routes pr
     LEFT JOIN developer_keys dk ON pr.id = dk.proxy_route_id
     LEFT JOIN prompt_logs pl ON dk.id = pl.developer_key_id
     LEFT JOIN loop_resolutions lr ON dk.id = lr.developer_key_id AND lr.status = 'pending'
     WHERE pr.org_id = $1
     GROUP BY pr.id, pr.label, pr.compatibility_mode, pr.upstream_base_url, pr.created_at
     ORDER BY pr.created_at DESC`,
    [ORG_ID]
  );

  // Query 5: Member Budgets
  await explain(
    'Member Budgets',
    `WITH UserProxySpend AS (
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
     ORDER BY name ASC`,
    [ORG_ID]
  );

  // Query 6: Prompt logs query in waste summary
  await explain(
    'Prompt Logs 7-Day Sum',
    `SELECT COALESCE(SUM(cost_usd), 0.0) AS actual_total_spend_usd, COUNT(*) as request_count 
     FROM public.prompt_logs 
     WHERE org_id = $1 AND created_at >= NOW() - INTERVAL '7 days'`,
    [ORG_ID]
  );

  process.exit(0);
}

run().catch(console.error);
