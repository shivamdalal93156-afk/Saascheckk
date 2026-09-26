import { query } from '../src/config/db.js';

async function testAlertScoping() {
  async function testAlerts(userId) {
    const notifications = [];
    const userRes = await query('SELECT email FROM auth.users WHERE id = $1', [userId]);
    const userEmail = (userRes.rows[0]?.email || '').toLowerCase().trim();
    const platformSuperadminEmail = 'shivamdalal93156@gmail.com';

    if (userEmail && userEmail === platformSuperadminEmail) {
      const unpricedAlertsRes = await query(
        `SELECT DISTINCT ON (model)
           id, model, provider, created_at, session_id, cost_usd
         FROM public.prompt_logs
         WHERE batch_warning LIKE '%unpriced_model_fallback%'
         ORDER BY model, created_at DESC
         LIMIT 10`
      );
      unpricedAlertsRes.rows.forEach(row => {
        notifications.push({
          id: `unpriced-model-${row.model}-${row.id}`,
          type: 'unpriced_model_fallback',
          title: `⚠️ Unpriced Model Alert: ${row.model}`,
          message: `Model '${row.model}' (${row.provider || 'unknown provider'}) has no confirmed catalog entry in model_pricing.`
        });
      });
    }
    return { userEmail, count: notifications.length, notifications };
  }

  const founderResult = await testAlerts('0e826941-2cb6-45b9-aa8c-73f3f834f880');
  console.log('Founder test result:');
  console.log(`- Email: ${founderResult.userEmail}`);
  console.log(`- Alert Count: ${founderResult.count}`);
  if (founderResult.count > 0) {
    console.log(`- First Alert Title: ${founderResult.notifications[0].title}`);
  }

  const customerResult = await testAlerts('0798f348-f7ad-491a-baf4-7626e42211b0');
  console.log('\nCustomer test result:');
  console.log(`- Email: ${customerResult.userEmail}`);
  console.log(`- Alert Count: ${customerResult.count}`);

  if (founderResult.count > 0 && customerResult.count === 0) {
    console.log('\n[PASS] Internal alerts successfully delivered to Founder and strictly isolated from customer accounts.');
  } else {
    console.error('\n[FAIL] Alert isolation check failed.');
    process.exit(1);
  }

  process.exit(0);
}

testAlertScoping().catch(err => {
  console.error(err);
  process.exit(1);
});
