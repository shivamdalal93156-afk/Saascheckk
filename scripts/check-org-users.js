import { query, pool } from '../src/config/db.js';

async function main() {
  const orgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';
  
  const orgRes = await query(`
    SELECT o.id, o.name, o.owner_id, u.email as owner_email, u.raw_user_meta_data
    FROM public.organizations o
    LEFT JOIN auth.users u ON u.id = o.owner_id
    WHERE o.id = $1
  `, [orgId]);

  console.log('Org info:', orgRes.rows[0]);

  const devKeyRes = await query(`
    SELECT dk.id, dk.user_id, u.email as user_email
    FROM public.developer_keys dk
    LEFT JOIN auth.users u ON u.id = dk.user_id
    WHERE dk.org_id = $1
  `, [orgId]);

  console.log('Developer keys:', devKeyRes.rows);

  await pool.end();
}

main().catch(console.error);
