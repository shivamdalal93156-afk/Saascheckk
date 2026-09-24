import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  DollarSign,
  Save,
  AlertOctagon,
  Sparkles,
  TrendingUp,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sliders,
  AlertTriangle,
  Users,
  User,
  RotateCcw
} from 'lucide-react';
import { invalidateClientCache } from './utils/cache.js';

function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatUsdPrecise(n) {
  return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 6 })}`;
}

export default function BudgetAlertsTab({ token }) {
  const [loops, setLoops] = useState([]);
  const [budgetThreshold, setBudgetThreshold] = useState('0.00');
  const [enforcementMode, setEnforcementMode] = useState('alert_only');
  const [inputBudget, setInputBudget] = useState('');
  const [inputEnforcementMode, setInputEnforcementMode] = useState('alert_only');
  const [currentSpend, setCurrentSpend] = useState(0);
  const [expandedLoopId, setExpandedLoopId] = useState(null);

  const [loadingThreshold, setLoadingThreshold] = useState(true);
  const [loadingSpend, setLoadingSpend] = useState(true);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [savingBudget, setSavingBudget] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [members, setMembers] = useState([]);
  const [savedMembers, setSavedMembers] = useState({});
  const [savingMemberId, setSavingMemberId] = useState(null);

  // Runaway Spend Guard Task Cap state
  const [taskCapData, setTaskCapData] = useState(null);
  const [inputTaskCap, setInputTaskCap] = useState('');
  const [loadingTaskCap, setLoadingTaskCap] = useState(true);
  const [savingTaskCap, setSavingTaskCap] = useState(false);

  const fetchBudgetThreshold = async (headers) => {
    try {
      setLoadingThreshold(true);
      const res = await fetch('/api/org-settings/budget-threshold', { headers });
      if (!res.ok) {
        throw new Error('Failed to load budget threshold settings.');
      }
      const budgetData = await res.json();
      const threshold = budgetData.budget_threshold_usd || '0.00';
      const mode = budgetData.enforcement_mode || 'alert_only';
      setBudgetThreshold(threshold);
      const parsedThresh = parseFloat(threshold);
      setInputBudget(parsedThresh > 0 ? parsedThresh.toString() : '');
      setEnforcementMode(mode);
      setInputEnforcementMode(mode);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingThreshold(false);
    }
  };

  const fetchTotalSpend = async (headers) => {
    try {
      setLoadingSpend(true);
      const res = await fetch('/api/dashboard/total-spend', { headers });
      if (!res.ok) {
        throw new Error('Failed to load spend data.');
      }
      const spendData = await res.json();
      setCurrentSpend(spendData.total_spend || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingSpend(false);
    }
  };

  const fetchMembersBudgets = async (headers) => {
    try {
      setLoadingMembers(true);
      const res = await fetch('/api/members/budgets', { headers });
      if (!res.ok) {
        throw new Error('Failed to load employee budget limits.');
      }
      const membersData = await res.json();
      setMembers(membersData || []);

      const initialSaved = {};
      (membersData || []).forEach(m => {
        initialSaved[m.user_id] = {
          budget_limit: m.budget_limit,
          enforcement_mode: m.enforcement_mode || 'block'
        };
      });
      setSavedMembers(initialSaved);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMembers(false);
    }
  };

  const fetchTaskCap = async (headers) => {
    try {
      setLoadingTaskCap(true);
      const res = await fetch('/api/org-settings/task-spend-cap', { headers });
      if (!res.ok) {
        throw new Error('Failed to load task spend cap settings.');
      }
      const data = await res.json();
      setTaskCapData(data);
      if (data.manual_task_cap_usd !== null && data.manual_task_cap_usd !== undefined) {
        setInputTaskCap(data.manual_task_cap_usd.toString());
      } else {
        setInputTaskCap('');
      }
    } catch (err) {
      console.error('Error fetching task spend cap:', err);
    } finally {
      setLoadingTaskCap(false);
    }
  };

  const fetchData = async () => {
    setError('');
    const headers = { Authorization: `Bearer ${token}` };
    await Promise.all([
      fetchBudgetThreshold(headers),
      fetchTotalSpend(headers),
      fetchMembersBudgets(headers),
      fetchTaskCap(headers)
    ]);
  };

  useEffect(() => {
    fetchData();
  }, [token]);

  // Save or Clear Manual Task Spend Cap Handler
  const handleSaveTaskCap = async (e, clear = false) => {
    if (e && e.preventDefault) e.preventDefault();

    let valToSave = null;
    if (!clear) {
      if (!inputTaskCap || inputTaskCap.trim() === '') {
        setError('Please enter a valid dollar amount or click reset.');
        return;
      }
      const parsed = parseFloat(inputTaskCap);
      if (isNaN(parsed) || parsed <= 0) {
        setError('Please enter a valid positive dollar amount for the task cap.');
        return;
      }
      valToSave = parsed;
    }

    try {
      setSavingTaskCap(true);
      setError('');
      setSuccessMsg('');
      const res = await fetch('/api/org-settings/task-spend-cap', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ manual_task_cap_usd: valToSave })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to update task spend cap.');
      }

      const updated = await res.json();
      setTaskCapData(updated);
      if (updated.manual_task_cap_usd !== null && updated.manual_task_cap_usd !== undefined) {
        setInputTaskCap(updated.manual_task_cap_usd.toString());
        setSuccessMsg(`Task cap saved: $${Number(updated.manual_task_cap_usd).toFixed(2)} (manual override).`);
      } else {
        setInputTaskCap('');
        setSuccessMsg(`Task cap reset to system default ($${Number(updated.computed_default_cap_usd).toFixed(2)}).`);
      }
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingTaskCap(false);
    }
  };

  // Check if organization budget or enforcement mode has unsaved modifications
  const isOrgBudgetDirty = (() => {
    const parseLimit = (val) => {
      if (val === '' || val === null || val === undefined) return 0;
      const parsed = parseFloat(val);
      return isNaN(parsed) ? 0 : parsed;
    };

    const currentLimit = parseLimit(inputBudget);
    const savedLimit = parseLimit(budgetThreshold);
    if (currentLimit !== savedLimit) return true;

    const currentMode = inputEnforcementMode || 'alert_only';
    const savedMode = enforcementMode || 'alert_only';
    if (currentMode !== savedMode) return true;

    return false;
  })();

  // Save Budget Threshold Handler
  const handleSaveBudget = async (e) => {
    e.preventDefault();
    if (inputBudget !== '' && isNaN(parseFloat(inputBudget))) {
      setError('Please enter a valid numeric budget value.');
      return;
    }

    try {
      setSavingBudget(true);
      setError('');
      setSuccessMsg('');
      const valToSave = inputBudget.trim() === '' ? 0 : parseFloat(inputBudget);
      const res = await fetch('/api/org-settings/budget-threshold', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ 
          budget_threshold_usd: valToSave,
          enforcement_mode: inputEnforcementMode
        })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to save budget settings.');
      }

      const data = await res.json();
      const updatedThresh = data.budget_threshold_usd || '0.00';
      const updatedMode = data.enforcement_mode || 'alert_only';
      setBudgetThreshold(updatedThresh);
      setEnforcementMode(updatedMode);
      const parsed = parseFloat(updatedThresh);
      setInputBudget(parsed > 0 ? parsed.toString() : '');
      setInputEnforcementMode(updatedMode);
      setSuccessMsg('Budget threshold saved successfully.');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingBudget(false);
    }
  };

  // Dismiss / Suppress Loop Alert Handler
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

      setLoops(loops.filter(l => l.id !== id));
      invalidateClientCache('/api/services/summary');
      if (expandedLoopId === id) setExpandedLoopId(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUpdateMemberLocal = (userId, field, value) => {
    setMembers(prev => prev.map(m => m.user_id === userId ? { ...m, [field]: value } : m));
  };

  const isMemberDirty = (member) => {
    const saved = savedMembers[member.user_id];
    if (!saved) return false;

    const parseLimit = (val) => {
      if (val === '' || val === null || val === undefined) return null;
      const parsed = parseFloat(val);
      return isNaN(parsed) ? null : parsed;
    };

    const currentLimit = parseLimit(member.budget_limit);
    const savedLimit = parseLimit(saved.budget_limit);
    if (currentLimit !== savedLimit) return true;

    const currentMode = member.enforcement_mode || 'block';
    const savedMode = saved.enforcement_mode || 'block';
    if (currentMode !== savedMode) return true;

    return false;
  };

  const handleSaveMemberBudget = async (e, member) => {
    e.preventDefault();
    try {
      setSavingMemberId(member.user_id);
      setError('');
      setSuccessMsg('');
      const payloadLimit = member.budget_limit !== '' && member.budget_limit !== null ? parseFloat(member.budget_limit) : null;
      const payloadMode = member.enforcement_mode || 'block';

      const res = await fetch(`/api/members/${member.user_id}/budget`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ 
          budget_limit: payloadLimit,
          enforcement_mode: payloadMode
        })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to update employee budget.');
      }

      setSavedMembers(prev => ({
        ...prev,
        [member.user_id]: {
          budget_limit: payloadLimit,
          enforcement_mode: payloadMode
        }
      }));

      setSuccessMsg(`Budget settings saved for ${member.name}.`);
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingMemberId(null);
    }
  };

  const thresholdVal = parseFloat(budgetThreshold);
  const isBudgetExceeded = !loadingThreshold && !loadingSpend && thresholdVal > 0 && currentSpend > thresholdVal;
  const spendPct = thresholdVal > 0 ? Math.min(100, Math.round((currentSpend / thresholdVal) * 100)) : 0;

  return (
    <div className="space-y-8">

      {/* Exceeded Banner */}
      {isBudgetExceeded && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 shadow-lg flex items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-3">
            <AlertOctagon className="w-6 h-6 text-rose-500 flex-shrink-0" />
            <div>
              <h4 className="font-bold text-sm">
                {enforcementMode === 'block' ? 'Workspace Budget Exceeded - Traffic Blocked' : 'Workspace Budget Threshold Exceeded'}
              </h4>
              <p className="text-xs text-rose-300 mt-0.5">
                {enforcementMode === 'block' 
                  ? `Spent ${formatUsd(currentSpend)} / ${formatUsd(thresholdVal)}. Upstream API traffic is currently BLOCKED.`
                  : `Spent ${formatUsd(currentSpend)} / ${formatUsd(thresholdVal)}. Mode is Alert Only.`
                }
              </p>
            </div>
          </div>
          <span className={`px-3 py-1 rounded-full text-white font-black text-xs uppercase ${enforcementMode === 'block' ? 'bg-rose-600' : 'bg-amber-600'}`}>
            {enforcementMode === 'block' ? 'Blocked' : 'Alerting'}
          </span>
        </div>
      )}

      {/* Success / Error Messages */}
      {error && (
        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-lg bg-emerald-500/10 dark:bg-sky-500/10 border border-emerald-500/20 dark:border-sky-500/20 text-emerald-600 dark:text-sky-400 text-xs flex items-center gap-2 font-bold">
          <CheckCircle2 className="w-4 h-4" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* SECTION 1: Budget Governance Settings */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-6">
        <div className="flex items-center justify-between border-b border-border/60 pb-4">
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <Sliders className="w-5 h-5 text-primary" />
              <span>Budget Governance & Threshold Configuration</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">Set organization spend ceilings and trigger automated cost containment alerts</p>
          </div>
          <button
            onClick={fetchData}
            disabled={loadingThreshold || loadingSpend || loadingMembers || loadingTaskCap}
            className="p-2 rounded-lg bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground transition-all disabled:opacity-50"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${(loadingThreshold || loadingSpend || loadingMembers || loadingTaskCap) ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Current Spend Card */}
          <div className="p-5 rounded-xl bg-secondary/30 border border-border space-y-2">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Current Organization Spend</span>
            {loadingSpend ? (
              <div className="space-y-2 py-0.5">
                <div className="h-9 w-36 bg-secondary/80 rounded-lg animate-pulse" />
                <div className="h-3.5 w-48 bg-secondary/60 rounded animate-pulse" />
              </div>
            ) : (
              <>
                <div className="text-3xl font-black text-foreground font-mono">{formatUsd(currentSpend)}</div>
                <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-primary" />
                  <span>Combined SaaS + AI API key spend</span>
                </div>
              </>
            )}
          </div>

          {/* Spend Limit & Visual Progress */}
          <div className="p-5 rounded-xl bg-secondary/30 border border-border space-y-3 lg:col-span-2 flex flex-col justify-between">
            {loadingThreshold ? (
              <div className="space-y-4 py-1">
                <div className="flex items-center justify-between">
                  <div className="h-4 w-52 bg-secondary/80 rounded animate-pulse" />
                  <div className="h-5 w-24 bg-secondary/80 rounded animate-pulse" />
                </div>
                <div className="w-full h-3 bg-secondary/60 rounded-full animate-pulse border border-border/50" />
                <div className="flex flex-col md:flex-row items-center gap-3 pt-2">
                  <div className="h-9 w-full md:flex-1 bg-secondary/80 rounded-lg animate-pulse" />
                  <div className="h-9 w-full md:w-[150px] bg-secondary/80 rounded-lg animate-pulse" />
                  <div className="h-9 w-full md:w-28 bg-secondary/80 rounded-lg animate-pulse" />
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">
                    {loadingSpend ? (
                      <span className="inline-block h-3.5 w-44 bg-secondary/80 rounded animate-pulse align-middle" />
                    ) : thresholdVal > 0 ? (
                      `${formatUsd(currentSpend)} of ${formatUsd(thresholdVal)} used — ${spendPct}%`
                    ) : (
                      `No budget threshold set — ${formatUsd(currentSpend)} total spend`
                    )}
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    enforcementMode === 'block' 
                      ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' 
                      : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                  }`}>
                    Mode: {enforcementMode === 'block' ? 'Block Traffic' : 'Alert Only'}
                  </span>
                </div>

                {/* Progress bar */}
                <div className="w-full h-3 bg-secondary rounded-full overflow-hidden border border-border">
                  <div
                    className={`h-full transition-all duration-500 ${isBudgetExceeded ? 'bg-rose-500 shadow-lg shadow-rose-500/50' : spendPct > 80 ? 'bg-amber-500' : 'bg-primary'}`}
                    style={{ width: `${thresholdVal > 0 ? spendPct : 0}%` }}
                  />
                </div>

                {/* Threshold Edit Form */}
                <form onSubmit={handleSaveBudget} className="flex flex-col md:flex-row items-center gap-3 pt-2">
                  <div className="relative flex-1 w-full">
                    <DollarSign className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Set Monthly Budget Threshold ($)"
                      value={inputBudget}
                      onChange={(e) => setInputBudget(e.target.value)}
                      className="w-full h-9 pl-9 pr-4 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary font-mono"
                    />
                  </div>
                  <div className="flex items-center gap-2 w-full md:w-auto">
                    <select
                      value={inputEnforcementMode}
                      onChange={(e) => setInputEnforcementMode(e.target.value)}
                      className="h-9 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-semibold focus:outline-none focus:border-primary w-full md:w-[150px]"
                    >
                      <option value="alert_only">Alert Only</option>
                      <option value="block">Block Traffic</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={savingBudget || !isOrgBudgetDirty}
                    title={isOrgBudgetDirty ? 'Save settings' : 'No changes to save'}
                    className={`h-9 px-4 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all w-full md:w-auto ${
                      isOrgBudgetDirty
                        ? 'bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm shadow-primary/25 ring-1 ring-primary/50 cursor-pointer'
                        : 'bg-secondary hover:bg-secondary/80 text-muted-foreground border border-border/50 cursor-not-allowed opacity-75'
                    }`}
                  >
                    {savingBudget ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>{savingBudget ? 'Saving...' : 'Save Settings'}</span>
                  </button>
                </form>
              </>
            )}
          </div>

        </div>
      </div>

      {/* SECTION: Runaway Spend Guard Task Cap Override */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-4">
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-indigo-400" />
              <span>Runaway Spend Guard — Task Cap Override</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Alert ceiling for autonomous multi-turn agent tasks. Alert-only (non-blocking).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
              taskCapData?.cap_source === 'manual_override'
                ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30'
                : 'bg-secondary text-muted-foreground border-border'
            }`}>
              {taskCapData?.cap_source === 'manual_override' ? 'Custom Setting' : 'System Default'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
          <div className="p-4 rounded-xl bg-secondary/30 border border-border space-y-1">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Applicable Task Cap</span>
            {loadingTaskCap ? (
              <div className="h-8 w-32 bg-secondary/80 rounded animate-pulse" />
            ) : (
              <div>
                <div className="text-2xl font-black text-foreground font-mono">
                  {formatUsd(taskCapData?.applicable_cap_usd || 25)}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 font-medium">
                  {taskCapData?.cap_source === 'manual_override'
                    ? `Currently: ${formatUsd(taskCapData?.manual_task_cap_usd)} (your setting)`
                    : `Currently: ${formatUsd(taskCapData?.computed_default_cap_usd || 25)} (system default)`}
                </p>
              </div>
            )}
          </div>

          <div className="md:col-span-2 p-4 rounded-xl bg-secondary/20 border border-border space-y-3">
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <div className="relative flex-1 w-full">
                <DollarSign className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Set Custom Cap in USD (e.g. 50.00)"
                  value={inputTaskCap}
                  onChange={(e) => setInputTaskCap(e.target.value)}
                  disabled={loadingTaskCap || savingTaskCap}
                  className="w-full h-9 pl-9 pr-4 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={(e) => handleSaveTaskCap(e, false)}
                  disabled={loadingTaskCap || savingTaskCap || !inputTaskCap}
                  className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer w-full sm:w-auto"
                >
                  {savingTaskCap ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>Save Cap</span>
                </button>

                {taskCapData?.manual_task_cap_usd !== null && taskCapData?.manual_task_cap_usd !== undefined && (
                  <button
                    type="button"
                    onClick={(e) => handleSaveTaskCap(e, true)}
                    disabled={loadingTaskCap || savingTaskCap}
                    className="h-9 px-3 rounded-lg bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground border border-border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer w-full sm:w-auto"
                    title="Reset to system default"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground">
              Overrides the automatic distribution-derived task cap for all developer keys in this organization. When a task reaches this cumulative spend, an alert notification is sent. Upstream requests are not interrupted.
            </p>
          </div>
        </div>
      </div>

      {/* SECTION 2: Employee Budgets */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-6">
        <div className="flex items-center justify-between border-b border-border/60 pb-4">
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <Users className="w-5 h-5 text-sky-400" />
              <span>Employee Budget Limits</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">Set individual limits and enforcement modes for users in your workspace.</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4 w-1/3">Spend / Limit Progress</th>
                <th className="py-3 px-4">Budget Limit ($)</th>
                <th className="py-3 px-4">Enforcement</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loadingMembers ? (
                [1, 2, 3].map((rowKey) => (
                  <tr key={rowKey} className="border-b border-border/50">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-secondary/80 animate-pulse flex-shrink-0" />
                        <div className="space-y-1.5">
                          <div className="h-3.5 w-24 bg-secondary/80 rounded animate-pulse" />
                          <div className="h-2.5 w-36 bg-secondary/60 rounded animate-pulse" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="space-y-2 w-full">
                        <div className="h-3 w-32 bg-secondary/80 rounded animate-pulse" />
                        <div className="w-full h-2 bg-secondary/60 rounded-full animate-pulse" />
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="w-24 h-8 rounded-lg bg-secondary/80 animate-pulse" />
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="w-28 h-8 rounded-lg bg-secondary/80 animate-pulse" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="h-8 w-16 rounded-lg bg-secondary/80 animate-pulse inline-block" />
                    </td>
                  </tr>
                ))
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan="5" className="py-8 text-center text-xs text-muted-foreground">
                    No employees found in this organization.
                  </td>
                </tr>
              ) : (
                members.map((member) => {
                  const limitVal = parseFloat(member.budget_limit) || 0;
                  const spendVal = parseFloat(member.total_spend) || 0;
                  const pct = limitVal > 0 ? Math.min(100, Math.round((spendVal / limitVal) * 100)) : 0;
                  const isExceeded = limitVal > 0 && spendVal > limitVal;
                  const isDirty = isMemberDirty(member);

                  return (
                    <tr key={member.user_id} className={`border-b border-border/50 hover:bg-secondary/20 transition-all ${isDirty ? 'bg-primary/[0.03]' : ''}`}>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
                            <User className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-foreground">{member.name}</div>
                            <div className="text-[10px] text-muted-foreground">{member.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-1.5 w-full">
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span className="text-foreground font-semibold">
                              {limitVal > 0 
                                ? `${formatUsd(spendVal)} of ${formatUsd(limitVal)} used — ${pct}%`
                                : `${formatUsd(spendVal)} used — No limit set`
                              }
                            </span>
                          </div>
                          <div className="w-full h-2 bg-secondary rounded-full overflow-hidden border border-border">
                            <div
                              className={`h-full transition-all duration-500 ${
                                isExceeded 
                                  ? 'bg-rose-500 shadow-sm shadow-rose-500/50' 
                                  : pct > 80 
                                  ? 'bg-amber-500' 
                                  : 'bg-sky-500'
                              }`}
                              style={{ width: `${limitVal > 0 ? pct : 0}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Unlimited"
                          value={member.budget_limit === null ? '' : member.budget_limit}
                          onChange={(e) => handleUpdateMemberLocal(member.user_id, 'budget_limit', e.target.value)}
                          className="w-24 h-8 px-2 rounded-lg bg-background border border-border text-xs font-mono focus:outline-none focus:border-primary"
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          value={member.enforcement_mode || 'block'}
                          onChange={(e) => handleUpdateMemberLocal(member.user_id, 'enforcement_mode', e.target.value)}
                          className="h-8 px-2 rounded-lg bg-background border border-border text-xs font-semibold focus:outline-none focus:border-primary"
                        >
                          <option value="alert_only">Alert Only</option>
                          <option value="block">Block Traffic</option>
                        </select>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={(e) => handleSaveMemberBudget(e, member)}
                          disabled={savingMemberId === member.user_id}
                          title={isDirty ? 'Unsaved changes' : undefined}
                          className={`h-8 px-3 rounded-lg text-xs font-bold transition-all disabled:opacity-50 inline-flex items-center gap-1.5 ${
                            isDirty
                              ? 'bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm shadow-primary/25 ring-1 ring-primary/50'
                              : 'bg-secondary hover:bg-secondary/80 text-foreground'
                          }`}
                        >
                          {savingMemberId === member.user_id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className={`w-3.5 h-3.5 ${isDirty ? 'text-primary-foreground' : 'text-muted-foreground'}`} />
                          )}
                          <span>Save</span>
                          {isDirty && savingMemberId !== member.user_id && (
                            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 2: Active Loop Alerts & Prompt Optimization Resolutions (Disabled/Paused) */}
      {false && (
        <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
          <div className="flex items-center justify-between border-b border-border/60 pb-4">
            <div>
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-400" />
                <span>Active Loop Alerts & Prompt Optimizations</span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">Automated detection of infinite loops, redundant tokens, and AI prompt fixes</p>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-extrabold">
              {loops.length} Alerts Active
            </span>
          </div>

          {loops.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border flex flex-col items-center gap-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 dark:text-sky-400" />
              <span className="font-bold text-foreground">No active loop alerts detected!</span>
              <span>Your AI prompt executions are operating cleanly with no infinite loops flagged.</span>
            </div>
          ) : (
            <div className="space-y-4">
              {loops.map((loop) => {
                const isExpanded = expandedLoopId === loop.id;
                let detailsObj = {};
                try {
                  detailsObj = typeof loop.loop_details === 'string' ? JSON.parse(loop.loop_details) : (loop.loop_details || {});
                } catch (e) {
                  detailsObj = {};
                }

                return (
                  <div key={loop.id} className="border border-border rounded-xl bg-secondary/20 overflow-hidden shadow-sm transition-all hover:border-border/80">
                    <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                          <AlertTriangle className="w-5 h-5 text-amber-400" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-bold text-sm text-foreground">{loop.project_name || 'Stuck Loop Flagged'}</h4>
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 uppercase">
                              {loop.status}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Developer: <span className="text-foreground font-semibold">{loop.developer_email || 'Dev Key'}</span> • Flagged: {new Date(loop.flagged_at).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right font-mono">
                          <div className="text-xs font-bold text-amber-400">Save {formatUsdPrecise(loop.estimated_cost_saved)}</div>
                          <div className="text-[10px] text-muted-foreground">{(loop.estimated_tokens_saved || 0).toLocaleString()} tokens saveable</div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setExpandedLoopId(isExpanded ? null : loop.id)}
                            className="px-3 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1 border border-border transition-all"
                          >
                            {isExpanded ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            <span>{isExpanded ? 'Hide Fix' : 'View Fix'}</span>
                          </button>
                          <button
                            onClick={() => handleDismissLoop(loop.id)}
                            className="p-1.5 rounded-lg bg-destructive/10 hover:bg-destructive/20 text-destructive transition-all"
                            title="Dismiss Alert"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="p-4 bg-background border-t border-border space-y-3 text-xs animate-fade-in">
                        <div className="flex items-center gap-2 font-bold text-primary">
                          <Sparkles className="w-4 h-4" />
                          <span>AI Optimization Recommendation</span>
                        </div>

                        {loop.resolved_prompt ? (
                          <div className="space-y-2">
                            <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Suggested Optimized Prompt:</span>
                            <pre className="p-3 rounded-lg bg-card border border-border font-mono text-xs text-foreground overflow-x-auto whitespace-pre-wrap">
                              {loop.resolved_prompt}
                            </pre>
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground italic">
                            Reason: {loop.failed_reason || 'Loop pattern detected. Refactor prompt parameters to avoid repetitive generation.'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
