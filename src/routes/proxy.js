import express from 'express';
import { query } from '../config/db.js';
import { encrypt, decrypt } from '../config/encrypt.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import crypto from 'crypto';

const router = express.Router();

// Helper to calculate token cost based on model name
export function calculateCost(model, inputTokens, outputTokens) {
  const m = (model || '').toLowerCase();
  let inputRate = 5 / 1000000;  // $5 per MTok default
  let outputRate = 15 / 1000000; // $15 per MTok default

  if (m.includes('haiku')) {
    inputRate = 1 / 1000000;   // $1 per MTok
    outputRate = 5 / 1000000;  // $5 per MTok
  } else if (m.includes('sonnet')) {
    inputRate = 3 / 1000000;   // $3 per MTok
    outputRate = 15 / 1000000; // $15 per MTok
  } else if (m.includes('opus')) {
    inputRate = 15 / 1000000;
    outputRate = 75 / 1000000;
  } else if (m.includes('gpt-4o-mini')) {
    inputRate = 0.15 / 1000000;
    outputRate = 0.6 / 1000000;
  } else if (m.includes('gpt-4o')) {
    inputRate = 5 / 1000000;
    outputRate = 15 / 1000000;
  } else if (m.includes('o1') || m.includes('o3')) {
    inputRate = 15 / 1000000;
    outputRate = 60 / 1000000;
  } else if (m.includes('deepseek')) {
    inputRate = 0.14 / 1000000;
    outputRate = 0.28 / 1000000;
  }

  return (inputTokens * inputRate) + (outputTokens * outputRate);
}

// POST /api/proxy-routes - Provision a new proxy route (Admin Only)
router.post('/proxy-routes', requireAuth, requireAdmin, async (req, res) => {
  const { label, upstream_base_url, upstream_api_key, compatibility_mode } = req.body;
  const org_id = req.user.orgId;

  if (!label || typeof label !== 'string' || label.trim() === '') {
    return res.status(400).json({ error: 'label is required.' });
  }
  if (!upstream_base_url || typeof upstream_base_url !== 'string' || upstream_base_url.trim() === '') {
    return res.status(400).json({ error: 'upstream_base_url is required.' });
  }
  if (!upstream_api_key || typeof upstream_api_key !== 'string' || upstream_api_key.trim() === '') {
    return res.status(400).json({ error: 'upstream_api_key is required.' });
  }
  if (!compatibility_mode || !['openai-compatible', 'anthropic-compatible'].includes(compatibility_mode)) {
    return res.status(400).json({ error: 'compatibility_mode must be either "openai-compatible" or "anthropic-compatible".' });
  }

  try {
    const encryptedKey = encrypt(upstream_api_key.trim());
    const routeRes = await query(
      `INSERT INTO proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, label, upstream_base_url, compatibility_mode, created_at`,
      [org_id, label.trim(), upstream_base_url.trim(), encryptedKey, compatibility_mode]
    );
    return res.status(201).json({ proxy_route: routeRes.rows[0] });
  } catch (err) {
    console.error('[Proxy Route Provisioning Error]:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/loop-resolutions/summary - Aggregated loop resolution metrics (Admin Only)
router.get('/loop-resolutions/summary', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const summaryRes = await query(
      `SELECT 
         COALESCE(SUM(estimated_cost_saved), 0.0)::numeric as estimated_cost_saved_total,
         COALESCE(SUM(estimated_tokens_saved), 0)::integer as estimated_tokens_saved_total,
         COUNT(*) FILTER (WHERE status = 'pending')::integer as active_loops_count
       FROM loop_resolutions
       WHERE org_id = $1 AND status != 'dismissed'`,
      [org_id]
    );

    return res.json(summaryRes.rows[0]);
  } catch (err) {
    console.error('Error fetching loop resolutions summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/proxy-routes - List proxy routes for organization (Admin Only)
router.get('/proxy-routes', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const routesRes = await query(
      `SELECT pr.id, pr.label, pr.compatibility_mode, pr.upstream_base_url, pr.created_at,
              COUNT(dk.id)::integer as developer_keys_count
       FROM proxy_routes pr
       LEFT JOIN developer_keys dk ON pr.id = dk.proxy_route_id
       WHERE pr.org_id = $1
       GROUP BY pr.id
       ORDER BY pr.created_at DESC`,
      [org_id]
    );

    return res.json(routesRes.rows);
  } catch (err) {
    console.error('Error listing proxy routes:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/proxy-routes/:id - Edit proxy route (Admin Only)
router.patch('/proxy-routes/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { label, upstream_base_url, upstream_api_key } = req.body;

  try {
    const routeCheck = await query('SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (routeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Proxy route not found.' });
    }

    let updateQuery = `UPDATE proxy_routes SET `;
    const queryParams = [];
    const setClauses = [];

    if (label !== undefined && typeof label === 'string' && label.trim() !== '') {
      queryParams.push(label.trim());
      setClauses.push(`label = $${queryParams.length}`);
    }

    if (upstream_base_url !== undefined && typeof upstream_base_url === 'string' && upstream_base_url.trim() !== '') {
      queryParams.push(upstream_base_url.trim());
      setClauses.push(`upstream_base_url = $${queryParams.length}`);
    }

    if (upstream_api_key !== undefined && typeof upstream_api_key === 'string' && upstream_api_key.trim() !== '') {
      const encryptedKey = encrypt(upstream_api_key.trim());
      queryParams.push(encryptedKey);
      setClauses.push(`encrypted_upstream_api_key = $${queryParams.length}`);
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'No valid fields provided for update.' });
    }

    queryParams.push(id, org_id);
    updateQuery += setClauses.join(', ') + ` WHERE id = $${queryParams.length - 1} AND org_id = $${queryParams.length} RETURNING id, label, compatibility_mode, upstream_base_url, created_at`;

    const updateRes = await query(updateQuery, queryParams);
    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating proxy route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/proxy-routes/:id - Delete proxy route (Admin Only)
router.delete('/proxy-routes/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const routeCheck = await query('SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (routeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Proxy route not found.' });
    }

    const keysCheck = await query('SELECT COUNT(*)::integer as key_count FROM developer_keys WHERE proxy_route_id = $1', [id]);
    if (keysCheck.rows[0].key_count > 0) {
      return res.status(400).json({
        error: 'Cannot delete route while developer keys are still linked to it. Reassign or remove those keys first.'
      });
    }

    await query('DELETE FROM proxy_routes WHERE id = $1 AND org_id = $2', [id, org_id]);
    return res.json({ message: 'Proxy route deleted successfully.' });
  } catch (err) {
    console.error('Error deleting proxy route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/developer-keys - List developer keys for organization (Admin Only)
router.get('/developer-keys', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  try {
    const keysRes = await query(
      `SELECT dk.id, u.email as developer_email, dk.api_key, dk.created_at, dk.proxy_route_id,
              pr.label as proxy_route_label
       FROM developer_keys dk
       JOIN auth.users u ON dk.user_id = u.id
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.org_id = $1
       ORDER BY dk.created_at DESC`,
      [org_id]
    );

    const maskedKeys = keysRes.rows.map(row => {
      const key = row.api_key;
      let maskedKey = 'sk-sc-dev-xxxx...';
      if (key && key.length > 15) {
        maskedKey = key.slice(0, 14) + 'xxxx...' + key.slice(-4);
      }
      return { ...row, api_key: maskedKey };
    });

    return res.json(maskedKeys);
  } catch (err) {
    console.error('Error listing developer keys:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/developer-keys/:id/reassign - Reassign key to a different proxy route (Admin Only)
router.patch('/developer-keys/:id/reassign', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { proxy_route_id } = req.body;

  if (!proxy_route_id) {
    return res.status(400).json({ error: 'proxy_route_id is required.' });
  }

  try {
    const keyCheck = await query('SELECT id FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    const routeCheck = await query('SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2', [proxy_route_id, org_id]);
    if (routeCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid proxy_route_id for this organization.' });
    }

    const reassignRes = await query(
      `UPDATE developer_keys
       SET proxy_route_id = $1
       WHERE id = $2 AND org_id = $3
       RETURNING id, user_id, proxy_route_id`,
      [proxy_route_id, id, org_id]
    );

    return res.json(reassignRes.rows[0]);
  } catch (err) {
    console.error('Error reassigning developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer-keys - Create developer key (Admin Only)
router.post('/developer-keys', requireAuth, requireAdmin, async (req, res) => {
  const { user_id, proxy_route_id } = req.body;
  const org_id = req.user.orgId;

  if (!user_id) {
    return res.status(400).json({ error: 'user_id is required.' });
  }
  if (!proxy_route_id) {
    return res.status(400).json({ error: 'proxy_route_id is required.' });
  }

  try {
    const routeCheck = await query('SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2', [proxy_route_id, org_id]);
    if (routeCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid proxy_route_id for this organization.' });
    }

    const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');
    const devKeyRes = await query(
      `INSERT INTO developer_keys (org_id, user_id, api_key, proxy_route_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, user_id, api_key, created_at, proxy_route_id`,
      [org_id, user_id, virtualKey, proxy_route_id]
    );

    return res.status(201).json(devKeyRes.rows[0]);
  } catch (err) {
    console.error('Error creating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer-keys/:id/rotate - Rotate developer key (Admin Only)
router.post('/developer-keys/:id/rotate', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const keyCheck = await query('SELECT id FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');
    const rotateRes = await query(
      `UPDATE developer_keys
       SET api_key = $1
       WHERE id = $2 AND org_id = $3
       RETURNING id, user_id, api_key, created_at, proxy_route_id`,
      [virtualKey, id, org_id]
    );

    return res.json(rotateRes.rows[0]);
  } catch (err) {
    console.error('Error rotating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/developer-keys/:id - Revoke developer key (Admin Only)
router.delete('/developer-keys/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const keyCheck = await query('SELECT id FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    await query('DELETE FROM developer_keys WHERE id = $1 AND org_id = $2', [id, org_id]);
    return res.json({ message: 'Developer key revoked successfully.' });
  } catch (err) {
    console.error('Error deleting developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/teams - Create team (Admin Only)
router.post('/teams', requireAuth, requireAdmin, async (req, res) => {
  const { name } = req.body;
  const org_id = req.user.orgId;

  if (!name || typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'Team name is required.' });
  }

  try {
    const teamRes = await query(
      `INSERT INTO teams (org_id, name)
       VALUES ($1, $2)
       RETURNING id, org_id, name, created_at`,
      [org_id, name.trim()]
    );
    return res.status(201).json(teamRes.rows[0]);
  } catch (err) {
    console.error('Error creating team:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/teams - Teams overview (Admin Only)
router.get('/teams', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const teamsRes = await query(
      `SELECT t.id as team_id, t.name as team_name, t.created_at,
              COUNT(DISTINCT dk.id)::integer as member_count
       FROM teams t
       LEFT JOIN developer_keys dk ON t.id = dk.team_id
       WHERE t.org_id = $1
       GROUP BY t.id, t.name, t.created_at
       ORDER BY t.name ASC`,
      [org_id]
    );

    return res.json(teamsRes.rows);
  } catch (err) {
    console.error('Error listing teams:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/teams/:id/members - Team members directory (Admin Only)
router.get('/teams/:id/members', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const membersRes = await query(
      `SELECT dk.id as developer_key_id, u.email as developer_email, dk.api_key,
              pr.label as proxy_route_label
       FROM developer_keys dk
       JOIN auth.users u ON dk.user_id = u.id
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.team_id = $1 AND dk.org_id = $2`,
      [id, org_id]
    );

    return res.json({ team_id: id, members: membersRes.rows });
  } catch (err) {
    console.error('Error fetching team members:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/team-routes - Assign route to team (Admin Only)
router.post('/team-routes', requireAuth, requireAdmin, async (req, res) => {
  const { team_id, proxy_route_id } = req.body;

  if (!team_id || !proxy_route_id) {
    return res.status(400).json({ error: 'team_id and proxy_route_id are required.' });
  }

  try {
    await query(
      `INSERT INTO team_routes (team_id, proxy_route_id)
       VALUES ($1, $2)
       ON CONFLICT (team_id, proxy_route_id) DO NOTHING`,
      [team_id, proxy_route_id]
    );
    return res.status(201).json({ message: 'Route assigned to team.' });
  } catch (err) {
    console.error('Error assigning team route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/team-routes - Unassign route from team (Admin Only)
router.delete('/team-routes', requireAuth, requireAdmin, async (req, res) => {
  const { team_id, proxy_route_id } = req.body;

  if (!team_id || !proxy_route_id) {
    return res.status(400).json({ error: 'team_id and proxy_route_id are required.' });
  }

  try {
    await query(
      `DELETE FROM team_routes WHERE team_id = $1 AND proxy_route_id = $2`,
      [team_id, proxy_route_id]
    );
    return res.json({ message: 'Route unassigned from team.' });
  } catch (err) {
    console.error('Error unassigning team route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/team-usage-summary - Usage metrics aggregated per key (Admin Only)
router.get('/team-usage-summary', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const summaryRes = await query(
      `SELECT dk.id as developer_key_id, u.email as developer_email,
              COALESCE(SUM(pl.input_tokens + pl.output_tokens), 0)::bigint as tokens_used
       FROM developer_keys dk
       JOIN auth.users u ON dk.user_id = u.id
       LEFT JOIN prompt_logs pl ON dk.id = pl.developer_key_id
       WHERE dk.org_id = $1
       GROUP BY dk.id, u.email`,
      [org_id]
    );

    return res.json(summaryRes.rows);
  } catch (err) {
    console.error('Error fetching team usage summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/loop-resolutions - List loop resolutions (Admin Only)
router.get('/loop-resolutions', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  try {
    const loopsRes = await query(
      `SELECT lr.id, lr.session_id, lr.project_name, lr.flagged_at::text as flagged_at, 
              lr.loop_details, lr.resolved_prompt, lr.failed_reason, 
              lr.estimated_tokens_saved::bigint as estimated_tokens_saved, 
              lr.estimated_cost_saved::numeric as estimated_cost_saved, 
              lr.status, u.email as developer_email
       FROM loop_resolutions lr
       JOIN developer_keys dk ON lr.developer_key_id = dk.id
       JOIN auth.users u ON dk.user_id = u.id
       WHERE lr.org_id = $1 AND lr.status != 'dismissed'
       ORDER BY lr.flagged_at DESC`,
      [org_id]
    );
    return res.json(loopsRes.rows);
  } catch (err) {
    console.error('Error fetching loop resolutions:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/loop-resolutions/:id - Dismiss loop resolution (Admin Only)
router.patch('/loop-resolutions/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { status } = req.body;

  if (status !== 'dismissed') {
    return res.status(400).json({ error: 'Invalid status update. Only "dismissed" is allowed.' });
  }

  try {
    const updateRes = await query(
      `UPDATE loop_resolutions SET status = $1 WHERE id = $2 AND org_id = $3 RETURNING id, status`,
      [status, id, org_id]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'Loop resolution not found.' });
    }

    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating loop resolution status:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/org-settings/budget-threshold - Fetch budget threshold (Admin Only)
router.get('/org-settings/budget-threshold', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  try {
    const orgRes = await query('SELECT budget_threshold_usd::numeric as budget_threshold_usd FROM organizations WHERE id = $1', [org_id]);
    if (orgRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }
    return res.json(orgRes.rows[0]);
  } catch (err) {
    console.error('Error fetching budget threshold:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/org-settings/budget-threshold - Update budget threshold (Admin Only)
router.post('/org-settings/budget-threshold', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  const { budget_threshold_usd } = req.body;

  if (budget_threshold_usd === undefined || isNaN(parseFloat(budget_threshold_usd))) {
    return res.status(400).json({ error: 'budget_threshold_usd is required and must be a number.' });
  }

  try {
    const updateRes = await query(
      `UPDATE organizations SET budget_threshold_usd = $1 WHERE id = $2 RETURNING id, budget_threshold_usd::numeric as budget_threshold_usd`,
      [parseFloat(budget_threshold_usd), org_id]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating budget threshold:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/dashboard/rollup - Org-wide spend rollup (Admin Only)
router.get('/dashboard/rollup', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const infraRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1', [org_id]);
    const manualRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1', [org_id]);
    const proxyRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1', [org_id]);
    const savingsRes = await query('SELECT COALESCE(SUM(estimated_cost_saved), 0)::numeric as savings_total FROM loop_resolutions WHERE org_id = $1 AND status != \'dismissed\'', [org_id]);
    const routesRes = await query('SELECT COUNT(*)::integer as routes_count FROM proxy_routes WHERE org_id = $1', [org_id]);
    const teamsRes = await query('SELECT COUNT(*)::integer as teams_count FROM teams WHERE org_id = $1', [org_id]);

    const plane1Spend = Number(infraRes.rows[0].plane1_spend) + Number(manualRes.rows[0].manual_spend);
    const plane2Spend = Number(proxyRes.rows[0].plane2_spend);
    const totalSpend = plane1Spend + plane2Spend;

    return res.json({
      total_spend: Number(totalSpend.toFixed(6)),
      plane1_spend: Number(plane1Spend.toFixed(6)),
      plane2_spend: Number(plane2Spend.toFixed(6)),
      estimated_savings_total: Number(Number(savingsRes.rows[0].savings_total).toFixed(6)),
      routes_count: routesRes.rows[0].routes_count,
      teams_count: teamsRes.rows[0].teams_count
    });
  } catch (err) {
    console.error('Error fetching dashboard rollup:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// =====================================================================
// DEVELOPER PORTAL ENDPOINTS (Accessible to Developer-role users)
// =====================================================================

// GET /api/developer/key-details - Fetch logged-in developer's key details & proxy base URL
router.get('/developer/key-details', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;

  try {
    const keyRes = await query(
      `SELECT dk.id, dk.api_key, dk.created_at, pr.label as proxy_route_label, 
              pr.compatibility_mode, pr.upstream_base_url
       FROM developer_keys dk
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.user_id = $1 AND dk.org_id = $2
       LIMIT 1`,
      [userId, orgId]
    );

    if (keyRes.rows.length === 0) {
      return res.status(404).json({ error: 'No virtual developer key found for this user.' });
    }

    const keyData = keyRes.rows[0];
    const proxyBaseUrl = `${req.protocol}://${req.get('host')}/api/proxy/${keyData.compatibility_mode || 'openai-compatible'}`;

    return res.json({
      key_id: keyData.id,
      api_key: keyData.api_key,
      proxy_route_label: keyData.proxy_route_label,
      compatibility_mode: keyData.compatibility_mode,
      proxy_base_url: proxyBaseUrl,
      created_at: keyData.created_at
    });
  } catch (err) {
    console.error('Error fetching developer key details:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer/rotate-key - Developer rotates their own key
router.post('/developer/rotate-key', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;

  try {
    const keyCheck = await query('SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2', [userId, orgId]);
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'No developer key found to rotate.' });
    }

    const newKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');
    const updateRes = await query(
      `UPDATE developer_keys SET api_key = $1 WHERE user_id = $2 AND org_id = $3 RETURNING id, api_key, created_at`,
      [newKey, userId, orgId]
    );

    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error rotating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/developer/usage - Fetch logged-in developer's own token usage metrics
router.get('/developer/usage', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;

  try {
    const keyRes = await query('SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2', [userId, orgId]);
    if (keyRes.rows.length === 0) {
      return res.json({ tokens_used: 0, tokens_wasted: 0, cost_wasted: 0.0, waste_pct: 0.0 });
    }
    const devKeyId = keyRes.rows[0].id;

    const usageRes = await query(
      `SELECT COALESCE(SUM(input_tokens + output_tokens), 0)::bigint as tokens_used
       FROM prompt_logs WHERE developer_key_id = $1 AND org_id = $2`,
      [devKeyId, orgId]
    );

    const wasteRes = await query(
      `SELECT COALESCE(SUM(estimated_tokens_saved), 0)::bigint as tokens_wasted,
              COALESCE(SUM(estimated_cost_saved), 0.0)::numeric as cost_wasted
       FROM loop_resolutions WHERE developer_key_id = $1 AND org_id = $2 AND status != 'dismissed'`,
      [devKeyId, orgId]
    );

    const tokensUsed = Number(usageRes.rows[0].tokens_used);
    const tokensWasted = Number(wasteRes.rows[0].tokens_wasted);
    const costWasted = Number(wasteRes.rows[0].cost_wasted);
    const wastePct = tokensUsed === 0 ? 0.0 : Number((tokensWasted / tokensUsed * 100).toFixed(2));

    return res.json({
      tokens_used: tokensUsed,
      tokens_wasted: tokensWasted,
      cost_wasted: Number(costWasted.toFixed(6)),
      waste_pct: wastePct
    });
  } catch (err) {
    console.error('Error fetching developer usage:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/developer/suggestions - Fetch logged-in developer's own loop resolution suggestions
router.get('/developer/suggestions', requireAuth, async (req, res) => {
  const userId = req.user.userId;
  const orgId = req.user.orgId;

  try {
    const keyRes = await query('SELECT id FROM developer_keys WHERE user_id = $1 AND org_id = $2', [userId, orgId]);
    if (keyRes.rows.length === 0) {
      return res.json([]);
    }
    const devKeyId = keyRes.rows[0].id;

    const suggestionsRes = await query(
      `SELECT id, session_id, project_name, flagged_at::text as flagged_at, 
              loop_details, resolved_prompt, failed_reason, 
              estimated_tokens_saved::bigint as estimated_tokens_saved, 
              estimated_cost_saved::numeric as estimated_cost_saved, status
       FROM loop_resolutions
       WHERE developer_key_id = $1 AND org_id = $2
       ORDER BY flagged_at DESC`,
      [devKeyId, orgId]
    );

    return res.json(suggestionsRes.rows);
  } catch (err) {
    console.error('Error fetching developer suggestions:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
