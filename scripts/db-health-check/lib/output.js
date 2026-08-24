// Minimal terminal formatting helpers — no external dependencies.

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;

const paint = (code) => (str) => (useColor ? `[${code}m${str}[0m` : String(str));

export const bold = paint('1');
export const dim = paint('2');
export const red = paint('31');
export const green = paint('32');
export const yellow = paint('33');

export function banner(title, target) {
  console.log('');
  console.log(bold(`  ${title}`));
  if (target) {
    console.log(dim(`  env: ${target.mode}  ·  host: ${target.host}  ·  db: ${target.database}`));
  }
  console.log('');
}

export function section(title) {
  console.log(bold(`— ${title} ${'—'.repeat(Math.max(0, 60 - title.length))}`));
}

const ANSI_RE = /\[\d+m/g;
const visibleLength = (str) => String(str).replace(ANSI_RE, '').length;

function pad(str, width) {
  const s = String(str);
  return s + ' '.repeat(Math.max(0, width - visibleLength(s)));
}

// columns: [{ key, label }]
// rows: array of objects with those keys (values already display-ready strings)
export function renderTable(columns, rows) {
  const widths = columns.map((col) =>
    Math.max(col.label.length, ...rows.map((row) => visibleLength(row[col.key] ?? '')))
  );

  const header = columns.map((col, i) => bold(pad(col.label, widths[i]))).join('  ');
  const separator = widths.map((w) => '—'.repeat(w)).join('  ');

  console.log(header);
  console.log(dim(separator));
  for (const row of rows) {
    console.log(columns.map((col, i) => pad(row[col.key] ?? '', widths[i])).join('  '));
  }
  console.log('');
}
