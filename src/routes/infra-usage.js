import express from 'express';
import { query } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// GET /api/infra-usage - Fetch aggregated infrastructure usage logs for the authenticated organization
router.get('/infra-usage', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const dbRes = await query(
      `SELECT 
         id,
         provider,
         resource_or_sku,
         date_bucket::text as date_bucket,
         quantity::numeric as quantity,
         unit,
         cost_usd::numeric as cost_usd,
         cost_is_estimated,
         fetched_at
       FROM infra_usage
       WHERE org_id = $1
       ORDER BY date_bucket DESC, resource_or_sku ASC`,
      [org_id]
    );
    return res.json(dbRes.rows);
  } catch (err) {
    console.error('Error fetching infra usage data:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
