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
        headers: { Authorization: `Bearer ${token}` }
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
  console.log('=== VERIFYING /api/dashboard/total-spend AGAINST /api/dashboard/rollup ===\n');

  for (const tf of ['today', 'week', 'month', 'all']) {
    const rollup = await makeRequest(`/api/dashboard/rollup?timeframe=${tf}`);
    const spend = await makeRequest(`/api/dashboard/total-spend?timeframe=${tf}`);

    if (rollup.status !== 200 || spend.status !== 200) {
      throw new Error(`Failed to fetch on ${tf}: rollup=${rollup.status}, spend=${spend.status}`);
    }

    const rSpend = rollup.data.total_spend;
    const sSpend = spend.data.total_spend;
    const match = rSpend === sSpend;

    console.log(`[Timeframe: ${tf.toUpperCase()}]`);
    console.log(`  rollup.total_spend:      $${rSpend}`);
    console.log(`  total-spend.total_spend: $${sSpend}`);
    console.log(`  Match:                   ${match ? 'PASS (100% IDENTICAL)' : 'FAIL'}\n`);

    if (!match) throw new Error(`Mismatch on timeframe ${tf}`);
  }

  console.log('All timeframes verified identical between /api/dashboard/rollup and /api/dashboard/total-spend!');
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
