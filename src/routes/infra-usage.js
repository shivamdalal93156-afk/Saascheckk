import express from 'express';
import { query } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// GET /api/infra-usage - List infra usage logs for organization (Admin Only)
router.get('/infra-usage', requireAuth, requireAdmin, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const dbRes = await query(
      `SELECT 
         id, org_id, integration_id, provider, resource_or_sku as service_name, 
         date_bucket::text, quantity, unit, cost_usd, raw_response_json, fetched_at
       FROM infra_usage
       WHERE org_id = $1
       ORDER BY date_bucket DESC, provider ASC`,
      [org_id]
    );

    return res.json(dbRes.rows);
  } catch (err) {
    console.error('Error fetching infra usage data:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
