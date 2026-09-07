import express from 'express';
import { query } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// GET /api/usage - List token usage logs for organization (Admin Only)
router.get('/usage', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;
  const limit = parseInt(req.query.limit, 10) || 200;
  const offset = parseInt(req.query.offset, 10) || 0;

  try {
    const dbRes = await query(
      `SELECT 
         id, org_id, integration_id, provider, provider_workspace_id, provider_key_id, 
         model, date_bucket::text, input_tokens, output_tokens, cost_usd, fetched_at
       FROM provider_usage
       WHERE org_id = $1
       ORDER BY date_bucket DESC, provider ASC
       LIMIT $2 OFFSET $3`,
      [org_id, limit, offset]
    );

    return res.json(dbRes.rows);
  } catch (err) {
    console.error('Error fetching usage data:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
