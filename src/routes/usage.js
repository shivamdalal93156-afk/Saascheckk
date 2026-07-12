import express from 'express';
import { query } from '../config/db.js';

const router = express.Router();

// GET /api/usage?org_id=... - Fetch aggregated usage rows for an organization
router.get('/usage', async (req, res) => {
  const { org_id } = req.query;

  if (!org_id) {
    return res.status(400).json({ error: 'org_id parameter is required.' });
  }

  try {
    const dbRes = await query(
      `SELECT 
         id,
         provider,
         provider_workspace_id,
         provider_key_id,
         model,
         date_bucket::text as date_bucket,
         input_tokens::text as input_tokens,
         output_tokens::text as output_tokens,
         cost_usd::numeric as cost_usd,
         fetched_at
       FROM provider_usage
       WHERE org_id = $1
       ORDER BY date_bucket DESC, model ASC`,
      [org_id]
    );
    return res.json(dbRes.rows);
  } catch (err) {
    console.error('Error fetching usage data:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
