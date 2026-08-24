import { query } from '../../../src/config/db.js';
import { section, renderTable, red, green, bold, dim } from '../lib/output.js';

// Orphaned data detector: rows in developer_keys / proxy_routes whose
// org_id no longer exists in organizations. No FK constraint means these
// accumulate silently and break JOIN-based reporting.
// Also reported separately: rows with a NULL org_id (no reference at all).
const DISPLAY_LIMIT_PER_TABLE = 25;

const TARGETS = [
  { table: 'developer_keys', alias: 'dk' },
  { table: 'proxy_routes', alias: 'pr' },
];

export default async function orphansCommand() {
  // Tables may not exist in every environment — skip missing ones
  // cleanly instead of crashing on a relation error.
  const presentRes = await query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1)`,
    [TARGETS.map((t) => t.table)]
  );
  const present = new Set(presentRes.rows.map((r) => r.table_name));

  const results = [];

  for (const { table, alias } of TARGETS) {
    if (!present.has(table)) {
      results.push({ table, rows: null });
      continue;
    }
    // Column-agnostic selection (id, org_id, created_at) — safe across
    // environments even where later migrations added extra columns.
    const res = await query(
      `
      SELECT ${alias}.id, ${alias}.org_id, ${alias}.created_at
      FROM ${table} ${alias}
      LEFT JOIN organizations o ON o.id = ${alias}.org_id
      WHERE ${alias}.org_id IS NULL OR o.id IS NULL
      ORDER BY ${alias}.created_at DESC
      `
    );

    const rows = res.rows.map((r) => ({
      id: r.id,
      org_id: r.org_id ?? '(null)',
      reason: r.org_id == null ? 'null org_id' : 'dangling org_id',
      created: r.created_at ? new Date(r.created_at).toISOString().slice(0, 10) : '—',
    }));

    results.push({ table, rows });
  }

  let totalOrphans = 0;

  for (const { table, rows } of results) {
    if (rows === null) {
      section(table);
      console.log('');
      console.log(dim('  (table not present in this database — skipped)'));
      console.log('');
      continue;
    }

    section(`${table} — ${rows.length} broken reference${rows.length === 1 ? '' : 's'}`);
    console.log('');
    totalOrphans += rows.length;

    if (rows.length === 0) {
      console.log(green('  ✓ No orphaned rows.'));
      console.log('');
      continue;
    }

    renderTable(
      [
        { key: 'id', label: 'ROW ID' },
        { key: 'org_id', label: 'REFERENCED ORG_ID' },
        { key: 'reason', label: 'REASON' },
        { key: 'created', label: 'CREATED' },
      ],
      rows.slice(0, DISPLAY_LIMIT_PER_TABLE)
    );
    if (rows.length > DISPLAY_LIMIT_PER_TABLE) {
      console.log(dim(`  … and ${rows.length - DISPLAY_LIMIT_PER_TABLE} more (truncated).`));
      console.log('');
    }
  }

  section('Summary');
  const perTable = results
    .map(({ table, rows }) => `${table}: ${rows === null ? 'n/a' : rows.length}`)
    .join(' · ');
  console.log(`  ${perTable} · total: ${totalOrphans}`);
  console.log('');
  if (totalOrphans > 0) {
    console.log(red(bold('  Broken org references found.')));
    console.log(dim('  These rows are invisible to org-scoped JOINs and indicate deletes'));
    console.log(dim('  that bypassed foreign key enforcement (or FKs that were never created).'));
    console.log('');
    return 1;
  }
  console.log(green('  ✓ No broken org references in developer_keys or proxy_routes.'));
  console.log('');
  return 0;
}
