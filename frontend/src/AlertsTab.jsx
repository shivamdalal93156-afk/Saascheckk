import React, { useState, useEffect } from 'react';
import {
  AlertTriangle, Eye, EyeOff, Trash2, DollarSign, Save,
  TrendingUp, Calendar, User, Sparkles, AlertOctagon, HelpCircle,
  RefreshCw
} from 'lucide-react';

export default function AlertsTab({ token }) {
  const [loops, setLoops] = useState([]);
  const [budgetThreshold, setBudgetThreshold] = useState('0.00');
  const [inputBudget, setInputBudget] = useState('');
  const [currentSpend, setCurrentSpend] = useState(0);
  const [expandedLoopId, setExpandedLoopId] = useState(null);

  const [loading, setLoading] = useState(true);
  const [savingBudget, setSavingBudget] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const fetchData = async () => {
    try {
      setError('');
      const headers = { Authorization: `Bearer ${token}` };

      const [loopsRes, budgetRes, usageRes] = await Promise.all([
        fetch('/api/loop-resolutions', { headers }),
        fetch('/api/org-settings/budget-threshold', { headers }),
        fetch('/api/infra-usage', { headers })
      ]);

      if (!loopsRes.ok || !budgetRes.ok || !usageRes.ok) {
        throw new Error('Failed to load alerts data.');
      }

      const loopsData = await loopsRes.json();
      const budgetData = await budgetRes.json();
      const usageData = await usageRes.json();

      setLoops(loopsData);

      const threshold = budgetData.budget_threshold_usd || '0.00';
      setBudgetThreshold(threshold);
      setInputBudget(parseFloat(threshold).toString());

      // Compute total spend from all infra usage records
      const total = usageData.reduce((acc, row) => acc + parseFloat(row.cost_usd || 0), 0);
      setCurrentSpend(total);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [token]);

  // Save Budget
  const handleSaveBudget = async (e) => {
    e.preventDefault();
    if (inputBudget === '' || isNaN(parseFloat(inputBudget))) {
      setError('Please enter a valid budget number.');
      return;
    }

    try {
      setSavingBudget(true);
      setError('');
      setSuccessMsg('');
      const res = await fetch('/api/org-settings/budget-threshold', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ budget_threshold_usd: parseFloat(inputBudget) })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to save budget settings.');
      }

      const data = await res.json();
      setBudgetThreshold(data.budget_threshold_usd);
      setSuccessMsg('Budget threshold saved successfully.');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingBudget(false);
    }
  };

  // Dismiss Loop Alert
  const handleDismissLoop = async (id) => {
    if (!window.confirm('Are you sure you want to dismiss this loop alert?')) {
      return;
    }
    try {
      setError('');
      const res = await fetch(`/api/loop-resolutions/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'dismissed' })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to dismiss loop.');
      }

      // Update loops state directly or refetch
      setLoops(loops.filter(l => l.id !== id));
      if (expandedLoopId === id) {
        setExpandedLoopId(null);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const formatUsd = (num) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(num);
  };

  const formatUsdPrecise = (num) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4 }).format(num);
  };

  const thresholdVal = parseFloat(budgetThreshold);
  const isBudgetExceeded = thresholdVal > 0 && currentSpend > thresholdVal;

  if (loading) {
    return <div className="text-center py-12 text-muted-foreground text-xs">Loading alerts & budgets...</div>;
  }

  return (
    <div className="space-y-6">

      {/* Budget Limit Exceeded Warning Banner */}
      {isBudgetExceeded && (
        <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 shadow-lg flex items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-3">
            <AlertOctagon className="w-6 h-6 text-red-500 flex-shrink-0" />
            <div>
              <span className="font-extrabold text-sm block uppercase tracking-wider">Budget Threshold Breached</span>
              <span className="text-xs opacity-90 block mt-0.5">
                You've crossed your monthly threshold of <strong className="text-foreground">{formatUsd(thresholdVal)}</strong>.
                Your current cycle spend is at <strong className="text-foreground font-mono">{formatUsd(currentSpend)}</strong>.
              </span>
            </div>
          </div>
          <span className="text-[10px] uppercase font-bold border border-red-500/30 bg-red-500/10 px-2 py-0.5 rounded text-red-500">
            Action Required
          </span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-semibold">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-xs font-semibold">
          {successMsg}
        </div>
      )}

      <div className="max-w-3xl mx-auto space-y-6">

        {/* Left Side: Loop Alerts List (Disabled/Paused for now) */}
        {false && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-foreground">Active Loop Alerts</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Caught redundant infinite request sequences needing mitigation</p>
              </div>
              <span className="text-xs font-mono font-bold bg-secondary px-2.5 py-1 rounded text-muted-foreground">
                {loops.length} Alert{loops.length !== 1 ? 's' : ''}
              </span>
            </div>

            {loops.length === 0 ? (
              <div className="p-12 rounded-lg bg-card border border-border text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-secondary/50 flex items-center justify-center mx-auto text-primary">
                  <Sparkles className="w-5 h-5 text-emerald-500" />
                </div>
                <h4 className="text-xs font-bold text-foreground">Zero stuck loops detected</h4>
                <p className="text-[11px] text-muted-foreground max-w-sm mx-auto">
                  No active infinite loop diagnostics. All virtual cost proxies are operating efficiently.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {loops.map(loop => {
                  const isExpanded = expandedLoopId === loop.id;
                  const detailReason = loop.loop_details?.reason || 'Redundant sequential calls';
                  const score = loop.loop_details?.jaccard_score || 0.95;
                  return (
                    <div key={loop.id} className="rounded-lg bg-card border border-border overflow-hidden transition-all shadow-md">
                      <div className="p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] px-2 py-0.5 rounded border border-amber-500/20 bg-amber-500/10 text-amber-500 font-extrabold uppercase font-mono">
                              STUCK LOOP
                            </span>
                            <span className="text-xs text-muted-foreground font-mono">Project: {loop.project_name}</span>
                          </div>
                          <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-primary" />
                            <span>{loop.developer_name}</span>
                            <span className="text-muted-foreground/60 font-normal">in session</span>
                            <span className="font-mono text-muted-foreground text-[11px]">{loop.session_id}</span>
                          </h4>
                        </div>

                        <div className="flex items-center gap-4 sm:self-center self-stretch justify-between">
                          <div className="text-right">
                            <div className="font-mono font-bold text-amber-500 text-xs">
                              {formatUsdPrecise(Number(loop.estimated_cost_saved))} wasted
                            </div>
                            <div className="text-[10px] text-muted-foreground font-mono mt-0.5">
                              {loop.estimated_tokens_saved} tokens
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => setExpandedLoopId(isExpanded ? null : loop.id)}
                              type="button"
                              className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition"
                              title={isExpanded ? 'Collapse' : 'Expand Details'}
                            >
                              {isExpanded ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                            <button
                              onClick={() => handleDismissLoop(loop.id)}
                              type="button"
                              className="p-1.5 rounded hover:bg-red-500/10 text-muted-foreground hover:text-red-500 transition"
                              title="Dismiss Alert"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="px-4 pb-4 pt-2 border-t border-border bg-secondary/20 space-y-3.5 animate-slide-in-up">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[11px]">
                            <div>
                              <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-1">Diagnostic Detail</span>
                              <div className="p-2.5 rounded bg-card border border-border space-y-1">
                                <div><span className="text-muted-foreground">Trigger Reason:</span> <span className="font-semibold text-foreground">{detailReason}</span></div>
                                <div><span className="text-muted-foreground">Similarity Coefficient:</span> <span className="font-mono text-foreground font-bold">{(score * 100).toFixed(1)}% match</span></div>
                                <div><span className="text-muted-foreground">Detected:</span> <span className="font-mono text-foreground">{new Date(loop.flagged_at).toLocaleString()}</span></div>
                              </div>
                            </div>

                            <div>
                              <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-1">Grounding Recommendation</span>
                              <div className="p-2.5 rounded bg-card border border-border text-foreground leading-relaxed whitespace-pre-line italic">
                                {loop.resolved_prompt ? loop.resolved_prompt : "No mitigation suggestion generated. Check prompt configuration."}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Right Side: Budget Threshold Settings Card */}
        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-bold text-foreground">Budget Governance</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Control monthly spending ceilings</p>
          </div>

          <div className="p-5 rounded-lg bg-card border border-border shadow-lg space-y-4">
            <div className="flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-primary" />
              <h4 className="text-xs font-bold text-foreground">Monthly USD Spend Cap</h4>
            </div>

            <p className="text-xs text-muted-foreground">
              Define the maximum monthly target spend. Crossing this ceiling fires warning banners.
            </p>

            <form onSubmit={handleSaveBudget} className="space-y-4">
              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Monthly Spend Cap ($)</label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-muted-foreground font-mono">$</span>
                  <input
                    type="text"
                    value={inputBudget}
                    onChange={(e) => setInputBudget(e.target.value)}
                    placeholder="250.00"
                    className="w-full text-xs p-2.5 pl-7 rounded bg-secondary border border-border text-foreground font-mono focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Status Indicator */}
              <div className="p-2.5 rounded bg-secondary/40 border border-border text-[11px] text-muted-foreground flex justify-between">
                <span>Active Cap:</span>
                <span className="font-bold text-foreground font-mono">{formatUsd(thresholdVal)}</span>
              </div>

              <button
                type="submit"
                disabled={savingBudget}
                className="w-full py-2 px-4 rounded bg-primary text-primary-foreground font-bold hover:bg-primary/95 text-xs transition duration-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {savingBudget ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Governance Cap
              </button>
            </form>
          </div>

          {/* Quick Metrics display */}
          <div className="p-5 rounded-lg bg-card border border-border shadow-lg space-y-3.5">
            <h4 className="text-xs font-bold text-foreground flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-primary" />
              <span>Current Cycle Summary</span>
            </h4>
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Total Incurred:</span>
                <span className="font-mono text-foreground font-bold">{formatUsd(currentSpend)}</span>
              </div>
              <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${isBudgetExceeded ? 'bg-red-500' : 'bg-primary'}`}
                  style={{ width: `${Math.min(100, (thresholdVal > 0 ? (currentSpend / thresholdVal * 100) : 0))}%` }}
                ></div>
              </div>
              <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                <span>0%</span>
                <span>{thresholdVal > 0 ? `${(currentSpend / thresholdVal * 100).toFixed(0)}% used` : 'no cap'}</span>
                <span>100%</span>
              </div>
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
