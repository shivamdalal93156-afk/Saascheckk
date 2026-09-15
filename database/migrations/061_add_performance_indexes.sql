-- Migration 061: Add performance indexes for hot-path queries and dashboard rollup
-- 1. Index on proxy_routes.org_id for fast organization route counts and route listing
CREATE INDEX IF NOT EXISTS idx_proxy_routes_org_id 
ON public.proxy_routes (org_id);

-- 2. Index on user_roles.workspace_id for member budget and role lookups
CREATE INDEX IF NOT EXISTS idx_user_roles_workspace_id 
ON public.user_roles (workspace_id);

-- 3. Index on developer_keys.proxy_route_id for service route join and key counts
CREATE INDEX IF NOT EXISTS idx_developer_keys_proxy_route_id 
ON public.developer_keys (proxy_route_id);

-- 4. Composite index on manual_spend (org_id, date_bucket)
CREATE INDEX IF NOT EXISTS idx_manual_spend_org_date 
ON public.manual_spend (org_id, date_bucket);

-- 5. Functional indexes matching date_bucket::timestamp cast expression for both tables
CREATE INDEX IF NOT EXISTS idx_infra_usage_org_date_ts 
ON public.infra_usage (org_id, ((date_bucket)::timestamp));

CREATE INDEX IF NOT EXISTS idx_manual_spend_org_date_ts 
ON public.manual_spend (org_id, ((date_bucket)::timestamp));
