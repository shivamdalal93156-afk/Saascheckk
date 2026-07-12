import { pool } from '../src/config/db.js';

async function main() {
  try {
    const res = await pool.query(
      `SELECT org_id, provider, COUNT(*) 
       FROM integrations 
       GROUP BY org_id, provider 
       HAVING COUNT(*) > 1`
    );
    console.log('DUPLICATE_CHECK_RESULTS:', JSON.stringify(res.rows));
  } catch (err) {
    console.error('Error running duplicate check:', err.message);
  } finally {
    await pool.end();
  }
}

main();
