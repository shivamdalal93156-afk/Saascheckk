import express from 'express';
import { query } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// POST /api/manual-spend - Insert or update manual spend tracking record for the authenticated organization
router.post('/manual-spend', requireAuth, async (req, res) => {
  const { provider, date_bucket, cost_usd, quantity, unit, description } = req.body;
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
    const dbRes = await query(
      `INSERT INTO manual_spend (
         org_id, provider, date_bucket, cost_usd, quantity, unit, description
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (org_id, provider, date_bucket)
       DO UPDATE SET
         cost_usd = EXCLUDED.cost_usd,
         quantity = EXCLUDED.quantity,
         unit = EXCLUDED.unit,
         description = EXCLUDED.description
       RETURNING id, org_id, provider, date_bucket::text, cost_usd::numeric, quantity::numeric, unit, description`,
      [org_id, provider.toLowerCase().trim(), date_bucket, cost, qty, unit || 'units', description || '']
    );

    return res.status(201).json(dbRes.rows[0]);
  } catch (err) {
    console.error('Error inserting manual spend:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/manual-spend - List manual spend records for the authenticated organization
router.get('/manual-spend', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const dbRes = await query(
      `SELECT 
         id,
         provider,
         date_bucket::text as date_bucket,
         cost_usd::numeric as cost_usd,
         quantity::numeric as quantity,
         unit,
         description,
         created_at
       FROM manual_spend
       WHERE org_id = $1
       ORDER BY date_bucket DESC, provider ASC`,
      [org_id]
    );

    return res.json(dbRes.rows);
  } catch (err) {
    console.error('Error fetching manual spend data:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/manual-spend/:id - Delete a manual spend record for the authenticated organization
router.delete('/manual-spend/:id', requireAuth, async (req, res) => {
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

    return res.json({ success: true, id: deleteRes.rows[0].id });
  } catch (err) {
    console.error('Error deleting manual spend:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
