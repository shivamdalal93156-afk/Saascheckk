import express from 'express';
import { query } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// POST /api/organizations - Create an organization (Admin Only)
router.post('/organizations', requireAuth, requireAdmin, async (req, res) => {
  const { name } = req.body;

  if (!name || typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'Organization name is required.' });
  }

  try {
    const dbRes = await query(
      'INSERT INTO organizations (name, owner_id) VALUES ($1, $2) RETURNING id',
      [name.trim(), req.user.userId]
    );
    return res.status(201).json({ id: dbRes.rows[0].id });
  } catch (err) {
    console.error('Error creating organization:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
