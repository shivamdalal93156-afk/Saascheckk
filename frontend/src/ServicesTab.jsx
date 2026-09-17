import React, { useState, useEffect } from 'react';
import {
  Cpu,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Trash2,
  PlusCircle,
  Sparkles,
  Search,
  Filter,
  HelpCircle,
  ChevronDown
} from 'lucide-react';
import { getCachedData, setCachedData, invalidateClientCache } from './utils/cache.js';

function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 6 })}`;
}

export default function ServicesTab({ token, onOpenLogSubModal, onOpenConnectModal, onRefreshDashboard }) {
  const cachedServices = getCachedData('/api/services/summary');
  const [loading, setLoading] = useState(() => !cachedServices);
  const [servicesData, setServicesData] = useState(() => cachedServices || { api_services: [], saas_subscriptions: [], connected_integrations: [] });
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSections, setExpandedSections] = useState({ A: true, B: true, C: true });

  const toggleSection = (section) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const fetchServices = async (isBackground = false) => {
    if (!isBackground) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch('/api/services/summary', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        throw new Error(`HTTP error ${res.status}`);
      }
      const data = await res.json();
      setCachedData('/api/services/summary', data);
      setServicesData(data);
    } catch (err) {
      if (!isBackground) {
        setError(err.message || 'Failed to load services data');
      }
    } finally {
      if (!isBackground) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (token) {
      const hasCache = !!getCachedData('/api/services/summary');
      fetchServices(hasCache);
    }
  }, [token]);

  const handleDeleteSubscription = async (id) => {
    if (!window.confirm('Are you sure you want to delete this subscription record?')) return;
    try {
      const res = await fetch(`/api/manual-spend/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Failed to delete subscription');
      invalidateClientCache('/api/services/summary');
      invalidateClientCache('/api/dashboard/rollup');
      invalidateClientCache('/api/members/assignments');
      await fetchServices();
      if (onRefreshDashboard) onRefreshDashboard();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteIntegration = async (id, provider) => {
    if (!window.confirm(`Are you sure you want to disconnect ${provider.toUpperCase()} integration?`)) return;
    try {
      const res = await fetch(`/api/integrations/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Failed to disconnect integration');
      invalidateClientCache('/api/services/summary');
      invalidateClientCache('/api/dashboard/rollup');
      await fetchServices();
      if (onRefreshDashboard) onRefreshDashboard();
    } catch (err) {
      alert(err.message);
    }
  };

  const filteredApiServices = (servicesData.api_services || []).filter(s =>
    (s.label || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (s.provider || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredSaasSubs = (servicesData.saas_subscriptions || []).filter(s =>
    (s.provider || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (s.description || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-8">

      {error && (
        <div className="p-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs">
          {error}
        </div>
      )}

      {/* Header controls & filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card border border-border p-4 rounded-xl shadow-sm">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search AI providers or SaaS tools..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-9 pr-4 rounded-lg bg-background border border-border text-xs focus:outline-none focus:border-primary"
          />
        </div>
        <div className="flex items-center gap-2">
          {onOpenLogSubModal && (
            <button
              onClick={onOpenLogSubModal}
              className="h-9 px-3.5 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all"
            >
              <PlusCircle className="w-3.5 h-3.5 text-primary" />
              <span>Log SaaS Subscription</span>
            </button>
          )}
          {onOpenConnectModal && (
            <button
              onClick={onOpenConnectModal}
              className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Connect AI Route</span>
            </button>
          )}
        </div>
      </div>

      {/* SECTION A — API Key Services */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div 
          className={`flex items-center justify-between cursor-pointer group select-none ${expandedSections.A ? 'border-b border-border/60 pb-4' : ''}`}
          onClick={() => toggleSection('A')}
        >
          <div className="flex items-center gap-4">
            <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform duration-300 ${expandedSections.A ? 'rotate-180' : ''}`} />
            <div>
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <Cpu className="w-5 h-5 text-emerald-400" />
                <span>Section A — API Key Services</span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">Connected AI provider model routes & real-time proxy token spend</p>
            </div>
          </div>
          {loading ? (
            <div className="h-6 w-28 bg-secondary/80 rounded-md animate-pulse" />
          ) : (
            <span className="px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-extrabold group-hover:bg-emerald-500/20 transition-colors">
              {filteredApiServices.length} Routes Connected
            </span>
          )}
        </div>

        {expandedSections.A && (
          <div className="animate-fade-in">
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                    <th className="py-3 px-4">Service</th>
                    <th className="py-3 px-4 text-right">Tokens / Spent</th>
                    <th className="py-3 px-4 text-right">$/1K Tokens</th>
                    <th className="py-3 px-4">AI Insights</th>
                    <th className="py-3 px-4 text-center">Anomalies</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [1, 2, 3].map((k) => (
                      <tr key={k} className="border-b border-border/50 animate-pulse">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-secondary/80 shrink-0" />
                            <div className="space-y-1.5">
                              <div className="h-3.5 w-24 bg-secondary/80 rounded" />
                              <div className="h-2.5 w-16 bg-secondary/60 rounded" />
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="space-y-1 inline-block text-right">
                            <div className="h-3.5 w-16 bg-secondary/80 rounded ml-auto" />
                            <div className="h-2.5 w-20 bg-secondary/60 rounded ml-auto" />
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="h-3.5 w-12 bg-secondary/80 rounded ml-auto" />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <div className="w-3.5 h-3.5 bg-secondary/80 rounded shrink-0" />
                            <div className="h-3 w-32 bg-secondary/60 rounded" />
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <div className="h-5 w-16 bg-secondary/80 rounded mx-auto" />
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <div className="h-5 w-14 bg-secondary/80 rounded mx-auto" />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="h-3 w-16 bg-secondary/60 rounded ml-auto" />
                        </td>
                      </tr>
                    ))
                  ) : filteredApiServices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border mt-4">
                        No API key routes configured. Click "Connect AI Route" to set up an AI gateway endpoint.
                      </td>
                    </tr>
                  ) : (
                    filteredApiServices.map((row) => (
                      <tr key={row.id} className="border-b border-border/50 hover:bg-secondary/40 transition-all">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center font-bold text-emerald-400 uppercase text-[10px]">
                              {row.provider.slice(0, 2)}
                            </div>
                            <div>
                              <div className="font-bold text-foreground">{row.label}</div>
                              <div className="text-[10px] text-muted-foreground font-mono">{row.compatibility_mode}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono">
                          <div className="font-bold text-foreground">{formatUsd(row.total_cost)}</div>
                          <div className="text-[10px] text-muted-foreground">{row.tokens_used.toLocaleString()} tokens</div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-foreground">
                          {row.cost_per_1k != null ? `$${row.cost_per_1k}` : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-primary" />
                            <span>{row.ai_insights}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {row.anomalies_count > 0 ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/20 flex items-center justify-center gap-1 mx-auto w-fit">
                              <AlertTriangle className="w-3 h-3" />
                              <span>{row.anomalies_count} Flagged</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 mx-auto w-fit block">
                              Clean
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            {row.status.toUpperCase()}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <span className="text-[11px] font-mono text-muted-foreground">Proxy Active</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* SECTION B — SaaS Subscriptions */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div 
          className={`flex items-center justify-between cursor-pointer group select-none ${expandedSections.B ? 'border-b border-border/60 pb-4' : ''}`}
          onClick={() => toggleSection('B')}
        >
          <div className="flex items-center gap-4">
            <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform duration-300 ${expandedSections.B ? 'rotate-180' : ''}`} />
            <div>
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-primary" />
                <span>Section B — SaaS Subscriptions</span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">Manually logged recurring SaaS software & cloud infrastructure subscriptions</p>
            </div>
          </div>
          {loading ? (
            <div className="h-6 w-36 bg-secondary/80 rounded-md animate-pulse" />
          ) : (
            <span className="px-2.5 py-1 rounded-md bg-primary/10 text-primary border border-primary/20 text-xs font-extrabold group-hover:bg-primary/20 transition-colors">
              {filteredSaasSubs.length} Subscriptions Logged
            </span>
          )}
        </div>

        {expandedSections.B && (
          <div className="animate-fade-in">
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                    <th className="py-3 px-4">Service</th>
                    <th className="py-3 px-4 text-right">Tokens / Spent</th>
                    <th className="py-3 px-4 text-right">$/1K Tokens</th>
                    <th className="py-3 px-4">AI Insights</th>
                    <th className="py-3 px-4 text-center">Anomalies</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [1, 2, 3].map((k) => (
                      <tr key={k} className="border-b border-border/50 animate-pulse">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-secondary/80 shrink-0" />
                            <div className="space-y-1.5">
                              <div className="h-3.5 w-20 bg-secondary/80 rounded" />
                              <div className="h-2.5 w-24 bg-secondary/60 rounded" />
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="space-y-1 inline-block text-right">
                            <div className="h-3.5 w-16 bg-secondary/80 rounded ml-auto" />
                            <div className="h-2.5 w-16 bg-secondary/60 rounded ml-auto" />
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="h-3.5 w-8 bg-secondary/60 rounded ml-auto" />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <div className="w-3.5 h-3.5 bg-secondary/80 rounded shrink-0" />
                            <div className="h-3 w-28 bg-secondary/60 rounded" />
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <div className="h-5 w-12 bg-secondary/80 rounded mx-auto" />
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <div className="h-5 w-14 bg-secondary/80 rounded mx-auto" />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="w-6 h-6 bg-secondary/60 rounded ml-auto" />
                        </td>
                      </tr>
                    ))
                  ) : filteredSaasSubs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border mt-4">
                        No SaaS subscriptions logged yet. Click "Log SaaS Subscription" to record recurring tool costs.
                      </td>
                    </tr>
                  ) : (
                    filteredSaasSubs.map((row) => (
                      <tr key={row.id} className="border-b border-border/50 hover:bg-secondary/40 transition-all">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center font-bold text-primary uppercase text-[10px]">
                              {row.provider.slice(0, 2)}
                            </div>
                            <div>
                              <div className="font-bold text-foreground uppercase">{row.provider}</div>
                              <div className="text-[10px] text-muted-foreground">{row.description || 'Subscription log'}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono">
                          <div className="font-bold text-foreground">{formatUsd(row.cost_usd)}</div>
                          <div className="text-[10px] text-muted-foreground">{row.tokens_spent}</div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-muted-foreground">
                          {row.cost_per_1k != null ? `$${row.cost_per_1k}` : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-primary" />
                            <span>{row.ai_insights}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            None
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            ACTIVE
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => handleDeleteSubscription(row.id)}
                            className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-all"
                            title="Delete Subscription Log"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* SECTION C — Connected Integrations (Tier 1 Spend Visibility Connectors) */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div 
          className={`flex items-center justify-between cursor-pointer group select-none ${expandedSections.C ? 'border-b border-border/60 pb-4' : ''}`}
          onClick={() => toggleSection('C')}
        >
          <div className="flex items-center gap-4">
            <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform duration-300 ${expandedSections.C ? 'rotate-180' : ''}`} />
            <div>
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-sky-400" />
                <span>Section C — Connected Integrations</span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">Billing connectors (GitHub, OpenAI Billing, Vercel, Datadog) for automated spend ingestion</p>
            </div>
          </div>
          {loading ? (
            <div className="h-6 w-32 bg-secondary/80 rounded-md animate-pulse" />
          ) : (
            <span className="px-2.5 py-1 rounded-md bg-sky-500/10 text-sky-400 border border-sky-500/20 text-xs font-extrabold group-hover:bg-sky-500/20 transition-colors">
              {(servicesData.connected_integrations || []).length} Connectors Active
            </span>
          )}
        </div>

        {expandedSections.C && (
          <div className="animate-fade-in">
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                    <th className="py-3 px-4">Provider</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Connected Date</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [1, 2].map((k) => (
                      <tr key={k} className="border-b border-border/50 animate-pulse">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-secondary/80 shrink-0" />
                            <div className="h-3.5 w-20 bg-secondary/80 rounded" />
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="h-3.5 w-36 bg-secondary/60 rounded" />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="h-3.5 w-20 bg-secondary/60 rounded" />
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <div className="h-5 w-20 bg-secondary/80 rounded mx-auto" />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="w-6 h-6 bg-secondary/60 rounded ml-auto" />
                        </td>
                      </tr>
                    ))
                  ) : (servicesData.connected_integrations || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border mt-4">
                        No billing connectors connected yet. Click "Log SaaS Subscription" or connect a provider API key.
                      </td>
                    </tr>
                  ) : (
                    (servicesData.connected_integrations || []).map((row) => (
                      <tr key={row.id} className="border-b border-border/50 hover:bg-secondary/40 transition-all">
                        <td className="py-3.5 px-4 font-bold text-foreground uppercase flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center font-bold text-sky-400 text-[10px]">
                            {row.provider.slice(0, 2)}
                          </div>
                          <span>{row.provider}</span>
                        </td>
                        <td className="py-3.5 px-4 text-muted-foreground font-medium">
                          {row.type}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-muted-foreground">
                          {row.created_at ? new Date(row.created_at).toLocaleDateString() : 'N/A'}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            CONNECTED
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => handleDeleteIntegration(row.id, row.provider)}
                            className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-all"
                            title="Disconnect Integration"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

    </div>
  );
}
