import dotenv from 'dotenv';
import { pool } from '../src/config/db.js';

dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://mkhqiegoqpsvxalayjzc.supabase.co';
const ANON_KEY = process.env.SUPABASE_ANON_KEY;

async function audit() {
  console.log('=== SaaSCheck Comprehensive Database RLS & PostgREST Audit ===\n');

  const pgRes = await pool.query(`
    SELECT 
      relname AS table_name, 
      relrowsecurity AS rls_enabled, 
      relforcerowsecurity AS rls_forced 
    FROM pg_class 
    WHERE relnamespace = 'public'::regnamespace 
      AND relkind = 'r' 
    ORDER BY relrowsecurity, relname;
  `);

  const tables = pgRes.rows;
  console.log(`Total Public Tables: ${tables.length}`);

  const auditReport = [];

  for (const t of tables) {
    const tableName = t.table_name;
    const rlsEnabled = t.rls_enabled;
    const url = `${SUPABASE_URL}/rest/v1/${tableName}?limit=1`;

    let postgrestStatus = 'ERROR';
    let postgrestOutcome = '';
    let rowCount = 0;
    let sampleKeys = [];

    try {
      const resp = await fetch(url, {
        headers: {
          'apikey': ANON_KEY,
          'Authorization': `Bearer ${ANON_KEY}`
        }
      });
      postgrestStatus = `${resp.status} ${resp.statusText}`;
      const json = await resp.json();

      if (Array.isArray(json)) {
        rowCount = json.length;
        if (rowCount > 0) {
          sampleKeys = Object.keys(json[0]);
          postgrestOutcome = 'EXPOSED (returned live data)';
        } else {
          postgrestOutcome = rlsEnabled ? 'Protected / Empty by RLS' : 'Open / Table empty';
        }
      } else {
        postgrestOutcome = json.message || JSON.stringify(json);
      }
    } catch (e) {
      postgrestOutcome = `Fetch failed: ${e.message}`;
    }

    // Determine sensitivity and risk
    let sensitivity = 'Low/Metadata';
    if (['developer_keys', 'bedrock_credentials', 'integrations', 'user_roles', 'invites'].includes(tableName)) {
      sensitivity = 'CRITICAL (Credentials/Auth/Tokens)';
    } else if (['prompt_logs', 'waste_ledger', 'weekly_digests', 'prompt_embeddings', 'session_state_graphs', 'shadow_reasoning_effort_log', 'shadow_routing_log'].includes(tableName)) {
      sensitivity = 'HIGH (Prompt text, Claims, Telemetry, Costs)';
    } else if (['organizations', 'teams', 'team_members', 'team_routes', 'proxy_routes', 'manual_spend', 'provider_usage', 'infra_usage', 'batch_jobs', 'eval_runs', 'eval_tasks', 'loop_resolutions', 'skill_suggestions'].includes(tableName)) {
      sensitivity = 'HIGH (Tenant Data / Workspace Spend / Tasks)';
    } else if (['model_pricing', 'model_benchmark_scores'].includes(tableName)) {
      sensitivity = 'MEDIUM (Public/Internal pricing & benchmark data)';
    } else if (['schema_migrations'].includes(tableName)) {
      sensitivity = 'LOW (Internal schema metadata)';
    }

    auditReport.push({
      table: tableName,
      rls_enabled: rlsEnabled,
      sensitivity,
      postgrest_status: postgrestStatus,
      postgrest_outcome: postgrestOutcome,
      exposed_columns: sampleKeys.slice(0, 5).join(', ') + (sampleKeys.length > 5 ? '...' : '')
    });
  }

  console.table(auditReport);

  const exposed = auditReport.filter(r => !r.rls_enabled);
  console.log(`\n========================================`);
  console.log(`SUMMARY:`);
  console.log(`  Total Tables: ${auditReport.length}`);
  console.log(`  RLS Enabled: ${auditReport.filter(r => r.rls_enabled).length}`);
  console.log(`  RLS Disabled: ${exposed.length}`);
  console.log(`========================================\n`);

  console.log('--- Tables with RLS Disabled ---');
  exposed.forEach(e => {
    console.log(`- ${e.table.padEnd(30)} [${e.sensitivity.padEnd(35)}] -> PostgREST: ${e.postgrest_outcome}`);
  });

  await pool.end();
}

audit();
