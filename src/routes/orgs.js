import express from 'express';
import { query } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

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
      'INSERT INTO organizations (name, owner_id, account_type) VALUES ($1, $2, $3) RETURNING id, account_type',
      [name.trim(), req.user.userId, account_type === 'single_person' ? 'single_person' : 'organisation']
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

export default router;
