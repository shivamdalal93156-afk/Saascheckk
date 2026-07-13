import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { query } from '../config/db.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is missing.');
}

// POST /api/auth/signup - Create new user and organization
router.post('/auth/signup', async (req, res) => {
  const { email, password, org_name } = req.body;

  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email is required.' });
  }
  if (!password || typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const nameOfOrg = (org_name && typeof org_name === 'string' && org_name.trim() !== '')
    ? org_name.trim()
    : `${email.split('@')[0]}'s Org`;

  try {
    // 1. Check if user already exists
    const userCheck = await query('SELECT id FROM auth.users WHERE email = $1', [email.trim().toLowerCase()]);
    if (userCheck.rows.length > 0) {
      return res.status(400).json({ error: 'User already exists.' });
    }

    // 2. Hash password and insert user
    const passwordHash = await bcrypt.hash(password, 10);
    const userInsert = await query(
      `INSERT INTO auth.users (id, email, encrypted_password, role, aud)
       VALUES (gen_random_uuid(), $1, $2, 'authenticated', 'authenticated')
       RETURNING id`,
      [email.trim().toLowerCase(), passwordHash]
    );
    const userId = userInsert.rows[0].id;

    // 3. Create organization with owner_id (sync trigger sets team_members automatically)
    const orgInsert = await query(
      `INSERT INTO organizations (id, name, owner_id)
       VALUES (gen_random_uuid(), $1, $2)
       RETURNING id`,
      [nameOfOrg, userId]
    );
    const orgId = orgInsert.rows[0].id;

    // 4. Generate JWT
    const token = jwt.sign({ userId, orgId }, JWT_SECRET, { expiresIn: '7d' });

    return res.status(201).json({ token, userId, orgId });
  } catch (err) {
    console.error('[Auth Signup Error]:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/auth/login - Authenticate user and return JWT
router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    // 1. Find user
    const userRes = await query(
      'SELECT id, encrypted_password FROM auth.users WHERE email = $1',
      [email.trim().toLowerCase()]
    );

    if (userRes.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = userRes.rows[0];

    // 2. Compare password
    const isMatch = await bcrypt.compare(password, user.encrypted_password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // 3. Get user organization
    const memberRes = await query(
      'SELECT org_id FROM team_members WHERE user_id = $1 LIMIT 1',
      [user.id]
    );

    let orgId;
    if (memberRes.rows.length > 0) {
      orgId = memberRes.rows[0].org_id;
    } else {
      // Fallback check
      const orgRes = await query(
        'SELECT id FROM organizations WHERE owner_id = $1 LIMIT 1',
        [user.id]
      );
      if (orgRes.rows.length === 0) {
        return res.status(404).json({ error: 'Organization not found for user.' });
      }
      orgId = orgRes.rows[0].id;
    }

    // 4. Generate JWT
    const token = jwt.sign({ userId: user.id, orgId }, JWT_SECRET, { expiresIn: '7d' });

    return res.json({ token, userId: user.id, orgId });
  } catch (err) {
    console.error('[Auth Login Error]:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
