import React, { useEffect, useState, useMemo } from 'react';
import {
  ArrowUpRight,
  Layers,
  Database,
  TrendingUp,
  Sparkles,
  Loader2
} from 'lucide-react';

function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function Dashboard({ token }) {
  const [loading, setLoading] = useState(true);
  const [infraUsage, setInfraUsage] = useState([]);
  const [loopSummary, setLoopSummary] = useState(null);
  const [proxyRoutes, setProxyRoutes] = useState([]);
  const [error, setError] = useState(null);

  // Fetch real data from SaaSCheck backend endpoints
  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const headers = { 'Authorization': `Bearer ${token}` };
        const [usageRes, loopRes, routesRes] = await Promise.all([
          fetch("/api/infra-usage", { headers }),
          fetch("/api/loop-resolutions/summary", { headers }),
          fetch("/api/proxy-routes", { headers }),
        ]);

        const usage = usageRes.ok ? await usageRes.json() : [];
        const loops = loopRes.ok ? await loopRes.json() : null;
        const routes = routesRes.ok ? await routesRes.json() : [];

        if (!cancelled) {
          setInfraUsage(usage);
          setLoopSummary(loops);
          setProxyRoutes(routes);
        }
      } catch (e) {
        if (!cancelled) setError("Could not pull live cost stats from backend.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();

    return () => {
      cancelled = true;
    };
  }, [token]);

  // Aggregate stats
  const totals = useMemo(() => {
    const totalSpend = infraUsage.reduce((s, r) => s + Number(r.cost_usd || 0), 0);
    return { totalSpend };
  }, [infraUsage]);

  // Group and aggregate spend by provider/service
  const spendByService = useMemo(() => {
    const serviceMap = {};
    infraUsage.forEach((item) => {
      const p = item.provider || 'unknown';
      if (!serviceMap[p]) {
        serviceMap[p] = {
          provider: p,
          totalSpend: 0,
          resourceCount: 0,
          isEstimated: false
        };
      }
      serviceMap[p].totalSpend += Number(item.cost_usd || 0);
      serviceMap[p].resourceCount += 1;
      if (item.cost_is_estimated) {
        serviceMap[p].isEstimated = true;
      }
    });
    return Object.values(serviceMap).sort((a, b) => b.totalSpend - a.totalSpend);
  }, [infraUsage]);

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

  return (
    <div className="space-y-6">

      {/* 3 Stats Cards Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

        {/* Card 1: Total Spend (Primary Emerald Card) */}
        <div className="p-5 rounded-lg bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30 transition-all duration-300 hover:scale-[1.02] cursor-pointer group animate-slide-in-up">
          <div className="flex justify-between items-start mb-4">
            <span className="text-xs font-semibold tracking-wide uppercase opacity-90">Total Spend</span>
            <div className="w-8 h-8 rounded-full bg-primary-foreground/20 flex items-center justify-center transition-transform duration-300 group-hover:rotate-45">
              <ArrowUpRight className="w-4 h-4 text-primary-foreground" />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2">
            {formatUsd(totals.totalSpend)}
          </div>
          <div className="flex items-center gap-1 text-xs opacity-85">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Aggregated infrastructure costs</span>
          </div>
        </div>

        {/* Card 2: Estimated Savings Identified */}
        <div className="p-5 rounded-lg bg-card text-foreground border border-border shadow-lg hover:shadow-2xl transition-all duration-300 hover:scale-[1.02] cursor-pointer group animate-slide-in-up" style={{ animationDelay: '100ms' }}>
          <div className="flex justify-between items-start mb-4">
            <span className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">Estimated Savings Identified</span>
            <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center transition-transform duration-300 group-hover:rotate-45">
              <Sparkles className="w-4 h-4 text-primary" />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2 text-foreground">
            {formatUsd(loopSummary?.estimated_cost_saved_total || 0)}
          </div>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <TrendingUp className="w-3.5 h-3.5 text-primary" />
            <span>Loop optimization resolutions savings</span>
          </div>
        </div>

        {/* Card 3: Connected Routes */}
        <div className="p-5 rounded-lg bg-card text-foreground border border-border shadow-lg hover:shadow-2xl transition-all duration-300 hover:scale-[1.02] cursor-pointer group animate-slide-in-up" style={{ animationDelay: '200ms' }}>
          <div className="flex justify-between items-start mb-4">
            <span className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">Connected Routes</span>
            <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center transition-transform duration-300 group-hover:rotate-45">
              <Database className="w-4 h-4 text-primary" />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2 text-foreground">
            {proxyRoutes.length}
          </div>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <TrendingUp className="w-3.5 h-3.5 text-primary" />
            <span>Active secure cost-proxy channels</span>
          </div>
        </div>

      </div>

      {/* Spend by Service Table Card */}
      <div className="bg-card border border-border rounded-lg p-6 shadow-lg animate-slide-in-up" style={{ animationDelay: '300ms' }}>
        <div className="mb-6">
          <h3 className="text-sm font-bold text-foreground">Spend by Service</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Aggregated developer API and cloud infrastructure expenses</p>
        </div>

        {spendByService.length === 0 ? (
          <p className="text-xs text-muted-foreground py-8 text-center">No service spend synced to this workspace.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                  <th className="py-2.5 px-3">Service Provider</th>
                  <th className="py-2.5 px-3 text-right">Resources / Pipelines</th>
                  <th className="py-2.5 px-3 text-right">Total Cost</th>
                  <th className="py-2.5 px-3 text-right">Cost Status</th>
                </tr>
              </thead>
              <tbody>
                {spendByService.map((service, idx) => (
                  <tr key={idx} className="border-b border-border hover:bg-secondary/40 transition-all">
                    <td className="py-3 px-3">
                      <span className="font-semibold text-foreground capitalize">{service.provider}</span>
                    </td>
                    <td className="py-3 px-3 text-right text-muted-foreground font-mono">{service.resourceCount} records</td>
                    <td className="py-3 px-3 text-right font-bold text-foreground font-mono">
                      {formatUsd(service.totalSpend)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {service.isEstimated ? (
                        <span className="text-[9px] px-2 py-0.5 rounded border border-amber-500/20 bg-amber-500/10 text-amber-500 font-extrabold uppercase">
                          Estimated
                        </span>
                      ) : (
                        <span className="text-[9px] px-2 py-0.5 rounded border border-emerald-500/20 bg-emerald-500/10 text-emerald-500 font-extrabold uppercase">
                          Finalized
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  );
}
