import express from 'express';
import { query } from '../config/db.js';
import { requireAuth, requirePlatformAdmin } from '../middleware/auth.js';
import { runEvalSuite, compareRuns, isOptimizationSafe } from '../services/evalHarnessService.js';

const router = express.Router();

// All internal eval harness routes are strictly auth-gated to platform superadmin (shivamdalal93156@gmail.com)
router.use(requireAuth, requirePlatformAdmin);

/**
 * GET /api/internal/eval-harness/tasks
 * List all seeded eval tasks
 */
router.get('/tasks', async (req, res) => {
  try {
    const tasksRes = await query(
      `SELECT id, name, category, expected_turns, success_criteria, created_at
       FROM public.eval_tasks
       ORDER BY category ASC, name ASC`
    );
    res.json({ tasks: tasksRes.rows });
  } catch (err) {
    console.error('Error fetching eval tasks:', err);
    res.status(500).json({ error: 'Failed to fetch eval tasks' });
  }
});

/**
 * POST /api/internal/eval-harness/run
 * Execute an eval suite run
 */
router.post('/run', async (req, res) => {
  try {
    const { mode = 'baseline', optimizationFlags = {}, taskIds = null, model = 'claude-sonnet-5' } = req.body;
    const orgId = req.user?.orgId || null;
    const developerKeyId = req.user?.developerKeyId || null;

    const result = await runEvalSuite({
      mode,
      optimizationFlags,
      taskIds,
      model,
      orgId,
      developerKeyId
    });

    res.json(result);
  } catch (err) {
    console.error('Error running eval suite:', err);
    res.status(500).json({ error: err.message || 'Failed to execute eval suite' });
  }
});

/**
 * GET /api/internal/eval-harness/runs
 * List historical suite runs with aggregate summaries
 */
router.get('/runs', async (req, res) => {
  try {
    const summaryRes = await query(
      `SELECT 
         suite_run_id,
         mode,
         optimization_flags,
         COUNT(*) as total_tasks,
         COUNT(*) FILTER (WHERE success = true) as passed_count,
         COUNT(*) FILTER (WHERE success = false) as failed_count,
         ROUND(COUNT(*) FILTER (WHERE success = true)::numeric / COUNT(*)::numeric, 4) as success_rate,
         ROUND(AVG(cost_usd)::numeric, 6) as mean_cost_usd,
         ROUND(SUM(cost_usd)::numeric, 6) as total_cost_usd,
         ROUND(AVG(turns)::numeric, 2) as mean_turns,
         ROUND(AVG(latency_ms)::numeric, 0) as mean_latency_ms,
         MIN(created_at) as created_at
       FROM public.eval_runs
       GROUP BY suite_run_id, mode, optimization_flags
       ORDER BY created_at DESC
       LIMIT 50`
    );
    res.json({ suite_runs: summaryRes.rows });
  } catch (err) {
    console.error('Error fetching eval runs history:', err);
    res.status(500).json({ error: 'Failed to fetch eval runs history' });
  }
});

/**
 * GET /api/internal/eval-harness/runs/:suiteRunId
 * Get detailed per-task runs for a specific suite run
 */
router.get('/runs/:suiteRunId', async (req, res) => {
  try {
    const { suiteRunId } = req.params;
    const runsRes = await query(
      `SELECT er.*, et.name as task_name, et.category
       FROM public.eval_runs er
       JOIN public.eval_tasks et ON er.task_id = et.id
       WHERE er.suite_run_id = $1
       ORDER BY et.category ASC, et.name ASC`,
      [suiteRunId]
    );

    if (runsRes.rows.length === 0) {
      return res.status(404).json({ error: 'Suite run not found' });
    }

    res.json({ suite_run_id: suiteRunId, runs: runsRes.rows });
  } catch (err) {
    console.error('Error fetching suite run details:', err);
    res.status(500).json({ error: 'Failed to fetch suite run details' });
  }
});

/**
 * GET /api/internal/eval-harness/compare/:baselineId/:optimizedId
 * Compare baseline and optimized runs with hard quality gate evaluation
 */
router.get('/compare/:baselineId/:optimizedId', async (req, res) => {
  try {
    const { baselineId, optimizedId } = req.params;
    const comparison = await compareRuns(baselineId, optimizedId);
    res.json(comparison);
  } catch (err) {
    console.error('Error comparing eval runs:', err);
    res.status(500).json({ error: err.message || 'Failed to compare eval runs' });
  }
});

export default router;
