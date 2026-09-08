import { pool } from '../src/config/db.js';
import dotenv from 'dotenv';
dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://mkhqiegoqpsvxalayjzc.supabase.co';
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const JWT_SECRET = process.env.JWT_SECRET;

const tablesToTest = [
  'invites',
  'weekly_digests',
  'eval_runs',
  'eval_tasks',
  'waste_ledger',
  'teams',
  'user_roles',
  'prompt_embeddings',
  'model_pricing',
  'model_benchmark_scores',
  'schema_migrations',
  'shadow_reasoning_effort_log',
  'batch_jobs',
  'shadow_routing_log',
  'skill_suggestions',
  'team_routes'
];

async function testAuthenticatedRoleHardening() {
  console.log('=== Verifying Authenticated Role Hardening ===\n');

  const client = await pool.connect();
  try {
    const userRes = await client.query('SELECT id, email FROM auth.users LIMIT 1');
    const testUser = userRes.rows[0];
    console.log(`Using real authenticated auth.user: ${testUser.email} (ID: ${testUser.id})`);

    // 1. In-DB session simulation as ROLE authenticated with sub claim
    console.log('\n--- 1. PostgreSQL Session Test as ROLE authenticated ---');
    await client.query('SET ROLE authenticated');
    await client.query(
      `SET LOCAL request.jwt.claims = '{"sub": "${testUser.id}", "role": "authenticated", "email": "${testUser.email}"}'`
    );

    const dbResults = [];
    for (const table of tablesToTest) {
      try {
        const res = await client.query(`SELECT COUNT(*) AS count FROM public."${table}"`);
        const count = parseInt(res.rows[0].count, 10);
        dbResults.push({
          table,
          authenticated_visible_rows: count,
          status: count === 0 ? 'BLOCKED / DENY-ALL (0 rows)' : `LEAK (${count} rows visible)`
        });
      } catch (err) {
        dbResults.push({
          table,
          authenticated_visible_rows: 'ERROR',
          status: `BLOCKED BY PERMISSION (${err.message})`
        });
      }
    }
    await client.query('RESET ROLE');

    console.table(dbResults);

    console.log('\n--- 2. Checking Existing RLS Policies on Public Tables ---');
    const policiesRes = await client.query(`
      SELECT 
        schemaname, 
        tablename, 
        policyname, 
        roles, 
        cmd, 
        qual, 
        with_check 
      FROM pg_policies 
      WHERE schemaname = 'public' 
      ORDER BY tablename, policyname;
    `);
    console.log(`Total active RLS policies in public schema: ${policiesRes.rows.length}`);
    console.table(policiesRes.rows);

  } catch (err) {
    console.error('Error in authenticated role test:', err);
  } finally {
    client.release();
    await pool.end();
  }
}

testAuthenticatedRoleHardening();
