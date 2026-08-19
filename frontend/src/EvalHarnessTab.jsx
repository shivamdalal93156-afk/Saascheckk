import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Play,
  RotateCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Layers,
  Cpu,
  Clock,
  DollarSign,
  TrendingDown,
  TrendingUp,
  Activity,
  Filter
} from 'lucide-react';

export default function EvalHarnessTab({ token }) {
  const [tasks, setTasks] = useState([]);
  const [suiteRuns, setSuiteRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [runMode, setRunMode] = useState('baseline');
  const [selectedModel, setSelectedModel] = useState('claude-sonnet-5');
  const [optFlags, setOptFlags] = useState({
    cacheBreakpointOptimizer: false,
    contextCompaction: false,
    brokenTruncation: false
  });

  // Comparison State
  const [baselineRunId, setBaselineRunId] = useState('');
  const [optimizedRunId, setOptimizedRunId] = useState('');
  const [comparison, setComparison] = useState(null);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState('');

  const fetchInitialData = async () => {
    setLoading(true);
    setError('');
    try {
      const [tasksRes, runsRes] = await Promise.all([
        fetch('/api/internal/eval-harness/tasks', { headers: { 'Authorization': `Bearer ${token}` } }),
        fetch('/api/internal/eval-harness/runs', { headers: { 'Authorization': `Bearer ${token}` } })
      ]);

      if (tasksRes.ok) {
        const data = await tasksRes.json();
        setTasks(data.tasks || []);
      }
      if (runsRes.ok) {
        const data = await runsRes.json();
        const runs = data.suite_runs || [];
        setSuiteRuns(runs);

        // Auto-select latest baseline and optimized for comparison
        const latestBase = runs.find(r => r.mode === 'baseline');
        const latestOpt = runs.find(r => r.mode === 'optimized');
        if (latestBase) setBaselineRunId(latestBase.suite_run_id);
        if (latestOpt) setOptimizedRunId(latestOpt.suite_run_id);
      }
    } catch (err) {
      console.error('Error loading eval harness data:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) fetchInitialData();
  }, [token]);

  useEffect(() => {
    if (baselineRunId && optimizedRunId && baselineRunId !== optimizedRunId) {
      runComparison(baselineRunId, optimizedRunId);
    }
  }, [baselineRunId, optimizedRunId]);

  const handleRunSuite = async () => {
    setRunning(true);
    setError('');
    try {
      const res = await fetch('/api/internal/eval-harness/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          mode: runMode,
          optimizationFlags: runMode === 'optimized' ? optFlags : {},
          model: selectedModel
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to run eval suite');

      await fetchInitialData();
      if (runMode === 'baseline') {
        setBaselineRunId(data.suite_run_id);
      } else {
        setOptimizedRunId(data.suite_run_id);
      }
    } catch (err) {
      setError(`Suite execution failed: ${err.message}`);
    } finally {
      setRunning(false);
    }
  };

  const runComparison = async (baseId, optId) => {
    setComparing(true);
    try {
      const res = await fetch(`/api/internal/eval-harness/compare/${baseId}/${optId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setComparison(data);
      }
    } catch (err) {
      console.error('Comparison fetch error:', err);
    } finally {
      setComparing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-primary" />
            <h1 className="text-xl font-bold text-foreground">Correctness & Regression Eval Harness</h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Internal measurement gate to prove optimization safety and prevent quality/turn-count regressions before production rollout.
          </p>
        </div>

        <button
          onClick={fetchInitialData}
          disabled={loading || running}
          className="px-3 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all self-start md:self-auto"
        >
          <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {error && (
        <div className="p-4 bg-destructive/10 border border-destructive/20 text-destructive text-xs rounded-xl flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Runner Control Card */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
        <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
          <Play className="w-4 h-4 text-emerald-400" />
          Trigger Suite Execution
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-1">Execution Mode</label>
            <select
              value={runMode}
              onChange={(e) => setRunMode(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="baseline">Baseline (Unoptimized Path)</option>
              <option value="optimized">Optimized (Feature Flags Active)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-1">Model Under Test</label>
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="claude-sonnet-5">Anthropic Claude Sonnet 5</option>
              <option value="claude-opus-5">Anthropic Claude Opus 5</option>
              <option value="gpt-5.6-sol">OpenAI GPT-5.6 Sol</option>
              <option value="deepseek-v4-pro">DeepSeek V4 Pro</option>
              <option value="glm-5.2">Zhipu GLM-5.2</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              onClick={handleRunSuite}
              disabled={running}
              className="w-full px-4 py-2 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-sm disabled:opacity-50"
            >
              <Play className={`w-3.5 h-3.5 ${running ? 'animate-spin' : ''}`} />
              <span>{running ? 'Running Suite Tasks...' : `Run ${runMode.toUpperCase()} Suite`}</span>
            </button>
          </div>
        </div>

        {runMode === 'optimized' && (
          <div className="p-4 bg-secondary/40 border border-border/50 rounded-lg space-y-2">
            <span className="text-xs font-bold text-foreground">Optimization Flags to Evaluate:</span>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={optFlags.cacheBreakpointOptimizer}
                  onChange={(e) => setOptFlags(prev => ({ ...prev, cacheBreakpointOptimizer: e.target.checked }))}
                  className="rounded border-border text-primary focus:ring-primary"
                />
                <span className="text-muted-foreground font-mono">cacheBreakpointOptimizer</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={optFlags.contextCompaction}
                  onChange={(e) => setOptFlags(prev => ({ ...prev, contextCompaction: e.target.checked }))}
                  className="rounded border-border text-primary focus:ring-primary"
                />
                <span className="text-muted-foreground font-mono">contextCompaction</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-destructive">
                <input
                  type="checkbox"
                  checked={optFlags.brokenTruncation}
                  onChange={(e) => setOptFlags(prev => ({ ...prev, brokenTruncation: e.target.checked }))}
                  className="rounded border-destructive text-destructive focus:ring-destructive"
                />
                <span className="font-mono font-bold">brokenTruncation (Test Gate Failure)</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Comparison Selector & Hard Gate Decision Banner */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" />
            Suite Comparison & Hard Gate Verification
          </h2>

          <div className="flex items-center gap-2 text-xs">
            <div>
              <span className="text-muted-foreground mr-1.5 font-medium">Baseline:</span>
              <select
                value={baselineRunId}
                onChange={(e) => setBaselineRunId(e.target.value)}
                className="bg-background border border-border rounded px-2 py-1 text-xs text-foreground font-mono"
              >
                {suiteRuns.filter(r => r.mode === 'baseline').map(r => (
                  <option key={r.suite_run_id} value={r.suite_run_id}>
                    {r.suite_run_id.slice(0, 8)} ({new Date(r.created_at).toLocaleTimeString()})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="text-muted-foreground mr-1.5 font-medium">Optimized:</span>
              <select
                value={optimizedRunId}
                onChange={(e) => setOptimizedRunId(e.target.value)}
                className="bg-background border border-border rounded px-2 py-1 text-xs text-foreground font-mono"
              >
                {suiteRuns.filter(r => r.mode === 'optimized').map(r => (
                  <option key={r.suite_run_id} value={r.suite_run_id}>
                    {r.suite_run_id.slice(0, 8)} ({new Date(r.created_at).toLocaleTimeString()})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {comparing ? (
          <div className="p-6 text-center text-xs text-muted-foreground">Evaluating comparison and gating...</div>
        ) : comparison ? (
          <div className="space-y-4">
            {/* Gate Result Banner */}
            <div className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${
              comparison.gate_result?.is_safe
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                : 'bg-destructive/10 border-destructive/30 text-destructive'
            }`}>
              <div className="flex items-center gap-3">
                {comparison.gate_result?.is_safe ? (
                  <CheckCircle2 className="w-6 h-6 flex-shrink-0" />
                ) : (
                  <XCircle className="w-6 h-6 flex-shrink-0" />
                )}
                <div>
                  <div className="text-sm font-bold uppercase tracking-wider">
                    {comparison.gate_result?.is_safe ? 'HARD GATE: PASS (SAFE TO ROLL OUT)' : 'HARD GATE: FAIL (BLOCKED FROM ROLLOUT)'}
                  </div>
                  <div className="text-xs opacity-90 mt-0.5">{comparison.gate_result?.reason}</div>
                </div>
              </div>

              <div className="text-right flex-shrink-0 font-mono">
                <div className="text-xs uppercase text-muted-foreground">Proven Cost Savings</div>
                <div className="text-xl font-bold">{comparison.proven_savings_pct}%</div>
              </div>
            </div>

            {/* Metrics Overview Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-secondary/30 border border-border rounded-lg space-y-1 font-mono">
                <span className="text-[11px] text-muted-foreground uppercase">Success Rate</span>
                <div className="text-base font-bold text-foreground">
                  {(comparison.optimized_success_rate * 100).toFixed(1)}%
                  <span className="text-xs ml-1 font-normal opacity-75">({(comparison.baseline_success_rate * 100).toFixed(1)}% base)</span>
                </div>
              </div>

              <div className="p-3 bg-secondary/30 border border-border rounded-lg space-y-1 font-mono">
                <span className="text-[11px] text-muted-foreground uppercase">Regressed Tasks</span>
                <div className={`text-base font-bold ${comparison.regressed_tasks_count > 0 ? 'text-destructive' : 'text-emerald-400'}`}>
                  {comparison.regressed_tasks_count}
                </div>
              </div>

              <div className="p-3 bg-secondary/30 border border-border rounded-lg space-y-1 font-mono">
                <span className="text-[11px] text-muted-foreground uppercase">Mean Turns Delta</span>
                <div className="text-base font-bold text-foreground">
                  {comparison.turns_increase_pct}%
                  <span className="text-xs ml-1 font-normal opacity-75">({comparison.mean_turns_optimized} vs {comparison.mean_turns_baseline})</span>
                </div>
              </div>

              <div className="p-3 bg-secondary/30 border border-border rounded-lg space-y-1 font-mono">
                <span className="text-[11px] text-muted-foreground uppercase">Cost / Task</span>
                <div className="text-base font-bold text-foreground">
                  ${comparison.mean_cost_optimized_usd}
                  <span className="text-xs ml-1 font-normal opacity-75">(${comparison.mean_cost_baseline_usd} base)</span>
                </div>
              </div>
            </div>

            {/* Per-Task Comparison Table */}
            <div className="overflow-x-auto border border-border rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-secondary/50 text-muted-foreground border-b border-border uppercase font-mono text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5">Task Name</th>
                    <th className="px-4 py-2.5">Baseline</th>
                    <th className="px-4 py-2.5">Optimized</th>
                    <th className="px-4 py-2.5">Turns</th>
                    <th className="px-4 py-2.5 text-right">Cost Delta</th>
                    <th className="px-4 py-2.5 text-center">Gate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {comparison.task_comparisons?.map((t) => (
                    <tr key={t.task_id} className="hover:bg-secondary/20 transition-colors">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-primary">{t.category}</td>
                      <td className="px-4 py-2.5 font-medium text-foreground max-w-[280px] truncate">{t.task_name}</td>
                      <td className="px-4 py-2.5 font-mono">
                        {t.baseline_success ? (
                          <span className="text-emerald-400 font-bold">PASS</span>
                        ) : (
                          <span className="text-destructive font-bold">FAIL</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        {t.optimized_success ? (
                          <span className="text-emerald-400 font-bold">PASS</span>
                        ) : (
                          <span className="text-destructive font-bold">FAIL</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-muted-foreground">{t.optimized_turns} (base {t.baseline_turns})</td>
                      <td className="px-4 py-2.5 font-mono text-right text-foreground">
                        ${t.optimized_cost_usd.toFixed(6)}
                        <span className={`text-[10px] ml-1.5 ${t.cost_savings_pct >= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                          ({t.cost_savings_pct}%)
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono">
                        {t.regressed ? (
                          <span className="px-2 py-0.5 rounded bg-destructive/10 text-destructive border border-destructive/20 text-[10px] font-bold">
                            REGRESSED
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
                            SAFE
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="p-6 text-center text-xs text-muted-foreground">Select two runs to compare.</div>
        )}
      </div>

      {/* Historical Runs Table */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
        <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
          <Clock className="w-4 h-4 text-muted-foreground" />
          Suite Execution History
        </h2>

        <div className="overflow-x-auto border border-border rounded-lg">
          <table className="w-full text-xs text-left">
            <thead className="bg-secondary/50 text-muted-foreground border-b border-border uppercase font-mono text-[10px]">
              <tr>
                <th className="px-4 py-2.5">Run ID</th>
                <th className="px-4 py-2.5">Mode</th>
                <th className="px-4 py-2.5">Tasks</th>
                <th className="px-4 py-2.5">Success Rate</th>
                <th className="px-4 py-2.5">Mean Cost</th>
                <th className="px-4 py-2.5">Mean Turns</th>
                <th className="px-4 py-2.5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 font-mono">
              {suiteRuns.map((r) => (
                <tr key={r.suite_run_id} className="hover:bg-secondary/20 transition-colors">
                  <td className="px-4 py-2.5 text-primary font-bold">{r.suite_run_id.slice(0, 8)}...</td>
                  <td className="px-4 py-2.5">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      r.mode === 'baseline' ? 'bg-secondary text-foreground' : 'bg-primary/10 text-primary border border-primary/20'
                    }`}>
                      {r.mode}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">{r.total_tasks}</td>
                  <td className="px-4 py-2.5 text-foreground">{(parseFloat(r.success_rate) * 100).toFixed(1)}%</td>
                  <td className="px-4 py-2.5 text-foreground">${parseFloat(r.mean_cost_usd).toFixed(6)}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{r.mean_turns}</td>
                  <td className="px-4 py-2.5 text-muted-foreground text-[11px]">{new Date(r.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
