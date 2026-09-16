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
  const rollup = await makeRequest('/api/dashboard/rollup?timeframe=all');
  console.log('Status:', rollup.status);
  console.log('Rollup fields:', Object.keys(rollup.data));
  console.log('Rollup total_saved:');
  console.log(JSON.stringify(rollup.data.total_saved, null, 2));

  const waste = await makeRequest('/api/organization/waste-summary?timeframe=all');
  console.log('\nWaste-summary total_saved:');
  console.log(JSON.stringify(waste.data.total_saved, null, 2));

  const match = JSON.stringify(rollup.data.total_saved) === JSON.stringify(waste.data.total_saved);
  console.log('\nDo rollup.total_saved and wasteSummary.total_saved match EXACTLY?', match);

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
