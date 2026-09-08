import { pool } from '../src/config/db.js';

async function checkRLS() {
  try {
    const res = await pool.query(`
      SELECT 
        relname AS table_name, 
        relrowsecurity AS rls_enabled, 
        relforcerowsecurity AS rls_forced 
      FROM pg_class 
      WHERE relnamespace = 'public'::regnamespace 
        AND relkind = 'r' 
      ORDER BY relrowsecurity, relname;
    `);
    
    console.log('=== Public Tables RLS Status ===');
    console.table(res.rows);
    
    const disabled = res.rows.filter(r => !r.rls_enabled);
    const enabled = res.rows.filter(r => r.rls_enabled);
    
    console.log(`\nTotal tables: ${res.rows.length}`);
    console.log(`RLS Enabled: ${enabled.length}`);
    console.log(`RLS Disabled (POTENTIALLY EXPOSED): ${disabled.length}`);
    
    if (disabled.length > 0) {
      console.log('\nTables with RLS Disabled:');
      disabled.forEach(t => console.log(` - ${t.table_name}`));
    }
  } catch (err) {
    console.error('Error checking RLS status:', err);
  } finally {
    await pool.end();
  }
}

checkRLS();
