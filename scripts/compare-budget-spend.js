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
  const rollup = await makeRequest('/api/dashboard/rollup');
  const members = await makeRequest('/api/members/budgets');

  console.log('--- Rollup Response (timeframe=all) ---');
  console.log('rollup.total_spend: ', rollup.data.total_spend);
  console.log('rollup.plane1_spend (infra): ', rollup.data.plane1_spend);
  console.log('rollup.plane2_spend (proxy): ', rollup.data.plane2_spend);
  console.log('rollup.saas_spend (manual):  ', rollup.data.saas_spend);

  console.log('\n--- Members Budgets Response ---');
  console.log('Members count:', members.data.length);
  let summedSpend = 0;
  members.data.forEach((m, i) => {
    console.log(`  [${i + 1}] user=${m.name || m.email}: total_spend=${m.total_spend} (type: ${typeof m.total_spend})`);
    summedSpend += parseFloat(m.total_spend || 0);
  });

  console.log('\n--- Comparison ---');
  console.log('Rollup total_spend:      ', rollup.data.total_spend);
  console.log('Summed members total_spend:', summedSpend);
  console.log('Exact equality check:    ', rollup.data.total_spend === summedSpend);
  console.log('Difference:              ', Math.abs(rollup.data.total_spend - summedSpend));

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
