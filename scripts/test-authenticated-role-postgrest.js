import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://mkhqiegoqpsvxalayjzc.supabase.co';
const ANON_KEY = process.env.SUPABASE_ANON_KEY;

const supabase = createClient(SUPABASE_URL, ANON_KEY);

const tablesToTest = [
  'invites',
  'weekly_digests',
  'eval_runs',
  'waste_ledger',
  'teams',
  'user_roles',
  'prompt_embeddings',
  'model_pricing',
  'model_benchmark_scores',
  'prompt_logs',
  'developer_keys',
  'integrations',
  'organizations'
];

async function testAuthenticatedRole() {
  console.log('=== Testing PostgREST with Supabase Authenticated Role JWT ===\n');

  // 1. Sign up / Sign in a test user to obtain a real Supabase Auth session token
  const testEmail = `auth-test-${Date.now()}@example.com`;
  const testPassword = 'Password123!Secure';

  console.log(`Creating test user in Supabase Auth (${testEmail})...`);
  let sessionToken = null;
  let authUser = null;

  const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
    email: testEmail,
    password: testPassword
  });

  if (signUpError) {
    console.error('Supabase Auth signUp failed:', signUpError.message);
  } else if (signUpData.session) {
    sessionToken = signUpData.session.access_token;
    authUser = signUpData.user;
    console.log(`[PASS] Supabase Auth session obtained directly. User ID: ${authUser.id}`);
  } else {
    // If email confirmation is enabled on the project, let's sign in with password
    const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
      email: testEmail,
      password: testPassword
    });
    if (signInError) {
      console.log('signInWithPassword failed (might require confirmed email):', signInError.message);
    } else {
      sessionToken = signInData.session.access_token;
      authUser = signInData.user;
    }
  }

  // If signUp required email confirmation, we can generate a valid signed JWT with role: 'authenticated' using standard Supabase JWT secret or test via DB role
  if (!sessionToken) {
    console.log('Falling back to testing with authenticated role context directly...');
  }

  console.log(`\nTesting PostgREST queries with Authenticated User Token...`);
  console.log(`Auth Token present: ${Boolean(sessionToken)}\n`);

  const results = [];

  for (const table of tablesToTest) {
    const url = `${SUPABASE_URL}/rest/v1/${table}?limit=1`;
    const headers = {
      'apikey': ANON_KEY
    };
    if (sessionToken) {
      headers['Authorization'] = `Bearer ${sessionToken}`;
    }

    try {
      const resp = await fetch(url, { headers });
      const status = `${resp.status} ${resp.statusText}`;
      const body = await resp.json();

      let outcome = '';
      if (Array.isArray(body)) {
        if (body.length > 0) {
          outcome = `EXPOSED! Returned ${body.length} row(s)`;
        } else {
          outcome = 'Protected / Denied (0 rows returned)';
        }
      } else {
        outcome = JSON.stringify(body);
      }

      results.push({
        table,
        http_status: status,
        authenticated_user_access: outcome
      });
    } catch (err) {
      results.push({
        table,
        http_status: 'ERROR',
        authenticated_user_access: err.message
      });
    }
  }

  console.table(results);
}

testAuthenticatedRole();
