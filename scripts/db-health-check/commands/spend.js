import { query } from '../../../src/config/db.js';
import { section, renderTable, green, yellow, bold, dim } from '../lib/output.js';

// Spend summary for a single org: prompt_logs vs. manual_spend,
// each with total cost and row count, printed as separate sections.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fmtCount = (n) => Number(n).toLocaleString('en-US');
const fmtUsd = (v) => `$${Number(v ?? 0).toFixed(6)}`;

async function spendTotals(table, orgId) {
  const res = await query(
    `SELECT COUNT(*)::int AS row_count, COALESCE(SUM(cost_usd), 0)::numeric AS total_cost
     FROM ${table} WHERE org_id = $1`,
    [orgId]
  );
  return res.rows[0];
}

// Tables may not exist in every environment (e.g. the test DB has no
// manual_spend migration) — treat a missing table as "not present"
// instead of crashing on a relation error.
async function existingTables(names) {
  const res = await query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1)`,
    [names]
  );
  return new Set(res.rows.map((r) => r.table_name));
}

export default async function spendCommand(args) {
  const [orgId] = args;

  if (!orgId) {
    console.error('  Usage: db-health-check spend <org_id>');
    return 2;
  }
  if (!UUID_RE.test(orgId)) {
    console.error(`  Invalid org_id (expected a UUID): ${orgId}`);
    return 2;
  }

  const orgRes = await query('SELECT name FROM organizations WHERE id = $1', [orgId]);
  const org = orgRes.rows[0];

  if (!org) {
    console.log(yellow(bold(`  Organization not found: ${orgId}`)));
    console.log(dim('  Printing totals anyway — every count should be zero.'));
    console.log('');
  } else {
    console.log(bold(`  Org: ${org.name}`));
    console.log(dim(`  ID:  ${orgId}`));
    console.log('');
  }

  const present = await existingTables(['prompt_logs', 'manual_spend']);

  const [proxy, manual] = await Promise.all([
    present.has('prompt_logs')
      ? spendTotals('prompt_logs', orgId)
      : Promise.resolve(null),
    present.has('manual_spend')
      ? spendTotals('manual_spend', orgId)
      : Promise.resolve(null),
  ]);

  section('prompt_logs (proxy traffic)');
  console.log('');
  if (proxy) {
    renderTable(
      [
        { key: 'metric', label: 'METRIC' },
        { key: 'value', label: 'VALUE' },
      ],
      [
        { metric: 'Total cost', value: fmtUsd(proxy.total_cost) },
        { metric: 'Row count', value: fmtCount(proxy.row_count) },
      ]
    );
  } else {
    console.log(dim('  (prompt_logs table not present in this database)'));
    console.log('');
  }

  section('manual_spend (manual entries)');
  console.log('');
  if (manual) {
    renderTable(
      [
        { key: 'metric', label: 'METRIC' },
        { key: 'value', label: 'VALUE' },
      ],
      [
        { metric: 'Total cost', value: fmtUsd(manual.total_cost) },
        { metric: 'Row count', value: fmtCount(manual.row_count) },
      ]
    );
  } else {
    console.log(dim('  (manual_spend table not present in this database)'));
    console.log('');
  }

  const grand = Number(proxy?.total_cost ?? 0) + Number(manual?.total_cost ?? 0);
  const grandRows = (proxy?.row_count ?? 0) + (manual?.row_count ?? 0);
  section('Combined');
  console.log(`  ${bold(fmtUsd(grand))} across ${fmtCount(grandRows)} rows`);
  console.log('');

  if (!org) return 1;
  if (grand === 0) {
    console.log(dim('  No spend recorded for this org.'));
    console.log('');
  }
  return 0;
}
