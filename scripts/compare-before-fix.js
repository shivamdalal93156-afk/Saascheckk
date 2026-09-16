import 'dotenv/config';
import { query } from '../src/config/db.js';
import { calculateTotalSaved } from '../src/services/wasteLedgerService.js';
import { fetchModelRoutingSummary } from '../src/services/weeklyDigestService.js';

const orgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';

async function main() {
  for (const tf of ['today', 'week', 'month', 'all']) {
    let proxyClause = '';
    let days = 3650;
    if (tf === 'today') { proxyClause = " AND created_at >= NOW() - INTERVAL '1 day'"; days = 1; }
    else if (tf === 'week') { proxyClause = " AND created_at >= NOW() - INTERVAL '7 days'"; days = 7; }
    else if (tf === 'month') { proxyClause = " AND created_at >= NOW() - INTERVAL '30 days'"; days = 30; }

    const [oldSaved, routingSummary, cteRes] = await Promise.all([
      calculateTotalSaved(orgId, tf),
      fetchModelRoutingSummary(orgId, null, days),
      query(`SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend, COUNT(*)::integer as request_count FROM prompt_logs WHERE org_id = $1 ${proxyClause}`, [orgId])
    ]);

    const cte = cteRes.rows[0];
    const autoRoutingUsd = Number(parseFloat(routingSummary.aggregate_routing_savings_usd || 0).toFixed(4));
    const autoRoutingCount = routingSummary.total_auto_routed;
    const cteSpend = Number(parseFloat(cte.plane2_spend || 0).toFixed(4));
    const cteCount = parseInt(cte.request_count || 0, 10);

    console.log(`Timeframe [${tf}]:`);
    console.log(`  auto_routing_usd: old=${oldSaved.breakdown.auto_routing_usd} vs routingSummary=${autoRoutingUsd} (MATCH: ${oldSaved.breakdown.auto_routing_usd === autoRoutingUsd})`);
    console.log(`  actual_spend_usd: old=${oldSaved.actual_spend_usd} vs cte=${cteSpend} (MATCH: ${oldSaved.actual_spend_usd === cteSpend})`);
    console.log(`  request_count: old=${oldSaved.request_count} vs cte=${cteCount} (MATCH: ${oldSaved.request_count === cteCount})`);
  }
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
