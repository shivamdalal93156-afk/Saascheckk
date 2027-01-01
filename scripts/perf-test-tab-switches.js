import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error('JWT_SECRET is required');
const ORG_ID = '710ee5ef-745b-41b4-a177-80dcae7386e9'; // shivamdalal93156's Organisation
const USER_ID = 'e7b16543-0987-4321-abcd-1234567890ab';

const token = jwt.sign({ userId: USER_ID, orgId: ORG_ID, role: 'admin' }, JWT_SECRET, { expiresIn: '1d' });
const BASE_URL = 'http://localhost:5000';

async function measureFetch(endpoint) {
  const start = performance.now();
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const text = await res.text();
  const elapsed = (performance.now() - start).toFixed(2);
  let json;
  try { json = JSON.parse(text); } catch (_) { json = text; }
  return { status: res.status, elapsedMs: Number(elapsed), sizeBytes: text.length, data: json };
}

async function runTest() {
  console.log('================================================================');
  console.log('PERFORMANCE AUDIT: TAB-SWITCHING & ENDPOINT BENCHMARK');
  console.log(`Org ID: ${ORG_ID}`);
  console.log('================================================================\n');

  // TAB 1: OVERVIEW (Dashboard.jsx)
  console.log('>>> [TAB SWITCH 1: OVERVIEW (Dashboard.jsx)]');
  console.log('Fires 4 endpoints concurrently (Promise.all):');
  const t0 = performance.now();
  const [rollup, teams, waste, insights] = await Promise.all([
    measureFetch('/api/dashboard/rollup?timeframe=week'),
    measureFetch('/api/teams/spend-summary'),
    measureFetch('/api/organization/waste-summary?timeframe=week'),
    measureFetch('/api/organization/weekly-insights')
  ]);
  const totalOverviewMs = (performance.now() - t0).toFixed(2);

  console.log(`  1. /api/dashboard/rollup?timeframe=week  : ${rollup.elapsedMs}ms (${rollup.status}, ${rollup.sizeBytes} bytes)`);
  console.log(`  2. /api/teams/spend-summary             : ${teams.elapsedMs}ms (${teams.status}, ${teams.sizeBytes} bytes)`);
  console.log(`  3. /api/organization/waste-summary     : ${waste.elapsedMs}ms (${waste.status}, ${waste.sizeBytes} bytes)`);
  console.log(`  4. /api/organization/weekly-insights   : ${insights.elapsedMs}ms (${insights.status}, ${insights.sizeBytes} bytes)`);
  console.log(`  >> TOTAL OVERVIEW TAB LOAD TIME (Concurrent) : ${totalOverviewMs}ms\n`);

  // TAB 2: SERVICES (ServicesTab.jsx)
  console.log('>>> [TAB SWITCH 2: SERVICES (ServicesTab.jsx)]');
  const services = await measureFetch('/api/services/summary');
  console.log(`  1. /api/services/summary                 : ${services.elapsedMs}ms (${services.status}, ${services.sizeBytes} bytes)\n`);

  // TAB 3: API USAGE (ApiUsageTab.jsx)
  console.log('>>> [TAB SWITCH 3: API USAGE (ApiUsageTab.jsx)]');
  const logs = await measureFetch('/api/proxy/logs?limit=100');
  console.log(`  1. /api/proxy/logs?limit=100            : ${logs.elapsedMs}ms (${logs.status}, ${logs.sizeBytes} bytes)\n`);

  // TAB 4: BUDGET & ALERTS (BudgetAlertsTab.jsx)
  console.log('>>> [TAB SWITCH 4: BUDGET & ALERTS (BudgetAlertsTab.jsx)]');
  console.log('Fires 4 endpoints concurrently (Promise.all):');
  const tBudget = performance.now();
  const [loops, budgetThresh, budgetRollup, membersBudgets] = await Promise.all([
    measureFetch('/api/loop-resolutions'),
    measureFetch('/api/org-settings/budget-threshold'),
    measureFetch('/api/dashboard/rollup'),
    measureFetch('/api/members/budgets')
  ]);
  const totalBudgetMs = (performance.now() - tBudget).toFixed(2);

  console.log(`  1. /api/loop-resolutions                : ${loops.elapsedMs}ms (${loops.status}, ${loops.sizeBytes} bytes)`);
  console.log(`  2. /api/org-settings/budget-threshold   : ${budgetThresh.elapsedMs}ms (${budgetThresh.status}, ${budgetThresh.sizeBytes} bytes)`);
  console.log(`  3. /api/dashboard/rollup                : ${budgetRollup.elapsedMs}ms (${budgetRollup.status}, ${budgetRollup.sizeBytes} bytes)`);
  console.log(`  4. /api/members/budgets                 : ${membersBudgets.elapsedMs}ms (${membersBudgets.status}, ${membersBudgets.sizeBytes} bytes)`);
  console.log(`  >> TOTAL BUDGET & ALERTS TAB LOAD TIME  : ${totalBudgetMs}ms\n`);

  // TAB 5: INTEGRATIONS (IntegrationsTab.jsx)
  console.log('>>> [TAB SWITCH 5: INTEGRATIONS (IntegrationsTab.jsx)]');
  const assignees = await measureFetch('/api/members/assignee-options');
  console.log(`  1. /api/members/assignee-options        : ${assignees.elapsedMs}ms (${assignees.status}, ${assignees.sizeBytes} bytes)\n`);

  // TAB 6: TEAM / MEMBERS (TeamMembersTab.jsx)
  console.log('>>> [TAB SWITCH 6: TEAM & MEMBERS (TeamMembersTab.jsx)]');
  const members = await measureFetch('/api/members/assignments');
  console.log(`  1. /api/members/assignments             : ${members.elapsedMs}ms (${members.status}, ${members.sizeBytes} bytes)\n`);

  console.log('================================================================');
  console.log('TEST COMPLETE');
  console.log('================================================================');
}

runTest().catch(console.error);
