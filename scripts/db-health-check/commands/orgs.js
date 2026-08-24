import { query } from '../../../src/config/db.js';
import { section, renderTable, red, green, yellow, bold, dim } from '../lib/output.js';

// Common test-artifact markers in organization names. Matched on word
// boundaries (case-insensitive) to avoid false positives on real names
// like "Seedly" (seed) or "Barcelona" (bar).
const TEST_PATTERNS = [
  /test(?:ing|s)?/i,
  /telemetry/i,
  /verif(?:ication|y)/i,
  /demo/i,
  /dummy/i,
  /sample/i,
  /example/i,
  /e2e/i,
  /qa/i,
  /smoke/i,
  /mock/i,
  /staging/i,
  /sandbox/i,
  /tmp|temp/i,
  /delete[-_ ]?me/i,
  /foo/i,
  /bar/i,
  /baz/i,
  /asdf|qwerty/i,
  /eval(?:uation)?/i,          // eval harness artifacts, e.g. "Routing Eval Org"
  /1[5-9]\d{11}/,              // 13-digit epoch-ms suffix, e.g. "Proxy Org 1787182155321"
];

function classify(name) {
  if (!name || !name.trim()) {
    return { testArtifact: true, matched: ['(empty name)'] };
  }
  const matched = [];
  for (const re of TEST_PATTERNS) {
    const m = name.match(new RegExp(`\\b${re.source}\\b`, re.flags));
    if (m) matched.push(m[0].toLowerCase());
  }
  return { testArtifact: matched.length > 0, matched };
}

const GENUINE_DISPLAY_LIMIT = 15;

export default async function orgsCommand() {
  const res = await query(`
    SELECT id, name, created_at
    FROM organizations
    ORDER BY created_at DESC
  `);

  const testArtifacts = [];
  const genuine = [];
  for (const row of res.rows) {
    const { testArtifact, matched } = classify(row.name);
    const display = {
      name: (row.name || '(empty)').trim(),
      id: row.id,
      created: row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : '—',
      matched: matched.join(', '),
    };
    (testArtifact ? testArtifacts : genuine).push(display);
  }

  section(`Organizations — ${res.rows.length} total`);
  console.log('');

  if (testArtifacts.length > 0) {
    console.log(red(bold(`TEST-ARTIFACT ORGS (${testArtifacts.length})`)));
    console.log('');
    renderTable(
      [
        { key: 'name', label: 'NAME' },
        { key: 'id', label: 'ID' },
        { key: 'created', label: 'CREATED' },
        { key: 'matched', label: 'MATCHED PATTERN' },
      ],
      testArtifacts
    );
  } else {
    console.log(green('  No test-artifact organization names found.'));
    console.log('');
  }

  console.log(green(bold(`GENUINE-LOOKING SIGNUPS (${genuine.length})`)));
  console.log('');
  if (genuine.length > 0) {
    renderTable(
      [
        { key: 'name', label: 'NAME' },
        { key: 'id', label: 'ID' },
        { key: 'created', label: 'CREATED' },
      ],
      genuine.slice(0, GENUINE_DISPLAY_LIMIT)
    );
    if (genuine.length > GENUINE_DISPLAY_LIMIT) {
      console.log(dim(`  … and ${genuine.length - GENUINE_DISPLAY_LIMIT} more genuine-looking orgs (truncated).`));
      console.log('');
    }
  } else {
    console.log(dim('  (none)'));
    console.log('');
  }

  const pct = res.rows.length > 0 ? Math.round((testArtifacts.length / res.rows.length) * 100) : 0;
  section('Summary');
  console.log(`  ${res.rows.length} organizations · ${genuine.length} genuine-looking · ${testArtifacts.length} test artifacts (${pct}%)`);
  if (testArtifacts.length > 0) {
    console.log('');
    console.log(yellow('  Test-artifact orgs inflate signup counts and can skew spend/usage reports.'));
    console.log(dim('  Review the flagged names above before deleting — pattern matching is heuristic.'));
  }
  console.log('');

  return testArtifacts.length > 0 ? 1 : 0;
}
