import React, { useState, useEffect } from 'react';
import {
  Database,
  Search,
  Download,
  AlertTriangle,
  Calendar,
  Filter,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';
import { getCachedData, setCachedData } from './utils/cache.js';

function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 6 })}`;
}

const getLogsUrl = (provider) => {
  let url = '/api/proxy/logs?limit=100';
  if (provider !== 'all') {
    url += `&provider=${encodeURIComponent(provider)}`;
  }
  return url;
};

export default function ApiUsageTab({ token }) {
  const [selectedProvider, setSelectedProvider] = useState('all');
  const initialUrl = getLogsUrl('all');
  const cachedLogs = getCachedData(initialUrl);

  const [loading, setLoading] = useState(() => !cachedLogs);
  const [logs, setLogs] = useState(() => cachedLogs?.logs || []);
  const [totalCount, setTotalCount] = useState(() => cachedLogs?.total_count || 0);
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchLogs = async (isBackground = false) => {
    if (!isBackground) {
      setLoading(true);
    }
    setError(null);
    try {
      const url = getLogsUrl(selectedProvider);
      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        throw new Error(`HTTP error ${res.status}`);
      }
      const data = await res.json();
      setCachedData(url, data);
      setLogs(data.logs || []);
      setTotalCount(data.total_count || 0);
    } catch (err) {
      if (!isBackground) {
        setError(err.message || 'Failed to load request logs');
      }
    } finally {
      if (!isBackground) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (token) {
      const url = getLogsUrl(selectedProvider);
      const cached = getCachedData(url);
      if (cached) {
        setLogs(cached.logs || []);
        setTotalCount(cached.total_count || 0);
        setLoading(false);
        fetchLogs(true); // background revalidate
      } else {
        setLogs([]);
        setTotalCount(0);
        fetchLogs(false); // foreground initial load
      }
    }
  }, [token, selectedProvider]);

  // Filter logs locally by search query
  const filteredLogs = logs.filter(log =>
    (log.service_model || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (log.developer_email || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (log.type || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  // CSV Export handler
  const handleExportCsv = () => {
    if (filteredLogs.length === 0) return;
    const headers = ['Date & Time', 'Service/Model', 'Input Tokens', 'Output Tokens', 'Total Tokens', 'Cost USD', 'Cost/1K', 'Type', 'Anomaly', 'Developer'];
    const rows = filteredLogs.map(l => [
      new Date(l.timestamp).toLocaleString(),
      l.service_model,
      l.input_tokens,
      l.output_tokens,
      l.total_tokens,
      l.cost_usd,
      l.cost_per_1k != null ? l.cost_per_1k : 'N/A',
      l.type,
      l.anomaly ? 'YES' : 'NO',
      l.developer_email
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `saascheck-api-usage-${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">

      {error && (
        <div className="p-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs">
          {error}
        </div>
      )}

      {/* Controls Header & Search Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card border border-border p-4 rounded-xl shadow-sm">
        <div className="flex flex-1 items-center gap-3 max-w-lg">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search model, developer email, or request type..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 pl-9 pr-4 rounded-lg bg-background border border-border text-xs focus:outline-none focus:border-primary"
            />
          </div>

          <select
            value={selectedProvider}
            onChange={(e) => setSelectedProvider(e.target.value)}
            className="h-9 px-3 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary font-medium"
          >
            <option value="all">All Providers</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="deepseek">DeepSeek</option>
            <option value="google">Google Gemini</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchLogs(false)}
            className="h-9 px-3 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all"
            title="Refresh Logs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleExportCsv}
            disabled={filteredLogs.length === 0}
            className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Per-Request Granular Logs Table */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-4">
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <Database className="w-5 h-5 text-primary" />
              <span>Granular Per-Request Logs</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">Real-time model request ledger captured via SaaSCheck proxy</p>
          </div>
          {loading && logs.length === 0 ? (
            <div className="h-6 w-36 bg-secondary/80 rounded-md animate-pulse" />
          ) : (
            <span className="px-2.5 py-1 rounded-md bg-primary/10 text-primary border border-primary/20 text-xs font-extrabold">
              {filteredLogs.length} / {totalCount} Requests Logged
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">Service / Model</th>
                <th className="py-3 px-4 text-right">Metrics (In/Out)</th>
                <th className="py-3 px-4 text-right">Cost</th>
                <th className="py-3 px-4 text-right">$/1K</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4 text-center">Anomaly</th>
                <th className="py-3 px-4">Developer</th>
              </tr>
            </thead>
            <tbody>
              {loading && logs.length === 0 ? (
                [1, 2, 3, 4, 5, 6].map((k) => (
                  <tr key={k} className="border-b border-border/50 animate-pulse">
                    <td className="py-3.5 px-4 font-mono">
                      <div className="h-3.5 w-28 bg-secondary/60 rounded" />
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-24 bg-secondary/80 rounded" />
                        <div className="h-2.5 w-16 bg-secondary/60 rounded" />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="space-y-1 inline-block text-right">
                        <div className="h-3.5 w-16 bg-secondary/80 rounded ml-auto" />
                        <div className="h-2.5 w-20 bg-secondary/60 rounded ml-auto" />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="h-3.5 w-14 bg-secondary/80 rounded ml-auto" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="h-3.5 w-10 bg-secondary/60 rounded ml-auto" />
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="h-5 w-14 bg-secondary/80 rounded" />
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <div className="h-5 w-14 bg-secondary/80 rounded mx-auto" />
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="h-3.5 w-32 bg-secondary/60 rounded" />
                    </td>
                  </tr>
                ))
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border mt-4">
                    No request logs found for the selected filter. Send AI requests through the SaaSCheck proxy gateway to view raw metrics.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="border-b border-border/50 hover:bg-secondary/40 transition-all">
                    <td className="py-3.5 px-4 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-foreground capitalize">{log.service_model}</div>
                      <div className="text-[10px] text-muted-foreground uppercase">{log.provider}</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono">
                      <div className="font-bold text-foreground">{log.total_tokens.toLocaleString()} tok</div>
                      <div className="text-[10px] text-muted-foreground">{log.input_tokens} in / {log.output_tokens} out</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-foreground">
                      {formatUsd(log.cost_usd)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-muted-foreground">
                      {log.cost_per_1k != null ? `$${log.cost_per_1k}` : '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-secondary text-foreground border border-border">
                        {log.type}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      {log.anomaly ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/20 flex items-center justify-center gap-1 mx-auto w-fit">
                          <AlertTriangle className="w-3 h-3" />
                          <span>Flagged</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 mx-auto w-fit block">
                          Normal
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-muted-foreground">
                      {log.developer_email || 'System Proxy'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
}
