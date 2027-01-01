import 'dotenv/config';
import http from 'http';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error('JWT_SECRET is required');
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
  console.log('Testing endpoints on backend port 5000...');

  // Overview Tab endpoints
  console.log('\n--- Overview Tab Current Endpoints ---');
  const epOverview = [
    `/api/dashboard/rollup?timeframe=all`,
    `/api/teams/spend-summary`,
    `/api/organization/waste-summary?timeframe=all`,
    `/api/organization/weekly-insights`
  ];
  for (const ep of epOverview) {
    const r = await makeRequest(ep);
    console.log(`Endpoint: ${ep} -> Status: ${r.status}`);
  }

  // Budget & Alerts Tab endpoints
  console.log('\n--- Budget & Alerts Tab Current Endpoints ---');
  const epBudget = [
    `/api/loop-resolutions`,
    `/api/org-settings/budget-threshold`,
    `/api/dashboard/total-spend`,
    `/api/dashboard/rollup`,
    `/api/members/budgets`
  ];
  for (const ep of epBudget) {
    const r = await makeRequest(ep);
    console.log(`Endpoint: ${ep} -> Status: ${r.status}`);
  }

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
