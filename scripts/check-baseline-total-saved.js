import { query } from '../src/config/db.js';
import { getFounderWasteSummary } from '../src/services/wasteLedgerService.js';

const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9';

async function main() {
  console.log('=== Step 0: Baseline Check for total_saved ===');
  const summary = await getFounderWasteSummary(ORG_ID, 'all');
  console.log('Current wasteSummary.total_saved for all:');
  console.log(JSON.stringify(summary.total_saved, null, 2));

  for (const tf of ['today', 'week', 'month', 'all']) {
    const s = await getFounderWasteSummary(ORG_ID, tf);
    console.log(`Timeframe: ${tf} -> total_saved_usd: $${s.total_saved?.total_saved_usd}, baseline: $${s.total_saved?.baseline_spend_usd}, pct: ${s.total_saved?.total_saved_pct}%`);
  }
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
