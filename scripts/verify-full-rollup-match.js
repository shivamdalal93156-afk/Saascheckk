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
  console.log('=== FULL VERIFICATION OF ROLLUP VALUES ACROSS ALL 4 TIMEFRAMES ===\n');

  for (const tf of timeframes) {
    const rollup = await makeRequest(`/api/dashboard/rollup?timeframe=${tf}`);
    const waste = await makeRequest(`/api/organization/waste-summary?timeframe=${tf}`);

    if (rollup.status !== 200) throw new Error(`Rollup returned ${rollup.status} on ${tf}`);
    if (waste.status !== 200) throw new Error(`Waste-summary returned ${waste.status} on ${tf}`);

    const d = rollup.data;
    const w = waste.data;

    console.log(`[Timeframe: ${tf.toUpperCase()}]`);
    console.log(`  Status:               ${rollup.status}`);
    console.log(`  total_spend:          $${d.total_spend}`);
    console.log(`  api_spend:            $${d.api_spend}`);
    console.log(`  saas_spend:           $${d.saas_spend}`);
    console.log(`  plane1_spend:         $${d.plane1_spend}`);
    console.log(`  plane2_spend:         $${d.plane2_spend}`);
    console.log(`  routes_count:         ${d.routes_count}`);
    console.log(`  teams_count:          ${d.teams_count}`);
    console.log(`  total_saved_usd:      $${d.total_saved?.total_saved_usd}`);
    console.log(`  total_saved_pct:      ${d.total_saved?.total_saved_pct}%`);
    console.log(`  baseline_spend_usd:   $${d.total_saved?.baseline_spend_usd}`);
    console.log(`  request_count:        ${d.total_saved?.request_count}`);
    console.log(`  breakdown:            `, d.total_saved?.breakdown);

    // Assert exact equality between rollup.total_saved and waste.total_saved
    const totalSavedMatches = JSON.stringify(d.total_saved) === JSON.stringify(w.total_saved);
    console.log(`  Rollup vs Waste-Summary total_saved match: ${totalSavedMatches ? 'PASS (100% IDENTICAL)' : 'FAIL'}\n`);

    if (!totalSavedMatches) {
      console.error('Mismatch details:', { rollup: d.total_saved, waste: w.total_saved });
      process.exit(1);
    }
  }

  console.log('All 4 timeframes passed with 100% exact numerical match!');
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
