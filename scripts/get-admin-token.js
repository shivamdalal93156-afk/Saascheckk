import dotenv from 'dotenv';
dotenv.config();

import jwt from 'jsonwebtoken';
import { query } from '../src/config/db.js';

async function main() {
  const orgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';
  const res = await query(
    "SELECT user_id, app_role FROM user_roles WHERE workspace_id = $1 AND app_role = 'admin' LIMIT 1",
    [orgId]
  );
  const userId = res.rows[0]?.user_id || '5470a017-0f26-42de-a96b-0ef855201a9f';
  const token = jwt.sign({ userId, orgId, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '7d' });
  console.log('ADMIN_TOKEN=' + token);
  console.log('USER_ID=' + userId);
  console.log('ORG_ID=' + orgId);
  process.exit(0);
}

main().catch(console.error);
