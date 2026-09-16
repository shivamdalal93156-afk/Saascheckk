import 'dotenv/config';
import http from 'http';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET;
const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';
const USER_ID = 'e985d9a6-8178-4be6-98bc-0024443c575e';

const token = jwt.sign(
  { userId: USER_ID, orgId: ORG_ID, role: 'admin' },
  JWT_SECRET,
  { expiresIn: '1h' }
);

function makeRequest(path) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: 'localhost',
        port: 5000,
        path,
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`
        }
      },
      (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data || '{}') }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function main() {
  const timeframes = ['today', 'week', 'month', 'all'];
  console.log('=== Comparing Card 3 ("Total Saved") Values Across Timeframes ===\n');

  for (const tf of timeframes) {
    const rollup = await makeRequest(`/api/dashboard/rollup?timeframe=${tf}`);
    const waste = await makeRequest(`/api/organization/waste-summary?timeframe=${tf}`);

    const rollupSaved = rollup.data.total_saved;
    const wasteSaved = waste.data.total_saved;

    console.log(`[Timeframe: ${tf.toUpperCase()}]`);
    console.log(`  rollup.total_saved:       saved=$${rollupSaved.total_saved_usd}, baseline=$${rollupSaved.baseline_spend_usd}, pct=${rollupSaved.total_saved_pct}%, requests=${rollupSaved.request_count}`);
    console.log(`  wasteSummary.total_saved: saved=$${wasteSaved.total_saved_usd}, baseline=$${wasteSaved.baseline_spend_usd}, pct=${wasteSaved.total_saved_pct}%, requests=${wasteSaved.request_count}`);
    
    const matches = JSON.stringify(rollupSaved) === JSON.stringify(wasteSaved);
    console.log(`  Match: ${matches ? 'PASS (EXACT MATCH)' : 'FAIL'}\n`);
    if (!matches) throw new Error(`Mismatch on timeframe ${tf}`);
  }

  console.log('All timeframes verified identical!');
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
