import express from 'express';
import { query } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { getFounderWasteSummary } from '../services/wasteLedgerService.js';
import { getLatestWeeklyInsights, generateWeeklySpendSummaryReport } from '../services/weeklyDigestService.js';
import { getCachedData, setCachedData, invalidateOrgCache } from '../utils/backendCache.js';
import { getApplicableTaskCap, invalidateOrgCapCache, getComputedDefaultCap } from '../services/spendGuard.js';

const router = express.Router();

// GET /api/organization/daily-digest - Fetch Weekly Spend Summary Digest for PDF export
router.get('/organization/daily-digest', requireAuth, async (req, res) => {
  const orgId = req.user.orgId;
  try {
    const report = await generateWeeklySpendSummaryReport(orgId);
    return res.json(report);
  } catch (err) {
    console.error('Error generating weekly spend summary digest:', err.message);
    return res.status(500).json({ error: 'Failed to generate weekly spend summary digest.' });
  }
});

// GET /api/organization/weekly-insights - Fetch latest schema-grounded AI insights digest
router.get('/organization/weekly-insights', requireAuth, async (req, res) => {
  const orgId = req.user.orgId;
  const cacheKey = `${orgId}:weekly-insights`;
  const cached = getCachedData(cacheKey);
  if (cached) return res.json(cached);

  try {
    const insights = await getLatestWeeklyInsights(orgId);
    const result = insights || { grounded_claims_json: [], total_waste_analyzed_usd: 0 };
    setCachedData(cacheKey, result);
    return res.json(result);
  } catch (err) {
    console.error('Error fetching weekly insights:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/organization/waste-summary - Fetch founder-facing 3-bucket waste summary
// NOTE: Currently unused by any frontend route since total_saved was merged directly into /api/dashboard/rollup.
// Retained in backend in case waste_detected_usd or structural_overhead_usd are re-enabled in future audits.
router.get('/organization/waste-summary', requireAuth, async (req, res) => {
  const orgId = req.user.orgId;
  const timeframe = req.query.timeframe || 'all';
  const cacheKey = `${orgId}:waste-summary:${timeframe}`;
  const cached = getCachedData(cacheKey);
  if (cached) return res.json(cached);

  try {
    const summary = await getFounderWasteSummary(orgId, timeframe);
    setCachedData(cacheKey, summary);
    return res.json(summary);
  } catch (err) {
    console.error('Error fetching waste summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/organization/details - Fetch current user organization info (including account_type)
router.get('/organization/details', requireAuth, async (req, res) => {
  const orgId = req.user.orgId;
  try {
    const orgRes = await query(
      `SELECT id, name, owner_id, COALESCE(account_type, 'organisation') as account_type, budget_threshold_usd, created_at
       FROM organizations WHERE id = $1`,
      [orgId]
    );

    if (orgRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    return res.json(orgRes.rows[0]);
  } catch (err) {
    console.error('Error fetching organization details:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/organizations - Create an organization (Admin Only)
router.post('/organizations', requireAuth, requireAdmin, async (req, res) => {
  const { name, account_type = 'organisation' } = req.body;

  if (!name || typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'Organization name is required.' });
  }

  try {
    const dbRes = await query(
      'INSERT INTO organizations (name, owner_id, account_type, cache_eligible, cache_breakpoint_optimizer, diff_context_reconstruction, context_compaction) VALUES ($1, $2, $3, true, true, true, true) RETURNING id, account_type',
      [name.trim(), req.user.userId, account_type === 'single_person' ? 'single_person' : 'organisation']
    );
    const newOrgId = dbRes.rows[0].id;

    // Auto-provision org-level fallback model routing preference (enabled = true)
    await query(
      `INSERT INTO public.model_routing_preferences (org_id, developer_key_id, enabled, shadow_enabled)
       VALUES ($1, NULL, true, false)
       ON CONFLICT (org_id) WHERE developer_key_id IS NULL DO NOTHING`,
      [newOrgId]
    );

    return res.status(201).json(dbRes.rows[0]);
  } catch (err) {
    console.error('Error creating organization:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/organization/convert - Convert single_person workspace to organisation
router.post('/organization/convert', requireAuth, requireAdmin, async (req, res) => {
  const orgId = req.user.orgId;
  const { name } = req.body;

  if (!name || typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'Valid organization name is required.' });
  }

  try {
    // 1. Verify current account_type
    const checkRes = await query(`SELECT account_type FROM organizations WHERE id = $1`, [orgId]);
    if (checkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    if (checkRes.rows[0].account_type === 'organisation') {
      return res.status(400).json({ error: 'This workspace is already an Organisation account.' });
    }

    // 2. Convert to organisation
    const updateRes = await query(
      `UPDATE organizations 
       SET account_type = 'organisation', name = $1 
       WHERE id = $2 
       RETURNING id, name, account_type`,
      [name.trim(), orgId]
    );

    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error converting organization:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/alerts/notifications - Fetch loop alerts and budget threshold breaches
router.get('/alerts/notifications', requireAuth, async (req, res) => {
  const orgId = req.user.orgId;
  try {
    const notifications = [];

    // 1. Fetch budget threshold and spend totals in a single CTE query
    const budgetRes = await query(
      `WITH org AS (
         SELECT name, budget_threshold_usd::numeric as budget_threshold_usd 
         FROM organizations 
         WHERE id = $1
       ),
       proxy AS (
         SELECT COALESCE(SUM(cost_usd), 0)::numeric as proxy_total 
         FROM prompt_logs 
         WHERE org_id = $1
       ),
       manual AS (
         SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_total 
         FROM manual_spend 
         WHERE org_id = $1
       )
       SELECT org.name, org.budget_threshold_usd, proxy.proxy_total, manual.manual_total
       FROM org, proxy, manual`,
      [orgId]
    );

    if (budgetRes.rows.length > 0) {
      const { name, budget_threshold_usd, proxy_total, manual_total } = budgetRes.rows[0];
      const threshold = parseFloat(budget_threshold_usd || 0);

      if (threshold > 0) {
        const proxyTotal = parseFloat(proxy_total || 0);
        const manualTotal = parseFloat(manual_total || 0);
        const totalSpend = proxyTotal + manualTotal;

        if (totalSpend > threshold) {
          notifications.push({
            id: `budget-breach-${orgId}`,
            type: 'budget_breach',
            title: 'Budget Limit Exceeded',
            message: `Workspace "${name}" total spend ($${totalSpend.toFixed(2)}) has exceeded your threshold of $${threshold.toFixed(2)}.`,
            timestamp: new Date().toISOString(),
            read: false
          });
        }
      }
    }

    // 2. Fetch Runaway Spend Guard task spend cap alerts (Shadow Mode Informational Alerts)
    const taskAlertsRes = await query(
      `SELECT DISTINCT ON (s.task_id)
         s.id,
         s.task_id,
         s.running_task_spend_usd,
         s.applicable_cap_usd,
         s.cap_source,
         s.created_at,
         t.root_user_signature,
         t.alert_sent_at
       FROM public.shadow_spend_guard_log s
       LEFT JOIN public.task_spend_ledger t ON t.org_id = s.org_id AND t.task_id = s.task_id
       WHERE s.org_id = $1 AND s.would_block = true
       ORDER BY s.task_id, s.created_at DESC
       LIMIT 10`,
      [orgId]
    );

    taskAlertsRes.rows.forEach(row => {
      const spend = Number(row.running_task_spend_usd || 0).toFixed(2);
      const cap = Number(row.applicable_cap_usd || 0).toFixed(2);
      const capLabel = row.cap_source === 'derived_from_p95' ? 'P95 dynamic cap' : 'default safety cap';
      const rootSnippet = row.root_user_signature ? ` ("${row.root_user_signature.slice(0, 45)}...")` : '';

      notifications.push({
        id: `spend-guard-${row.task_id}`,
        type: 'task_cap_exceeded',
        title: 'Task Spend Cap Exceeded (Informational)',
        message: `Task "${row.task_id}"${rootSnippet} reached $${spend}, crossing its ${capLabel} of $${cap}. Informational only: no requests were blocked.`,
        timestamp: row.alert_sent_at || row.created_at,
        read: false,
        metadata: {
          taskId: row.task_id,
          runningSpend: Number(row.running_task_spend_usd),
          applicableCap: Number(row.applicable_cap_usd),
          capSource: row.cap_source,
          wouldBlock: true,
          isBlocked: false
        }
      });
    });

    // Sort by timestamp descending
    notifications.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    return res.json({ notifications });
  } catch (err) {
    console.error('Error fetching alerts notifications:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/members/assignee-options - Fetch all people and teams for assignment dropdown
router.get('/members/assignee-options', requireAuth, async (req, res) => {
  const orgId = req.user.orgId;
  try {
    // 1. Fetch people (users) in this organization from team_members
    const peopleRes = await query(
      `SELECT DISTINCT u.id, u.email,
              COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as name
       FROM auth.users u
       JOIN team_members tm ON u.id = tm.user_id
       WHERE tm.org_id = $1`,
      [orgId]
    );

    // 2. Fetch teams in this organization
    const teamsRes = await query(
      `SELECT id, name FROM teams WHERE org_id = $1 ORDER BY name ASC`,
      [orgId]
    );

    return res.json({
      people: peopleRes.rows,
      teams: teamsRes.rows
    });
  } catch (err) {
    console.error('Error fetching assignee-options details:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/teams/:teamId/members - Idempotently add member to a team (Admin Only)
router.post('/teams/:teamId/members', requireAuth, requireAdmin, async (req, res) => {
  const { teamId } = req.params;
  const { userId } = req.body;
  const orgId = req.user.orgId;

  if (!userId) {
    return res.status(400).json({ error: 'userId is required.' });
  }

  try {
    // 1. Verify team belongs to tenant org
    const teamCheck = await query('SELECT id, name FROM teams WHERE id = $1 AND org_id = $2', [teamId, orgId]);
    if (teamCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Team not found in this organization.' });
    }

    // 2. Verify user belongs to tenant org
    const userCheck = await query(
      'SELECT user_id, app_role FROM public.user_roles WHERE user_id = $1 AND workspace_id = $2 LIMIT 1',
      [userId, orgId]
    );
    if (userCheck.rows.length === 0) {
      return res.status(404).json({ error: 'User is not a member of this organization.' });
    }

    const role = userCheck.rows[0].app_role === 'admin' ? 'admin' : 'member';

    // 3. Idempotently insert into team_members
    await query(
      `INSERT INTO team_members (org_id, user_id, role, team_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (team_id, user_id) DO NOTHING`,
      [orgId, userId, role, teamId]
    );

    invalidateOrgCache(orgId);
    return res.json({ success: true, message: 'Member added to team successfully.' });
  } catch (err) {
    console.error('Error adding member to team:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/teams/:teamId/members/:userId - Remove member from team (Admin Only)
router.delete('/teams/:teamId/members/:userId', requireAuth, requireAdmin, async (req, res) => {
  const { teamId, userId } = req.params;
  const orgId = req.user.orgId;

  try {
    await query(
      'DELETE FROM team_members WHERE org_id = $1 AND team_id = $2 AND user_id = $3',
      [orgId, teamId, userId]
    );
    invalidateOrgCache(orgId);
    return res.json({ success: true, message: 'Member removed from team.' });
  } catch (err) {
    console.error('Error removing member from team:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/members/budgets - Fetch all employees and their budgets/spend
router.get('/members/budgets', requireAuth, requireAdmin, async (req, res) => {
  const orgId = req.user.orgId;
  try {
    const queryStr = `
      WITH UserProxySpend AS (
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
      ORDER BY name ASC;
    `;
    
    const membersRes = await query(queryStr, [orgId]);
    return res.json(membersRes.rows);
  } catch (err) {
    console.error('Error fetching member budgets:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PUT /api/members/:userId/budget - Update an employee's budget limit and enforcement mode
router.put('/members/:userId/budget', requireAuth, requireAdmin, async (req, res) => {
  const orgId = req.user.orgId;
  const { userId } = req.params;
  const { budget_limit, enforcement_mode } = req.body;

  try {
    const updateRes = await query(
      `UPDATE user_roles 
       SET budget_limit = $1, 
           enforcement_mode = $2,
           last_budget_alert_sent_at = NULL
       WHERE user_id = $3 AND workspace_id = $4
       RETURNING user_id, budget_limit, enforcement_mode`,
      [budget_limit !== '' && budget_limit !== null ? budget_limit : null, enforcement_mode || 'block', userId, orgId]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found in organization.' });
    }

    // Invalidate org cache to reflect new budgets if needed
    invalidateOrgCache(orgId);

    return res.json({ success: true, budget: updateRes.rows[0] });
  } catch (err) {
    console.error('Error updating member budget:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/org-settings/budget-summary - Unified spend vs budget data for org and employees (Admin Only)
router.get('/org-settings/budget-summary', requireAuth, requireAdmin, async (req, res) => {
  const orgId = req.user.orgId || req.user.org_id;
  try {
    // 1. Fetch Org Settings & Threshold
    const orgRes = await query(
      'SELECT budget_threshold_usd::numeric as budget_threshold_usd, enforcement_mode FROM organizations WHERE id = $1',
      [orgId]
    );
    if (orgRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }
    const { budget_threshold_usd, enforcement_mode } = orgRes.rows[0];

    // 2. Fetch Org Total Spend (infra_usage + manual_spend + prompt_logs)
    const infraRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1', [orgId]);
    const manualRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1', [orgId]);
    const proxyRes = await query('SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1', [orgId]);
    const currentSpend = Number(infraRes.rows[0].plane1_spend) + Number(manualRes.rows[0].manual_spend) + Number(proxyRes.rows[0].plane2_spend);

    // 3. Fetch Employees with Budgets & Individual Spend
    const queryStr = `
      WITH UserProxySpend AS (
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
        ur.budget_limit::numeric as budget_limit,
        ur.enforcement_mode,
        (COALESCE(ups.proxy_spend, 0) + COALESCE(ums.manual_spend, 0))::numeric as total_spend
      FROM auth.users u
      JOIN user_roles ur ON u.id = ur.user_id AND ur.workspace_id = $1
      LEFT JOIN UserProxySpend ups ON u.id = ups.user_id
      LEFT JOIN UserManualSpend ums ON u.id = ums.user_id
      ORDER BY name ASC;
    `;
    const membersRes = await query(queryStr, [orgId]);

    return res.json({
      org: {
        current_spend: currentSpend,
        budget_threshold_usd: budget_threshold_usd !== null ? parseFloat(budget_threshold_usd) : null,
        enforcement_mode: enforcement_mode || 'alert_only'
      },
      employees: membersRes.rows.map(r => ({
        user_id: r.user_id,
        name: r.name,
        email: r.email,
        budget_limit: r.budget_limit !== null ? parseFloat(r.budget_limit) : null,
        enforcement_mode: r.enforcement_mode || 'block',
        total_spend: parseFloat(r.total_spend || 0)
      }))
    });
  } catch (err) {
    console.error('Error fetching budget summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/org-settings/task-spend-cap - Fetch current effective task cap and manual override
router.get('/org-settings/task-spend-cap', requireAuth, async (req, res) => {
  const orgId = req.user.orgId || req.user.org_id;
  try {
    const orgRes = await query(
      'SELECT manual_task_cap_usd::numeric as manual_task_cap_usd FROM organizations WHERE id = $1',
      [orgId]
    );
    if (orgRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    const manualCapRaw = orgRes.rows[0].manual_task_cap_usd;
    const manualCap = manualCapRaw !== null && manualCapRaw !== undefined ? parseFloat(manualCapRaw) : null;
    const capInfo = await getApplicableTaskCap(orgId);
    const computedDef = await getComputedDefaultCap(orgId);

    return res.json({
      org_id: orgId,
      manual_task_cap_usd: manualCap,
      effective_cap_usd: capInfo.proposedCapUsd,
      applicable_cap_usd: capInfo.proposedCapUsd,
      computed_default_cap_usd: computedDef.proposedCapUsd,
      cap_source: capInfo.strategy,
      is_manual_override: Boolean(capInfo.isManualOverride),
      justification: capInfo.justification || ''
    });
  } catch (err) {
    console.error('Error fetching task spend cap:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PUT /api/org-settings/task-spend-cap - Set or clear manual task cap override
router.put('/org-settings/task-spend-cap', requireAuth, requireAdmin, async (req, res) => {
  const orgId = req.user.orgId || req.user.org_id;
  const { manual_task_cap_usd } = req.body;

  let parsedCap = null;
  if (manual_task_cap_usd !== null && manual_task_cap_usd !== undefined && manual_task_cap_usd !== '') {
    const val = parseFloat(manual_task_cap_usd);
    if (isNaN(val) || val <= 0) {
      return res.status(400).json({ error: 'manual_task_cap_usd must be a positive number or null to clear.' });
    }
    parsedCap = Math.round(val * 100) / 100;
  }

  try {
    const updateRes = await query(
      `UPDATE organizations
       SET manual_task_cap_usd = $1
       WHERE id = $2
       RETURNING id, manual_task_cap_usd::numeric as manual_task_cap_usd`,
      [parsedCap, orgId]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    // Invalidate memory cache so next request picks up new cap immediately
    invalidateOrgCapCache(orgId);

    const capInfo = await getApplicableTaskCap(orgId);
    const computedDef = await getComputedDefaultCap(orgId);

    return res.json({
      success: true,
      manual_task_cap_usd: updateRes.rows[0].manual_task_cap_usd !== null ? parseFloat(updateRes.rows[0].manual_task_cap_usd) : null,
      effective_cap_usd: capInfo.proposedCapUsd,
      applicable_cap_usd: capInfo.proposedCapUsd,
      computed_default_cap_usd: computedDef.proposedCapUsd,
      cap_source: capInfo.strategy,
      is_manual_override: Boolean(capInfo.isManualOverride),
      justification: capInfo.justification || ''
    });
  } catch (err) {
    console.error('Error updating task spend cap:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
