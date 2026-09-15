import { query } from '../src/config/db.js';

async function test() {
  const orgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';
  await query('BEGIN');
  await query('CREATE INDEX idx_proxy_routes_org_id ON proxy_routes (org_id)');
  await query('CREATE INDEX idx_user_roles_workspace_id ON user_roles (workspace_id)');
  await query('CREATE INDEX idx_developer_keys_proxy_route_id ON developer_keys (proxy_route_id)');
  await query('ANALYZE proxy_routes, user_roles, developer_keys');
  await query('SET enable_seqscan = off');

  console.log('\n--- 1. proxy_routes with idx_proxy_routes_org_id ---');
  let r1 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT COUNT(*)::integer as routes_count, MAX(label) as sample_label 
    FROM public.proxy_routes 
    WHERE org_id = $1
  `, [orgId]);
  r1.rows.forEach(x => console.log(x['QUERY PLAN']));

  console.log('\n--- 2. user_roles with idx_user_roles_workspace_id ---');
  let r2 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT user_id, workspace_id, app_role, budget_limit, enforcement_mode 
    FROM public.user_roles 
    WHERE workspace_id = $1
  `, [orgId]);
  r2.rows.forEach(x => console.log(x['QUERY PLAN']));

  console.log('\n--- 3. developer_keys join with idx_developer_keys_proxy_route_id ---');
  let r3 = await query(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT pr.id, pr.label, COUNT(dk.id) as key_count
    FROM public.proxy_routes pr
    LEFT JOIN public.developer_keys dk ON pr.id = dk.proxy_route_id
    WHERE pr.org_id = $1
    GROUP BY pr.id, pr.label
  `, [orgId]);
  r3.rows.forEach(x => console.log(x['QUERY PLAN']));

  await query('ROLLBACK');
  process.exit(0);
}

test().catch(err => {
  console.error(err);
  query('ROLLBACK').finally(() => process.exit(1));
});
