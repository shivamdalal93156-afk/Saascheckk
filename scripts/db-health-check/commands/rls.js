import { query } from '../../../src/config/db.js';
import { section, renderTable, red, green, yellow, bold, dim } from '../lib/output.js';

// RLS audit: list every public table with its RLS status, and flag any
// table that looks like it holds customer data (has an org_id or
// workspace_id column) but does NOT have row-level security enabled.
export default async function rlsCommand() {
  const [tablesRes, colsRes, policiesRes] = await Promise.all([
    query(`
      SELECT
        c.relname            AS table_name,
        c.relrowsecurity     AS rls_enabled,
        c.relforcerowsecurity AS rls_forced
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
      ORDER BY c.relname
    `),
    query(`
      SELECT DISTINCT table_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name IN ('org_id', 'workspace_id')
    `),
    query(`
      SELECT tablename AS table_name, COUNT(*)::int AS policy_count
      FROM pg_policies
      WHERE schemaname = 'public'
      GROUP BY tablename
    `),
  ]);

  const customerTables = new Set(colsRes.rows.map((r) => r.table_name));
  const policyCounts = new Map(policiesRes.rows.map((r) => [r.table_name, r.policy_count]));

  const rows = tablesRes.rows.map((t) => {
    const hasCustomerData = customerTables.has(t.table_name);
    const policies = policyCounts.get(t.table_name) ?? 0;

    let status;
    let flagged = false;
    if (hasCustomerData && !t.rls_enabled) {
      status = red('EXPOSED');
      flagged = true;
    } else if (t.rls_enabled && policies === 0) {
      status = yellow('RLS ON, 0 POLICIES');
    } else if (!t.rls_enabled) {
      status = yellow('rls off');
    } else {
      status = green('OK');
    }

    return {
      table: t.table_name,
      customer_data: hasCustomerData ? 'yes' : '—',
      rls: t.rls_enabled ? 'enabled' : 'disabled',
      policies: String(policies),
      status,
      _flagged: flagged,
    };
  });

  const flagged = rows.filter((r) => r._flagged);

  section(`Public schema — ${rows.length} tables`);
  console.log('');
  renderTable(
    [
      { key: 'table', label: 'TABLE' },
      { key: 'customer_data', label: 'CUSTOMER DATA' },
      { key: 'rls', label: 'RLS' },
      { key: 'policies', label: 'POLICIES' },
      { key: 'status', label: 'STATUS' },
    ],
    rows
  );

  const rlsEnabled = rows.filter((r) => r.rls === 'enabled').length;
  section('Summary');
  console.log(`  ${rows.length} tables · ${rlsEnabled} with RLS enabled · ${flagged.length} flagged`);
  if (flagged.length > 0) {
    console.log('');
    console.log(red(bold('  Customer-data tables with RLS DISABLED:')));
    for (const row of flagged) {
      console.log(red(`    ✗ ${row.table}`));
    }
    console.log('');
    console.log(dim('  Any authenticated session can read/write every row in these tables.'));
    console.log('');
    return 1;
  }
  console.log('');
  console.log(green('  ✓ No customer-data tables are missing RLS.'));
  console.log('');
  return 0;
}
