import React, { useState, useEffect } from 'react';
import { Key, Activity, Sparkles, Copy, Check, RefreshCw, AlertCircle, ShieldAlert, ArrowRight } from 'lucide-react';

export default function DeveloperPortal({ token, onLogout }) {
  const [activeTab, setActiveTab] = useState('key'); // 'key' | 'usage' | 'suggestions'
  
  // Developer Key State
  const [keyDetails, setKeyDetails] = useState(null);
  const [keyLoading, setKeyLoading] = useState(true);
  const [keyError, setKeyError] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [rotating, setRotating] = useState(false);

  // Usage State
  const [usage, setUsage] = useState({ tokens_used: 0, tokens_wasted: 0, cost_wasted: 0, waste_pct: 0 });
  const [usageLoading, setUsageLoading] = useState(true);

  // Suggestions State
  const [suggestions, setSuggestions] = useState([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(true);

  useEffect(() => {
    fetchKeyDetails();
    fetchUsage();
    fetchSuggestions();
  }, [token]);

  const fetchKeyDetails = async () => {
    setKeyLoading(true);
    setKeyError('');
    try {
      const res = await fetch('/api/developer/key-details', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to fetch key details.');
      }
      const data = await res.json();
      setKeyDetails(data);
    } catch (err) {
      setKeyError(err.message);
    } finally {
      setKeyLoading(false);
    }
  };

  const fetchUsage = async () => {
    setUsageLoading(true);
    try {
      const res = await fetch('/api/developer/usage', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUsage(data);
      }
    } catch (err) {
      console.error('Error fetching developer usage:', err);
    } finally {
      setUsageLoading(false);
    }
  };

  const fetchSuggestions = async () => {
    setSuggestionsLoading(true);
    try {
      const res = await fetch('/api/developer/suggestions', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSuggestions(data);
      }
    } catch (err) {
      console.error('Error fetching developer suggestions:', err);
    } finally {
      setSuggestionsLoading(false);
    }
  };

  const handleRotateKey = async () => {
    if (!window.confirm('Are you sure you want to rotate your virtual developer API key? Upstream services using your old key will be invalidated immediately.')) {
      return;
    }
    setRotating(true);
    try {
      const res = await fetch('/api/developer/rotate-key', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Key rotation failed.');
      }
      await fetchKeyDetails();
      alert('Virtual API Key rotated successfully!');
    } catch (err) {
      alert(`Rotation failed: ${err.message}`);
    } finally {
      setRotating(false);
    }
  };

  const copyToClipboard = (text, type) => {
    navigator.clipboard.writeText(text);
    if (type === 'key') {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } else {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-border bg-card/50 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center font-bold text-primary-foreground text-sm">
            SC
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-lg leading-none">SaaSCheck</h1>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-primary/10 text-primary border border-primary/20">
                Developer Portal
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">Personal API key management & prompt optimization</p>
          </div>
        </div>

        <button
          onClick={onLogout}
          className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg border border-border hover:bg-secondary transition-all"
        >
          Sign Out
        </button>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 max-w-6xl w-full mx-auto p-6 flex flex-col gap-6">

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <button
            onClick={() => setActiveTab('key')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'key'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <Key className="w-4 h-4" />
            <span>My Key</span>
          </button>

          <button
            onClick={() => setActiveTab('usage')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'usage'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>My Usage</span>
          </button>

          <button
            onClick={() => setActiveTab('suggestions')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'suggestions'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>My Suggestions</span>
            {suggestions.length > 0 && (
              <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30">
                {suggestions.length}
              </span>
            )}
          </button>
        </div>

        {/* TAB 1: MY KEY */}
        {activeTab === 'key' && (
          <div className="space-y-6">
            {keyLoading ? (
              <div className="p-8 text-center text-muted-foreground">Loading key details...</div>
            ) : keyError ? (
              <div className="p-6 bg-destructive/10 border border-destructive/20 text-destructive rounded-xl flex items-center gap-3">
                <AlertCircle className="w-5 h-5 flex-shrink-0" />
                <span>{keyError}</span>
              </div>
            ) : keyDetails ? (
              <div className="grid gap-6">
                {/* Virtual Key Card */}
                <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold">Virtual Developer API Key</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">Use this key in your SDK or HTTP client headers</p>
                    </div>
                    <span className="text-xs font-mono px-2.5 py-1 rounded bg-secondary text-foreground border border-border">
                      {keyDetails.proxy_route_label || 'Default Gateway'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex-1 bg-background border border-border rounded-lg px-3 py-2 font-mono text-xs text-foreground tracking-wider overflow-x-auto">
                      {keyDetails.api_key}
                    </div>
                    <button
                      onClick={() => copyToClipboard(keyDetails.api_key, 'key')}
                      className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-medium flex items-center gap-1.5 border border-border transition-all"
                    >
                      {copiedKey ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div className="pt-2 flex items-center justify-between border-t border-border/50 text-xs">
                    <span className="text-muted-foreground">Created: {new Date(keyDetails.created_at).toLocaleDateString()}</span>
                    <button
                      onClick={handleRotateKey}
                      disabled={rotating}
                      className="text-xs text-amber-400 hover:text-amber-300 font-medium flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                      <span>{rotating ? 'Rotating...' : 'Rotate Key'}</span>
                    </button>
                  </div>
                </div>

                {/* Gateway Endpoint Configuration Card */}
                <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                  <div>
                    <h2 className="text-base font-semibold">Proxy Base URL</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Set this as `baseURL` in OpenAI or Anthropic SDKs</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex-1 bg-background border border-border rounded-lg px-3 py-2 font-mono text-xs text-foreground tracking-wider overflow-x-auto">
                      {keyDetails.proxy_base_url}
                    </div>
                    <button
                      onClick={() => copyToClipboard(keyDetails.proxy_base_url, 'url')}
                      className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-medium flex items-center gap-1.5 border border-border transition-all"
                    >
                      {copiedUrl ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* TAB 2: MY USAGE */}
        {activeTab === 'usage' && (
          <div className="space-y-6">
            {usageLoading ? (
              <div className="p-8 text-center text-muted-foreground">Loading usage metrics...</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-card border border-border rounded-xl p-5">
                  <span className="text-xs text-muted-foreground font-medium">Total Tokens Used</span>
                  <div className="text-2xl font-bold font-mono mt-2">{usage.tokens_used.toLocaleString()}</div>
                </div>

                <div className="bg-card border border-border rounded-xl p-5">
                  <span className="text-xs text-muted-foreground font-medium">Tokens Wasted in Loops</span>
                  <div className="text-2xl font-bold font-mono text-amber-400 mt-2">{usage.tokens_wasted.toLocaleString()}</div>
                </div>

                <div className="bg-card border border-border rounded-xl p-5">
                  <span className="text-xs text-muted-foreground font-medium">Cost Wasted</span>
                  <div className="text-2xl font-bold font-mono text-rose-400 mt-2">${usage.cost_wasted.toFixed(4)}</div>
                </div>

                <div className="bg-card border border-border rounded-xl p-5">
                  <span className="text-xs text-muted-foreground font-medium">Waste Percentage</span>
                  <div className="text-2xl font-bold font-mono text-primary mt-2">{usage.waste_pct}%</div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MY SUGGESTIONS */}
        {activeTab === 'suggestions' && (
          <div className="space-y-4">
            {suggestionsLoading ? (
              <div className="p-8 text-center text-muted-foreground">Loading prompt suggestions...</div>
            ) : suggestions.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-8 text-center text-muted-foreground space-y-2">
                <Sparkles className="w-8 h-8 text-emerald-400 mx-auto opacity-80" />
                <h3 className="font-semibold text-foreground">No Active Loop Waste Detected</h3>
                <p className="text-xs max-w-md mx-auto">Your prompts are running efficiently without redundant retry loops or repetitive context tokens.</p>
              </div>
            ) : (
              suggestions.map((s) => (
                <div key={s.id} className="bg-card border border-border rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4" />
                      Loop Flagged in {s.project_name || 'Session'}
                    </span>
                    <span className="text-[11px] text-muted-foreground font-mono">{new Date(s.flagged_at).toLocaleTimeString()}</span>
                  </div>

                  <p className="text-xs text-muted-foreground">{s.failed_reason || s.loop_details}</p>

                  {s.resolved_prompt && (
                    <div className="bg-secondary/40 border border-border rounded-lg p-3 text-xs font-mono space-y-1">
                      <span className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider block">Suggested Optimized Prompt:</span>
                      <p className="text-foreground">{s.resolved_prompt}</p>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs pt-2 border-t border-border/50 text-muted-foreground">
                    <span>Est. Tokens Saved: <strong className="text-foreground">{s.estimated_tokens_saved?.toLocaleString()}</strong></span>
                    <span>Est. Cost Saved: <strong className="text-emerald-400">${Number(s.estimated_cost_saved || 0).toFixed(4)}</strong></span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

      </div>
    </div>
  );
}
