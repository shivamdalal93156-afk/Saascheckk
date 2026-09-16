import 'dotenv/config';
import { query } from '../src/config/db.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

async function main() {
  console.log('=== DIAGNOSING SPEND DISCREPANCY ===\n');

  // 1. Total prompt_logs spend for org
  const totalProxyRes = await query(
    `SELECT COALESCE(SUM(cost_usd), 0)::numeric as total_proxy_spend, COUNT(*) as total_logs
     FROM prompt_logs WHERE org_id = $1`,
    [ORG_ID]
  );
  console.log('1. All prompt_logs in org:', totalProxyRes.rows[0]);

  // 2. prompt_logs with no developer_key_id or orphan key
  const noKeyRes = await query(
    `SELECT COALESCE(SUM(pl.cost_usd), 0)::numeric as unlinked_spend, COUNT(*) as count
     FROM prompt_logs pl
     LEFT JOIN developer_keys dk ON pl.developer_key_id = dk.id
     WHERE pl.org_id = $1 AND dk.id IS NULL`,
    [ORG_ID]
  );
  console.log('2. prompt_logs without valid developer_key:', noKeyRes.rows[0]);

  // 3. developer_keys with user_id IS NULL (e.g. team keys)
  const teamKeyRes = await query(
    `SELECT dk.id, dk.key_label, dk.team_id, dk.user_id, COALESCE(SUM(pl.cost_usd), 0)::numeric as key_spend, COUNT(pl.id) as log_count
     FROM developer_keys dk
     JOIN prompt_logs pl ON dk.id = pl.developer_key_id
     WHERE dk.org_id = $1 AND dk.user_id IS NULL
     GROUP BY dk.id, dk.key_label, dk.team_id, dk.user_id`,
    [ORG_ID]
  );
  console.log('3. prompt_logs on keys with user_id IS NULL (team-only keys):', teamKeyRes.rows);

  // 4. developer_keys where user_id is NOT in user_roles for this workspace
  const nonMemberKeyRes = await query(
    `SELECT dk.id, dk.user_id, COALESCE(SUM(pl.cost_usd), 0)::numeric as spend
     FROM developer_keys dk
     JOIN prompt_logs pl ON dk.id = pl.developer_key_id
     LEFT JOIN user_roles ur ON dk.user_id = ur.user_id AND ur.workspace_id = $1
     WHERE dk.org_id = $1 AND dk.user_id IS NOT NULL AND ur.user_id IS NULL
     GROUP BY dk.id, dk.user_id`,
    [ORG_ID]
  );
  console.log('4. prompt_logs on keys where user is not in user_roles:', nonMemberKeyRes.rows);

  // 5. infra_usage spend in org
  const infraRes = await query(
    `SELECT COALESCE(SUM(cost_usd), 0)::numeric as infra_spend, COUNT(*) as count
     FROM infra_usage WHERE org_id = $1`,
    [ORG_ID]
  );
  console.log('5. infra_usage in org:', infraRes.rows[0]);

  // 6. manual_spend in org with user_id IS NULL
  const manualNoUserRes = await query(
    `SELECT COALESCE(SUM(cost_usd), 0)::numeric as unassigned_manual_spend, COUNT(*) as count
     FROM manual_spend WHERE org_id = $1 AND user_id IS NULL`,
    [ORG_ID]
  );
  console.log('6. manual_spend where user_id IS NULL:', manualNoUserRes.rows[0]);

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
