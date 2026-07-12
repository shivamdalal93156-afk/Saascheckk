import express from 'express';
import { query } from '../config/db.js';

const router = express.Router();

// POST /api/organizations - Create an organization (name only)
router.post('/organizations', async (req, res) => {
  const { name } = req.body;

  if (!name || typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'Organization name is required.' });
  }

  try {
    const dbRes = await query(
      'INSERT INTO organizations (name) VALUES ($1) RETURNING id',
      [name.trim()]
    );
    return res.status(201).json({ id: dbRes.rows[0].id });
  } catch (err) {
    console.error('Error creating organization:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
