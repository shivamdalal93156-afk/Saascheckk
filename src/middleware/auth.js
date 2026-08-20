import jwt from 'jsonwebtoken';
import { query } from '../config/db.js';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is missing.');
}

const PLATFORM_SUPERADMIN_EMAIL = (process.env.PLATFORM_SUPERADMIN_EMAIL || 'shivamdalal93156@gmail.com').toLowerCase();

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authorization token is required.' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded.userId || !decoded.orgId || !decoded.role) {
      return res.status(401).json({ error: 'Session expired, please log in again.' });
    }
    
    // Attach user session details
    req.user = {
      userId: decoded.userId,
      orgId: decoded.orgId,
      role: decoded.role
    };

    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired authorization token.' });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'owner')) {
    return res.status(403).json({ error: 'Forbidden: Admin access required.' });
  }
  next();
}

export async function requirePlatformAdmin(req, res, next) {
  if (!req.user || !req.user.userId) {
    return res.status(403).json({ error: 'Forbidden: Platform Superadmin access required.' });
  }

  try {
    const userRes = await query(
      `SELECT email FROM auth.users WHERE id = $1`,
      [req.user.userId]
    );

    const email = userRes.rows[0]?.email?.toLowerCase();
    if (email !== PLATFORM_SUPERADMIN_EMAIL) {
      return res.status(403).json({ error: 'Forbidden: Platform Superadmin access required.' });
    }

    req.user.email = email;
    next();
  } catch (err) {
    console.error('[Platform Admin Auth Check Error]:', err);
    return res.status(403).json({ error: 'Forbidden: Platform Superadmin access required.' });
  }
}
