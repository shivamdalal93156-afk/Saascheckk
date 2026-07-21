import React, { useEffect, useState, useMemo } from 'react';
import {
  ArrowUpRight,
  TrendingUp,
  Sparkles,
  Loader2,
  DollarSign,
  Cpu,
  CreditCard,
  Users,
  Percent,
  AlertTriangle
} from 'lucide-react';

function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function Dashboard({ token }) {
  const [loading, setLoading] = useState(true);
  const [rollup, setRollup] = useState(null);
  const [teamsSpend, setTeamsSpend] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const headers = { 'Authorization': `Bearer ${token}` };
        const [rollupRes, teamsRes] = await Promise.all([
          fetch('/api/dashboard/rollup', { headers }),
          fetch('/api/teams/spend-summary', { headers })
        ]);

        const rollupData = rollupRes.ok ? await rollupRes.json() : null;
        const teamsData = teamsRes.ok ? await teamsRes.json() : [];

        if (!cancelled) {
          setRollup(rollupData);
          setTeamsSpend(teamsData);
        }
      } catch (e) {
        if (!cancelled) setError('Could not pull live cost stats from backend.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();

    return () => {
      cancelled = true;
    };
  }, [token]);

  // Find max team spend for scale calculation
  const maxTeamSpend = useMemo(() => {
    if (!teamsSpend || teamsSpend.length === 0) return 1;
    return Math.max(...teamsSpend.map(t => Number(t.total_spend || 0)), 1);
  }, [teamsSpend]);

  if (loading) {
    return (
      <div className="h-64 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <span className="text-xs text-muted-foreground">Loading workspace analytics...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
        {error}
      </div>
    );
  }

  const totalSpend = rollup?.total_spend || 0;
  const saasSpend = rollup?.saas_spend || 0;
  const apiSpend = rollup?.api_spend || 0;
  const savingsTotal = rollup?.estimated_savings_total || 0;
  const wastePct = rollup?.waste_percentage || 0;

  return (
    <div className="space-y-6">

      {/* TOP ROW: 3 Primary Stat Boxes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

        {/* Stat Box 1: Total Spend (Primary Card) */}
        <div className="p-5 rounded-xl bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30 transition-all duration-300 hover:scale-[1.01] cursor-pointer group">
          <div className="flex justify-between items-start mb-3">
            <span className="text-xs font-bold tracking-wider uppercase opacity-90">Total Spend</span>
            <div className="w-8 h-8 rounded-lg bg-primary-foreground/20 flex items-center justify-center transition-transform duration-300 group-hover:rotate-45">
              <DollarSign className="w-4 h-4 text-primary-foreground" />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2">
            {formatUsd(totalSpend)}
          </div>
          <div className="flex items-center gap-1.5 text-xs opacity-85">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Combined SaaS subscriptions + AI API key spend</span>
          </div>
        </div>

        {/* Stat Box 2: SaaS Spend */}
        <div className="p-5 rounded-xl bg-card text-foreground border border-border shadow-md hover:shadow-xl transition-all duration-300 hover:scale-[1.01] cursor-pointer group">
          <div className="flex justify-between items-start mb-3">
            <span className="text-xs font-bold tracking-wider uppercase text-muted-foreground">SaaS Spend</span>
            <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center transition-transform duration-300 group-hover:rotate-12">
              <CreditCard className="w-4 h-4 text-primary" />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2 text-foreground">
            {formatUsd(saasSpend)}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-semibold text-primary">Manual Logs:</span>
            <span>Subscription software costs</span>
          </div>
        </div>

        {/* Stat Box 3: API Spend */}
        <div className="p-5 rounded-xl bg-card text-foreground border border-border shadow-md hover:shadow-xl transition-all duration-300 hover:scale-[1.01] cursor-pointer group">
          <div className="flex justify-between items-start mb-3">
            <span className="text-xs font-bold tracking-wider uppercase text-muted-foreground">API Spend</span>
            <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center transition-transform duration-300 group-hover:rotate-12">
              <Cpu className="w-4 h-4 text-primary" />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2 text-foreground">
            {formatUsd(apiSpend)}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-semibold text-emerald-400">Proxy Gateway:</span>
            <span>AI model inference token usage</span>
          </div>
        </div>

      </div>

      {/* SECONDARY ROW: Optimization & Waste Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

        {/* 1. Waste Detected (Past-tense, factual, audit-grade) */}
        <div className="p-5 rounded-xl bg-card text-foreground border border-border shadow-sm flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Waste Detected</span>
            </div>
            <div className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-[11px] font-bold">
              Audit-Grade Fact
            </div>
          </div>

          <div>
            <div className="text-2xl font-black text-amber-400 font-mono">{formatUsd(rollup?.waste_detected_usd || rollup?.estimated_savings_total || 0)}</div>
            <p className="text-[11px] text-muted-foreground mt-1 title-tooltip" title="Tokens already spent on redundant repeats and unnecessarily verbose prompts, based on actual logged usage.">
              Tokens already spent on redundant repeats and unnecessarily verbose prompts, based on actual logged usage.
            </p>
          </div>
          
          {/* Factual Sub-Breakdown */}
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/50">
            <div className="bg-secondary/40 p-2 rounded-lg border border-border/40">
              <span className="text-[9px] font-bold uppercase text-muted-foreground block">Loop Repeat Waste</span>
              <span className="text-xs font-bold text-amber-400 font-mono">{formatUsd(rollup?.waste_breakdown?.loop_repeat_waste_usd || rollup?.loop_resolution_savings || 0)}</span>
            </div>
            <div className="bg-secondary/40 p-2 rounded-lg border border-border/40">
              <span className="text-[9px] font-bold uppercase text-muted-foreground block">Compression Waste</span>
              <span className="text-xs font-bold text-emerald-400 font-mono">{formatUsd(rollup?.waste_breakdown?.compression_waste_usd || rollup?.prompt_compression_savings || 0)}</span>
            </div>
          </div>
        </div>

        {/* 2. Projected Savings (Forward-looking trend) */}
        <div className="p-5 rounded-xl bg-card text-foreground border border-border shadow-sm flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Projected Savings</span>
            </div>
            <div className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-bold">
              Forward Trend
            </div>
          </div>

          <div>
            <div className="text-2xl font-black text-emerald-400 font-mono">
              ~{formatUsd(rollup?.projected_monthly_savings_usd || 0)} <span className="text-xs font-normal text-muted-foreground">/ month</span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1 title-tooltip" title="Projection based on current usage pattern — not a guarantee.">
              Projection based on current usage pattern — not a guarantee.
            </p>
          </div>

          <div className="bg-emerald-500/5 p-2.5 rounded-lg border border-emerald-500/20 text-[10px] text-emerald-300">
            Estimated monthly cost reduction at current usage rate if loop & prompt optimizations are applied.
          </div>
        </div>

        {/* Waste Token Ratio (%) */}
        <div className="p-5 rounded-xl bg-card text-foreground border border-border shadow-sm flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Percent className="w-4 h-4 text-rose-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Saveable Token Ratio (% Waste)</span>
            </div>
            <div className="text-2xl font-black text-rose-400 font-mono">{wastePct}%</div>
            <p className="text-[11px] text-muted-foreground mt-0.5">Tokens saveable if optimized prompts were utilized (wasted / total * 100)</p>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-bold">
            Efficiency Ratio
          </div>
        </div>

      </div>

      {/* TEAM USAGE CHART */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              <span>Team Usage & Spend Breakdown</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">Combined SaaS subscription + API usage costs aggregated per team</p>
          </div>
          <span className="text-xs font-medium px-2.5 py-1 rounded-md bg-secondary text-muted-foreground border border-border">
            {teamsSpend.length} Teams
          </span>
        </div>

        {teamsSpend.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border">
            No team spend data available yet. Provision developer keys or log SaaS subscriptions assigned to teams.
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            {teamsSpend.map((team) => {
              const apiPct = maxTeamSpend > 0 ? (team.api_spend / maxTeamSpend) * 100 : 0;
              const saasPct = maxTeamSpend > 0 ? (team.saas_spend / maxTeamSpend) * 100 : 0;
              const totalPct = Math.min(100, Math.max(8, ((team.total_spend / maxTeamSpend) * 100)));

              return (
                <div key={team.team_id} className="space-y-1.5 p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-all border border-border/50">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-foreground">{team.team_name}</span>
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-emerald-400 font-semibold">API: {formatUsd(team.api_spend)}</span>
                      <span className="text-primary font-semibold">SaaS: {formatUsd(team.saas_spend)}</span>
                      <span className="font-extrabold text-foreground bg-background px-2 py-0.5 rounded border border-border">
                        Total: {formatUsd(team.total_spend)}
                      </span>
                    </div>
                  </div>

                  {/* Visual Progress Bar */}
                  <div className="w-full h-3 bg-secondary rounded-full overflow-hidden flex">
                    {team.api_spend > 0 && (
                      <div
                        className="h-full bg-emerald-500 transition-all duration-500"
                        style={{ width: `${Math.max(4, (team.api_spend / (team.total_spend || 1)) * totalPct)}%` }}
                        title={`API Spend: ${formatUsd(team.api_spend)}`}
                      />
                    )}
                    {team.saas_spend > 0 && (
                      <div
                        className="h-full bg-primary transition-all duration-500"
                        style={{ width: `${Math.max(4, (team.saas_spend / (team.total_spend || 1)) * totalPct)}%` }}
                        title={`SaaS Spend: ${formatUsd(team.saas_spend)}`}
                      />
                    )}
                    {team.total_spend === 0 && (
                      <div className="h-full bg-muted-foreground/20 w-full" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
}
