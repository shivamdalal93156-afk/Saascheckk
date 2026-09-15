import { query } from '../src/config/db.js';

async function checkIndexes() {
  console.log('================================================================');
  console.log('DATABASE INDEX AUDIT FOR HOT-PATH TABLES');
  console.log('================================================================\n');

  const tables = [
    'prompt_logs',
    'infra_usage',
    'manual_spend',
    'developer_keys',
    'teams',
    'team_members',
    'proxy_routes',
    'waste_ledger',
    'routing_suggestions_log',
    'cache_breakpoint_telemetry',
    'diff_context_telemetry',
    'context_compaction_telemetry',
    'weekly_digests'
  ];

  for (const table of tables) {
    const res = await query(`
      SELECT
        i.relname AS index_name,
        a.attname AS column_name,
        ix.indisunique AS is_unique,
        ix.indisprimary AS is_primary,
        pg_get_indexdef(ix.indexrelid) AS index_def
      FROM pg_class t
      JOIN pg_index ix ON t.oid = ix.indrelid
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
      WHERE t.relkind = 'r' AND t.relname = $1
      ORDER BY i.relname, a.attnum
    `, [table]);

    console.log(`>>> TABLE: ${table}`);
    if (res.rows.length === 0) {
      console.log('    [WARNING] NO INDEXES FOUND (not even PK)!');
    } else {
      const indexMap = {};
      res.rows.forEach(r => {
        if (!indexMap[r.index_name]) {
          indexMap[r.index_name] = { def: r.index_def, cols: [] };
        }
        indexMap[r.index_name].cols.push(r.column_name);
      });
      Object.entries(indexMap).forEach(([idxName, info]) => {
        console.log(`    - ${idxName} (${info.cols.join(', ')}): ${info.def}`);
      });
    }
    console.log('');
  }

  process.exit(0);
}

checkIndexes().catch(console.error);
