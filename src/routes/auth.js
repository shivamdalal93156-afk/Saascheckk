import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { query } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { invalidateOrgCache } from '../utils/backendCache.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is missing.');
}

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://mkhqiegoqpsvxalayjzc.supabase.co').trim();
const SUPABASE_ANON_KEY = (process.env.SUPABASE_ANON_KEY || '').trim();
const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_ANON_KEY || 'dummy_key');

// Resend Email Helper
async function sendInviteEmail({ email, inviteToken, role, workspaceName }) {
  const baseUrl = process.env.APP_BASE_URL || 'https://www.saascheck.software';
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_API_KEY.trim()) {
    console.log(`[Resend Email Mock]: RESEND_API_KEY missing in process.env. Invite link for ${email}: ${baseUrl}/signup?invite_token=${inviteToken}`);
    return { success: true, mock: true };
  }

  try {
    const apiKey = process.env.RESEND_API_KEY.trim();
    const resend = new Resend(apiKey);
    const inviteLink = `${baseUrl}/signup?invite_token=${inviteToken}`;
    
    console.log(`[Resend Invoking]: Attempting to send invite email to ${email} (Key prefix: ${apiKey.slice(0, 7)}...)`);

    const result = await resend.emails.send({
      from: 'SaaSCheck <hello@saascheck.software>',
      to: [email],
      subject: `You have been invited to join ${workspaceName || 'SaaSCheck Workspace'}`,
      html: `
        <div style="font-family: Arial, sans-serif; padding: 24px; color: #0F172A; max-width: 500px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 12px;">
          <h2 style="font-style: italic;">SaaSCheck</h2>
          <h3>You're invited to join ${workspaceName || 'a workspace'}!</h3>
          <p>You have been invited to join as a <strong>${role}</strong>.</p>
          <p style="margin: 28px 0;">
            <a href="${inviteLink}" style="background-color: #0F172A; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 9999px; font-weight: bold; display: inline-block;">Accept Invite & Sign Up</a>
          </p>
          <p style="color: #64748B; font-size: 12px;">Or copy and paste this URL into your browser:<br/><a href="${inviteLink}">${inviteLink}</a></p>
        </div>
      `
    });

    if (result.error) {
      console.error('[Resend Error Response]:', result.error);
      return { success: false, error: result.error.message || result.error };
    }

    console.log('[Resend Success Response]: Message ID =', result.data?.id || JSON.stringify(result.data));
    return { success: true, data: result.data };
  } catch (err) {
    console.error('[Resend Exception Error]:', err.message);
    return { success: false, error: err.message };
  }
}

// POST /api/auth/signup - Create new user with 3 account types (organisation | developer | single_person)
router.post('/auth/signup', async (req, res) => {
  const { name, email, password, org_name, account_type = 'organisation', invite_token } = req.body;

  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email is required.' });
  }
  if (!password || typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanName = (name && typeof name === 'string' && name.trim() !== '') 
    ? name.trim() 
    : cleanEmail.split('@')[0];

  try {
    // 1. Check if user already exists
    const userCheck = await query('SELECT id FROM auth.users WHERE email = $1', [cleanEmail]);
    if (userCheck.rows.length > 0) {
      return res.status(400).json({ error: 'User already exists.' });
    }

    // 2. Hash password and insert user with raw_user_meta_data
    const passwordHash = await bcrypt.hash(password, 10);
    const userMeta = JSON.stringify({ full_name: cleanName, name: cleanName });
    const userInsert = await query(
      `INSERT INTO auth.users (id, email, encrypted_password, role, aud, raw_user_meta_data)
       VALUES (gen_random_uuid(), $1, $2, 'authenticated', 'authenticated', $3::jsonb)
       RETURNING id`,
      [cleanEmail, passwordHash, userMeta]
    );
    const userId = userInsert.rows[0].id;

    let orgId = null;
    let appRole = 'admin';

    // Account Type 1: DEVELOPER SIGNUP (Invited member)
    if (account_type === 'developer' || invite_token) {
      if (!invite_token) {
        return res.status(400).json({ error: 'Invite token is required for developer signup.' });
      }

      const inviteRes = await query(
        `SELECT workspace_id, role FROM invites WHERE invite_token = $1 AND status = 'pending'`,
        [invite_token]
      );
      if (inviteRes.rows.length === 0) {
        return res.status(400).json({ error: 'Invalid or expired invite token.' });
      }

      orgId = inviteRes.rows[0].workspace_id;
      appRole = inviteRes.rows[0].role || 'developer';

      // Mark invite accepted
      await query(`UPDATE invites SET status = 'accepted' WHERE invite_token = $1`, [invite_token]);

      // Create team_members entry for developer
      await query(
        `INSERT INTO team_members (org_id, user_id, role) VALUES ($1, $2, 'member') ON CONFLICT (id) DO NOTHING`,
        [orgId, userId]
      );
    } 
    // Account Type 2 & 3: ORGANISATION or SINGLE PERSON (Solo Workspace)
    else {
      appRole = 'admin';
      const defaultOrgName = account_type === 'single_person'
        ? (org_name || `${cleanEmail.split('@')[0]}'s Workspace`)
        : (org_name || `${cleanEmail.split('@')[0]}'s Organisation`);

      const orgAccountType = account_type === 'single_person' ? 'single_person' : 'organisation';
      const orgInsert = await query(
        `INSERT INTO organizations (id, name, owner_id, account_type, cache_eligible, cache_breakpoint_optimizer, diff_context_reconstruction, context_compaction)
         VALUES (gen_random_uuid(), $1, $2, $3, true, true, true, true)
         RETURNING id`,
        [defaultOrgName, userId, orgAccountType]
      );
      orgId = orgInsert.rows[0].id;

      // Auto-provision org-level fallback model routing preference (enabled = true)
      await query(
        `INSERT INTO public.model_routing_preferences (org_id, developer_key_id, enabled, shadow_enabled)
         VALUES ($1, NULL, true, false)
         ON CONFLICT (org_id) WHERE developer_key_id IS NULL DO NOTHING`,
        [orgId]
      );

      // Auto-provision default team row for both Organisation and Single Person accounts
      const defaultTeamName = account_type === 'single_person' ? 'Personal Workspace' : 'Engineering';
      const teamInsert = await query(
        `INSERT INTO teams (org_id, name) VALUES ($1, $2) ON CONFLICT (org_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [orgId, defaultTeamName]
      );
      const defaultTeamId = teamInsert.rows[0]?.id || null;

      // Create team_members entry for owner
      await query(
        `INSERT INTO team_members (org_id, user_id, role, team_id) VALUES ($1, $2, 'admin', $3) ON CONFLICT (team_id, user_id) DO NOTHING`,
        [orgId, userId, defaultTeamId]
      );
    }

    // 4. Create public.user_roles row
    await query(
      `INSERT INTO public.user_roles (user_id, workspace_id, app_role)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET app_role = $3, workspace_id = $2`,
      [userId, orgId, appRole]
    );

    // 5. Generate JWT
    const token = jwt.sign({ userId, orgId, role: appRole }, JWT_SECRET, { expiresIn: '7d' });

    return res.status(201).json({ token, userId, orgId, role: appRole, account_type });
  } catch (err) {
    console.error('[Auth Signup Error]:', err.stack);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// Helper function to resolve workspace_id and app_role for any authenticated user
export async function getUserRoleAndWorkspace(userId) {
  const roleRes = await query(
    'SELECT workspace_id, app_role FROM public.user_roles WHERE user_id = $1',
    [userId]
  );

  if (roleRes.rows.length > 0 && roleRes.rows[0].app_role) {
    return {
      orgId: roleRes.rows[0].workspace_id,
      appRole: roleRes.rows[0].app_role
    };
  }

  const memberRes = await query(
    'SELECT org_id, role FROM team_members WHERE user_id = $1 LIMIT 1',
    [userId]
  );
  if (memberRes.rows.length > 0) {
    return {
      orgId: memberRes.rows[0].org_id,
      appRole: memberRes.rows[0].role === 'developer' ? 'developer' : 'admin'
    };
  }

  const orgRes = await query(
    'SELECT id FROM organizations WHERE owner_id = $1 LIMIT 1',
    [userId]
  );
  if (orgRes.rows.length > 0) {
    return {
      orgId: orgRes.rows[0].id,
      appRole: 'admin'
    };
  }

  return { orgId: null, appRole: null };
}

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

    // 3. Get user organization & app_role from public.user_roles
    const { orgId, appRole } = await getUserRoleAndWorkspace(user.id);

    if (!appRole || !orgId) {
      return res.status(401).json({ error: 'Account role not configured. Please contact workspace administrator.' });
    }

    // 4. Generate JWT
    const token = jwt.sign({ userId: user.id, orgId, role: appRole }, JWT_SECRET, { expiresIn: '7d' });

    return res.json({ token, userId: user.id, orgId, role: appRole });
  } catch (err) {
    console.error('[Auth Login Error]:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/auth/me - Fetch authenticated user profile & organization details
router.get('/auth/me', requireAuth, async (req, res) => {
  try {
    const userRes = await query(
      `SELECT u.id, u.email,
              COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as name,
              ur.workspace_id, ur.app_role,
              o.name as org_name, COALESCE(o.account_type, 'organisation') as account_type
       FROM auth.users u
       LEFT JOIN public.user_roles ur ON u.id = ur.user_id
       LEFT JOIN public.organizations o ON ur.workspace_id = o.id
       WHERE u.id = $1`,
      [req.user.userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User profile not found.' });
    }

    const user = userRes.rows[0];
    const nameParts = (user.name || '').trim().split(' ');
    let initials = 'US';
    if (nameParts.length >= 2) {
      initials = (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase();
    } else if (nameParts.length === 1 && nameParts[0].length >= 1) {
      initials = nameParts[0].slice(0, 2).toUpperCase();
    }

    return res.json({
      userId: user.id,
      email: user.email,
      name: user.name,
      initials,
      orgId: user.workspace_id,
      role: user.app_role,
      orgName: user.org_name,
      accountType: user.account_type
    });
  } catch (err) {
    console.error('Error fetching user profile:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/auth/me - Update authenticated user display name
router.patch('/auth/me', requireAuth, async (req, res) => {
  const { name } = req.body;
  if (!name || typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'Display Name is required.' });
  }

  try {
    const cleanName = name.trim();
    // Update raw_user_meta_data for the user
    await query(
      `UPDATE auth.users 
       SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', $1::text, 'name', $1::text)
       WHERE id = $2`,
      [cleanName, req.user.userId]
    );

    // Fetch updated initials
    const nameParts = cleanName.split(' ');
    let initials = 'US';
    if (nameParts.length >= 2) {
      initials = (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase();
    } else if (nameParts.length === 1 && nameParts[0].length >= 1) {
      initials = nameParts[0].slice(0, 2).toUpperCase();
    }

    return res.json({ success: true, name: cleanName, initials });
  } catch (err) {
    console.error('Error updating user profile name:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/auth/oauth/callback - Verify Supabase access_token server-side and issue SaaSCheck JWT
router.post('/auth/oauth/callback', async (req, res) => {
  const { access_token } = req.body;

  if (!access_token || typeof access_token !== 'string') {
    return res.status(400).json({ error: 'access_token is required.' });
  }

  try {
    // 1. Independently verify access_token with Supabase server-side
    const { data, error: sbError } = await supabaseAdmin.auth.getUser(access_token);
    if (sbError || !data?.user) {
      console.error('[OAuth Verification Error]:', sbError?.message);
      return res.status(401).json({ error: 'Invalid or expired Supabase authentication token.' });
    }

    const sbUser = data.user;
    const userId = sbUser.id;
    const userEmail = (sbUser.email || '').toLowerCase();
    const googleName = sbUser.user_metadata?.full_name || sbUser.user_metadata?.name || userEmail.split('@')[0];

    // Save Google full_name to raw_user_meta_data if not already present
    await query(
      `UPDATE auth.users 
       SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', $1::text, 'name', $1::text)
       WHERE id = $2`,
      [googleName, userId]
    );

    // 2. Check for pending invite first (by invite_token or email) to support new & existing users joining
    let invite = null;
    let inviteTokenUsed = null;

    if (req.body.invite_token && typeof req.body.invite_token === 'string') {
      const inviteTokenTrimmed = req.body.invite_token.trim();
      const inviteRes = await query(
        `SELECT id, workspace_id, role, team_id FROM invites WHERE invite_token = $1 AND status = 'pending' AND expires_at > now()`,
        [inviteTokenTrimmed]
      );
      if (inviteRes.rows.length > 0) {
        invite = inviteRes.rows[0];
        inviteTokenUsed = inviteTokenTrimmed;
      }
    }

    if (!invite && userEmail) {
      const emailInviteRes = await query(
        `SELECT id, workspace_id, role, invite_token, team_id FROM invites WHERE LOWER(email) = $1 AND status = 'pending' AND expires_at > now() LIMIT 1`,
        [userEmail]
      );
      if (emailInviteRes.rows.length > 0) {
        invite = emailInviteRes.rows[0];
        inviteTokenUsed = invite.invite_token;
      }
    }

    let orgId = null;
    let appRole = null;

    if (invite) {
      orgId = invite.workspace_id;
      appRole = invite.role || 'developer';

      if (inviteTokenUsed) {
        await query(`UPDATE invites SET status = 'accepted' WHERE invite_token = $1`, [inviteTokenUsed]);
      } else {
        await query(`UPDATE invites SET status = 'accepted' WHERE id = $1`, [invite.id]);
      }

      const teamMemberRole = appRole === 'developer' ? 'member' : appRole;
      await query(
        `INSERT INTO team_members (org_id, user_id, role, team_id) 
         VALUES ($1, $2, $3, $4) 
         ON CONFLICT (team_id, user_id) DO NOTHING`,
        [orgId, userId, teamMemberRole, invite.team_id || null]
      );

      await query(
        `INSERT INTO public.user_roles (user_id, workspace_id, app_role)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) 
         DO UPDATE SET app_role = $3, workspace_id = $2`,
        [userId, orgId, appRole]
      );
    } else {
      // No pending invite.
      if (req.body.intent === 'developer') {
        // Must already be a registered developer to access developer role
        const existing = await getUserRoleAndWorkspace(userId);
        if (existing.appRole === 'developer') {
          orgId = existing.orgId;
          appRole = 'developer';
        } else {
          return res.status(403).json({ 
            error: 'No invitation found for this email — ask your organisation admin to invite you.' 
          });
        }
      } else {
        const existing = await getUserRoleAndWorkspace(userId);
        orgId = existing.orgId;
        appRole = existing.appRole;

        if (!orgId || !appRole) {
          appRole = 'admin';
          const orgAccountType = req.body.intent === 'single_person' ? 'single_person' : 'organisation';
          const defaultOrgName = userEmail 
            ? (req.body.intent === 'single_person' ? `${userEmail.split('@')[0]}'s Workspace` : `${userEmail.split('@')[0]}'s Organisation`)
            : 'Personal Workspace';

          const orgInsert = await query(
            `INSERT INTO organizations (id, name, owner_id, account_type, cache_eligible, cache_breakpoint_optimizer, diff_context_reconstruction, context_compaction)
             VALUES (gen_random_uuid(), $1, $2, $3, true, true, true, true)
             RETURNING id`,
            [defaultOrgName, userId, orgAccountType]
          );
          orgId = orgInsert.rows[0].id;

          // Auto-provision org-level fallback model routing preference (enabled = true)
          await query(
            `INSERT INTO public.model_routing_preferences (org_id, developer_key_id, enabled, shadow_enabled)
             VALUES ($1, NULL, true, false)
             ON CONFLICT (org_id) WHERE developer_key_id IS NULL DO NOTHING`,
            [orgId]
          );

          await query(
            `INSERT INTO teams (org_id, name) VALUES ($1, 'Personal Workspace') ON CONFLICT (org_id, name) DO UPDATE SET name = EXCLUDED.name`,
            [orgId]
          );

          await query(
            `INSERT INTO team_members (org_id, user_id, role) VALUES ($1, $2, 'admin') ON CONFLICT (id) DO NOTHING`,
            [orgId, userId]
          );

          await query(
            `INSERT INTO public.user_roles (user_id, workspace_id, app_role)
             VALUES ($1, $2, 'admin')
             ON CONFLICT (user_id) DO UPDATE SET app_role = 'admin', workspace_id = $2`,
            [userId, orgId]
          );
        }
      }
    }

    // 4. Issue SaaSCheck custom JWT
    const token = jwt.sign({ userId, orgId, role: appRole }, JWT_SECRET, { expiresIn: '7d' });
    return res.json({ token, userId, orgId, role: appRole });

  } catch (err) {
    console.error('[OAuth Callback Server Error]:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/invites - Create developer or admin invite with optional team assignment (Admin Only)
router.post('/invites', requireAuth, requireAdmin, async (req, res) => {
  const { email, role, team_id } = req.body;
  const workspace_id = req.user.orgId;

  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email is required.' });
  }
  const inviteRole = (role === 'admin' || role === 'developer') ? role : 'developer';

  try {
    const inviteToken = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const inviteRes = await query(
      `INSERT INTO invites (email, workspace_id, role, invite_token, expires_at, team_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, workspace_id, role, invite_token, status, expires_at, team_id`,
      [email.trim().toLowerCase(), workspace_id, inviteRole, inviteToken, expiresAt, team_id || null]
    );

    // Fetch workspace name for email template
    const orgRes = await query(`SELECT name FROM organizations WHERE id = $1`, [workspace_id]);
    const workspaceName = orgRes.rows[0]?.name || 'SaaSCheck Workspace';

    // Dispatch real email via Resend
    const emailRes = await sendInviteEmail({
      email: email.trim().toLowerCase(),
      inviteToken,
      role: inviteRole,
      workspaceName
    });

    const inviteRecord = inviteRes.rows[0];
    return res.status(201).json({
      ...inviteRecord,
      email_sent: emailRes.success,
      email_details: emailRes
    });
  } catch (err) {
    console.error('Error creating invite:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/auth/accept-invite - Redeem invite token, create user account & provision key if developer
router.post('/auth/accept-invite', async (req, res) => {
  const { invite_token, password } = req.body;

  if (!invite_token || typeof invite_token !== 'string') {
    return res.status(400).json({ error: 'invite_token is required.' });
  }
  if (!password || typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  try {
    // 1. Fetch & validate invite token
    const inviteRes = await query(
      `SELECT id, email, workspace_id, role, status, expires_at, team_id
       FROM invites WHERE invite_token = $1`,
      [invite_token.trim()]
    );

    if (inviteRes.rows.length === 0) {
      return res.status(404).json({ error: 'Invalid or expired invite token.' });
    }

    const invite = inviteRes.rows[0];

    // Replay check
    if (invite.status === 'accepted') {
      return res.status(400).json({ error: 'This invite link has already been used.' });
    }

    // Expiration check
    if (new Date() > new Date(invite.expires_at)) {
      return res.status(400).json({ error: 'This invite link has expired.' });
    }

    // 2. Check if email already registered
    const userCheck = await query('SELECT id FROM auth.users WHERE email = $1', [invite.email.toLowerCase()]);
    if (userCheck.rows.length > 0) {
      return res.status(400).json({ error: 'User with this email already exists.' });
    }

    // 3. Create auth.users row
    const passwordHash = await bcrypt.hash(password, 10);
    const userInsert = await query(
      `INSERT INTO auth.users (id, email, encrypted_password, role, aud)
       VALUES (gen_random_uuid(), $1, $2, 'authenticated', 'authenticated')
       RETURNING id`,
      [invite.email.toLowerCase(), passwordHash]
    );
    const userId = userInsert.rows[0].id;

    // 4. Create public.user_roles row
    await query(
      `INSERT INTO public.user_roles (user_id, workspace_id, app_role)
       VALUES ($1, $2, $3)`,
      [userId, invite.workspace_id, invite.role]
    );

    // 5. Add user to team_members
    const teamMemberRole = invite.role === 'developer' ? 'member' : invite.role;
    await query(
      `INSERT INTO team_members (org_id, user_id, role, team_id) VALUES ($1, $2, $3, $4) ON CONFLICT (team_id, user_id) DO NOTHING`,
      [invite.workspace_id, userId, teamMemberRole, invite.team_id || null]
    );

    // 6. If role is 'developer', auto-create virtual key in developer_keys
    if (invite.role === 'developer') {
      const routeRes = await query(
        'SELECT id FROM proxy_routes WHERE org_id = $1 LIMIT 1',
        [invite.workspace_id]
      );
      const routeId = routeRes.rows.length > 0 ? routeRes.rows[0].id : null;
      const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');

      const devKeyResult = await query(
        `INSERT INTO developer_keys (org_id, user_id, api_key, proxy_route_id)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [invite.workspace_id, userId, virtualKey, routeId]
      );
      const newDevKeyId = devKeyResult.rows[0].id;

      await query(
        `INSERT INTO public.model_routing_preferences (org_id, developer_key_id, enabled)
         VALUES ($1, $2, true)`,
        [invite.workspace_id, newDevKeyId]
      );
    }

    // 7. Mark invite status = 'accepted' to prevent reuse
    await query(`UPDATE invites SET status = 'accepted' WHERE id = $1`, [invite.id]);

    // 8. Sign JWT and return session
    const token = jwt.sign(
      { userId, orgId: invite.workspace_id, role: invite.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    invalidateOrgCache(invite.workspace_id);
    return res.status(201).json({ token, userId, orgId: invite.workspace_id, role: invite.role });
  } catch (err) {
    console.error('Error accepting invite:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
