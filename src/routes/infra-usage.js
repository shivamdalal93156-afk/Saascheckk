import express from 'express';
import { query } from '../config/db.js';

const router = express.Router();

// GET /api/infra-usage?org_id=... - Fetch aggregated infrastructure usage logs
router.get('/infra-usage', async (req, res) => {
  const { org_id } = req.query;

  if (!org_id) {
    return res.status(400).json({ error: 'org_id parameter is required.' });
  }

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
