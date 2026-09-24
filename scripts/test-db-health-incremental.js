import { query, pool } from '../src/config/db.js';
import {
  resolveIncrementalTaskIdentity,
  reserveTaskSpendAsync,
  settleTaskSpendAsync
} from '../src/services/spendGuard.js';

async function main() {
  const realOrgId = '710ee5ef-745b-41b4-a177-80dcae7386e9';

  // Fetch all 39 db-health-check logs in chronological order
  const res = await query(`
    SELECT id, session_id, developer_key_id, created_at, cost_usd, prompt_text
    FROM public.prompt_logs
    WHERE org_id = $1 AND prompt_text ILIKE '%db-health-check%'
    ORDER BY created_at ASC;
  `, [realOrgId]);

  const logs = res.rows;
  console.log(`Fetched ${logs.length} real historical 'db-health-check' prompt logs.\n`);

  // Clean any test tasks before running
  await query(`DELETE FROM public.shadow_spend_guard_log WHERE task_id LIKE 'test_replay_%'`);
  await query(`DELETE FROM public.task_spend_ledger WHERE task_id LIKE 'test_replay_%'`);

  // We will assign a synthetic initial taskId for the replay namespace, or let resolveIncrementalTaskIdentity create it
  // Let's inspect how resolveIncrementalTaskIdentity assigns them.
  // Note: candidateTasks in resolveIncrementalTaskIdentity queries task_spend_ledger where updated_at > NOW() - 6 hours.
  // Since real logs have created_at from historical dates (e.g. days/weeks ago), in a live replay we want the ledger's
  // updated_at to be simulated as the log's created_at, OR we insert into the ledger as we go!
  
  // Let's track:
  const taskAssignments = [];
  const taskTotals = new Map(); // taskId -> totalCost
  const resolutionBreakdown = {};

  // For the simulation, let's step through each log:
  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];
    const cost = Number(log.cost_usd) || 0;
    let parsedPrompt = null;
    try { parsedPrompt = JSON.parse(log.prompt_text); } catch (e) {}

    // Resolve incremental task identity
    const identity = await resolveIncrementalTaskIdentity({
      orgId: realOrgId,
      developerKeyId: log.developer_key_id,
      sessionId: log.session_id,
      headers: {},
      parsedPrompt
    });

    resolutionBreakdown[identity.resolutionMethod] = (resolutionBreakdown[identity.resolutionMethod] || 0) + 1;

    taskAssignments.push({
      turn: i + 1,
      logId: log.id,
      sessionId: log.session_id,
      assignedTaskId: identity.taskId,
      method: identity.resolutionMethod,
      costUsd: cost
    });

    const currentTotal = (taskTotals.get(identity.taskId) || 0) + cost;
    taskTotals.set(identity.taskId, currentTotal);

    // Reserve and settle in the ledger so the next turn can find this active candidate in task_spend_ledger!
    await reserveTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: log.developer_key_id,
      taskId: identity.taskId,
      sessionId: log.session_id,
      reservationCost: 0.05,
      parsedPrompt
    });

    await settleTaskSpendAsync({
      orgId: realOrgId,
      developerKeyId: log.developer_key_id,
      sessionId: log.session_id,
      taskId: identity.taskId,
      reservationCost: 0.05,
      actualCost: cost,
      promptLogId: log.id,
      resolutionMethod: identity.resolutionMethod,
      applicableCapUsd: 25.0,
      capSource: 'test_replay',
      wouldBlock: false
    });
  }

  console.log('===========================================================================');
  console.log('REPLAY RESULTS: 39-TURN DB-HEALTH-CHECK THROUGH INCREMENTAL HASH RESOLVER');
  console.log('===========================================================================');
  console.log(`Total Requests Processed: ${logs.length}`);
  console.log(`Unique Tasks Produced:    ${taskTotals.size}`);
  console.log('\nResolution Methods Breakdown:');
  console.table(resolutionBreakdown);

  console.log('\nAggregated Task Totals:');
  const summary = [];
  for (const [taskId, totalCost] of taskTotals.entries()) {
    const turns = taskAssignments.filter(t => t.assignedTaskId === taskId);
    summary.push({
      taskId,
      turnCount: turns.length,
      totalCostUsd: `$${totalCost.toFixed(4)}`,
      sessionsCount: new Set(turns.map(t => t.sessionId)).size,
      firstTurn: turns[0].turn,
      lastTurn: turns[turns.length - 1].turn
    });
  }
  console.table(summary);

  // Clean test rows from ledger and shadow log
  for (const taskId of taskTotals.keys()) {
    await query(`DELETE FROM public.shadow_spend_guard_log WHERE task_id = $1`, [taskId]);
    await query(`DELETE FROM public.task_spend_ledger WHERE task_id = $1`, [taskId]);
  }

  await pool.end();
}

main().catch(console.error);
