import { pool } from '../src/config/db.js';

async function main() {
  console.log('=== Checking Foreign Keys for the 8 tables ===\n');

  const tables = [
    'alert_events',
    'alert_rules',
    'employees',
    'org_members',
    'subscriptions',
    'teams',
    'usage_records',
    'users'
  ];

  try {
    // Query foreign keys pointing to or from these tables
    const fkRes = await pool.query(`
      SELECT
        tc.table_name AS source_table,
        kcu.column_name AS source_column,
        ccu.table_name AS target_table,
        ccu.column_name AS target_column,
        tc.constraint_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND tc.table_schema = 'public'
        AND (tc.table_name = ANY($1) OR ccu.table_name = ANY($1));
    `, [tables]);

    console.log('Foreign Key Constraints involving these 8 tables:');
    console.table(fkRes.rows);

    // Query columns of public.users
    console.log('\n=== Columns in public.users ===');
    const colsRes = await pool.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users'
      ORDER BY ordinal_position;
    `);
    console.table(colsRes.rows);

    // Check if there are foreign keys on our core tables pointing to any of these 8 tables
    console.log('\n=== Checking if organizations/team_members/integrations point to public.users ===');
    const coreFkRes = await pool.query(`
      SELECT
        tc.table_name AS source_table,
        kcu.column_name AS source_column,
        ccu.table_schema AS target_schema,
        ccu.table_name AS target_table,
        ccu.column_name AS target_column,
        tc.constraint_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND tc.table_schema = 'public'
        AND tc.table_name IN ('organizations', 'team_members', 'integrations');
    `);
    console.table(coreFkRes.rows);

  } catch (err) {
    console.error('Error querying information_schema:', err.message);
  } finally {
    await pool.end();
  }
}

main();
