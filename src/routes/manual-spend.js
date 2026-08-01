import express from 'express';
import { query } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { invalidateOrgCache } from '../utils/backendCache.js';

const router = express.Router();

// POST /api/manual-spend - Insert or update manual spend tracking record for the authenticated organization
router.post('/manual-spend', requireAuth, requireAdmin, async (req, res) => {
  const { provider, date_bucket, cost_usd, quantity, unit, description, assignee_type, assignee_id } = req.body;
  const org_id = req.user.orgId;

  if (!provider) {
    return res.status(400).json({ error: 'provider is required.' });
  }
  if (!date_bucket) {
    return res.status(400).json({ error: 'date_bucket (YYYY-MM-DD) is required.' });
  }

  const cost = Number(cost_usd || 0);
  const qty = Number(quantity || 0);

  try {
    let userId = null;
    let teamId = null;

    if (assignee_type === 'team' && assignee_id) {
      const teamCheck = await query('SELECT id FROM teams WHERE id = $1 AND org_id = $2', [assignee_id, org_id]);
      if (teamCheck.rows.length === 0) {
        return res.status(400).json({ error: 'Invalid team assignee. Team not found.' });
      }
      teamId = assignee_id;
    } else if (assignee_id) {
      const userCheck = await query('SELECT id FROM auth.users WHERE id = $1', [assignee_id]);
      if (userCheck.rows.length === 0) {
        return res.status(400).json({ error: 'Invalid user assignee. User not found.' });
      }
      userId = assignee_id;
    } else {
      // Default to current user
      userId = req.user.userId;
    }

    const dbRes = await query(
      `INSERT INTO manual_spend (
         org_id, provider, date_bucket, cost_usd, quantity, unit, description, user_id, team_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (org_id, provider, date_bucket)
       DO UPDATE SET
         cost_usd = EXCLUDED.cost_usd,
         quantity = EXCLUDED.quantity,
         unit = EXCLUDED.unit,
         description = EXCLUDED.description,
         user_id = EXCLUDED.user_id,
         team_id = EXCLUDED.team_id
       RETURNING id, org_id, provider, date_bucket::text, cost_usd::numeric, quantity::numeric, unit, description, user_id, team_id`,
      [org_id, provider.toLowerCase().trim(), date_bucket, cost, qty, unit || 'units', description || '', userId, teamId]
    );

    invalidateOrgCache(org_id);
    return res.status(201).json(dbRes.rows[0]);
  } catch (err) {
    console.error('Error inserting manual spend:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/manual-spend - List manual spend tracking records for the authenticated organization
router.get('/manual-spend', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const dbRes = await query(
      `SELECT id, org_id, provider, date_bucket::text, cost_usd, quantity, unit, description, created_at, user_id, team_id 
       FROM manual_spend 
       WHERE org_id = $1 
       ORDER BY date_bucket DESC`,
      [org_id]
    );
    return res.json(dbRes.rows);
  } catch (err) {
    console.error('Error listing manual spend:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/manual-spend/:id - Delete a manual spend tracking record for the authenticated organization
router.delete('/manual-spend/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const deleteRes = await query(
      'DELETE FROM manual_spend WHERE id = $1 AND org_id = $2 RETURNING id',
      [id, org_id]
    );

    if (deleteRes.rows.length === 0) {
      return res.status(404).json({ error: 'Manual spend record not found.' });
    }

    invalidateOrgCache(org_id);
    return res.json({ success: true, id: deleteRes.rows[0].id });
  } catch (err) {
    console.error('Error deleting manual spend:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
