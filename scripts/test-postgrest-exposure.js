import dotenv from 'dotenv';
dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://mkhqiegoqpsvxalayjzc.supabase.co';
const ANON_KEY = process.env.SUPABASE_ANON_KEY;

const tablesToTest = [
  // Disabled RLS tables
  'waste_ledger',
  'teams',
  'invites',
  'user_roles',
  'weekly_digests',
  'batch_jobs',
  'eval_tasks',
  'eval_runs',
  'model_pricing',
  'model_benchmark_scores',
  'prompt_embeddings',
  'schema_migrations',
  'shadow_reasoning_effort_log',
  'shadow_routing_log',
  'skill_suggestions',
  'team_routes',
  // Enabled RLS tables (for comparison)
  'prompt_logs',
  'organizations',
  'developer_keys',
  'integrations'
];

async function testPostgrestExposure() {
  console.log('Testing PostgREST Anon Key Exposure...\n');
  console.log(`Target URL: ${SUPABASE_URL}/rest/v1/`);
  console.log(`Anon Key present: ${Boolean(ANON_KEY)}\n`);

  const results = [];

  for (const table of tablesToTest) {
    const url = `${SUPABASE_URL}/rest/v1/${table}?limit=1`;
    try {
      const resp = await fetch(url, {
        headers: {
          'apikey': ANON_KEY,
          'Authorization': `Bearer ${ANON_KEY}`
        }
      });

      const status = resp.status;
      const statusText = resp.statusText;
      let body;
      try {
        body = await resp.json();
      } catch (e) {
        body = await resp.text();
      }

      const isArray = Array.isArray(body);
      const rowCount = isArray ? body.length : 0;
      let summary = '';

      if (status === 200) {
        if (rowCount > 0) {
          summary = `EXPOSED! (${rowCount} row returned)`;
        } else {
          summary = 'Accessible (0 rows returned)';
        }
      } else if (status === 401 || status === 403) {
        summary = `Blocked (${status} ${statusText})`;
      } else {
        summary = `${status}: ${JSON.stringify(body).slice(0, 50)}`;
      }

      results.push({
        table,
        status,
        summary,
        columns: isArray && body.length > 0 ? Object.keys(body[0]).join(', ') : (Array.isArray(body) ? '[]' : JSON.stringify(body).slice(0, 60))
      });
    } catch (err) {
      results.push({
        table,
        status: 'FETCH_ERROR',
        summary: err.message,
        columns: 'N/A'
      });
    }
  }

  console.table(results);

  // Deep check on sample records for exposed tables with data
  for (const r of results) {
    if (r.summary.startsWith('EXPOSED!')) {
      console.log(`\n--- Detailed inspection of exposed table: [${r.table}] ---`);
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/${r.table}?limit=1`, {
        headers: { 'apikey': ANON_KEY, 'Authorization': `Bearer ${ANON_KEY}` }
      });
      const data = await resp.json();
      if (Array.isArray(data) && data.length > 0) {
        const redacted = { ...data[0] };
        for (const k of Object.keys(redacted)) {
          if (Array.isArray(redacted[k])) {
            redacted[k] = `[Array length ${redacted[k].length}]`;
          } else if (typeof redacted[k] === 'string' && redacted[k].length > 15) {
            redacted[k] = redacted[k].slice(0, 6) + '...[REDACTED]';
          }
        }
        console.log(JSON.stringify(redacted, null, 2));
      }
    }
  }
}

testPostgrestExposure();
