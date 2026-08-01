import React, { useState, useEffect } from 'react';
import {
  Key, UserPlus, Plus, RefreshCw, Copy, Check,
  Database, Sparkles, ShieldAlert, Info, ShieldCheck,
  Edit3, Trash2, Globe, ArrowRightLeft, X, AlertCircle
} from 'lucide-react';
import { invalidateClientCache } from './utils/cache.js';
export default function TeamTab({ token }) {
  const [proxyRoutes, setProxyRoutes] = useState([]);
  const [developerKeys, setDeveloperKeys] = useState([]);
  const [usageSummary, setUsageSummary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Generic Connect Provider Form State
  const [connectLabel, setConnectLabel] = useState('');
  const [connectMode, setConnectMode] = useState('openai-compatible');
  const [baseUrlInput, setBaseUrlInput] = useState('https://api.openai.com/v1');
  const [connectKey, setConnectKey] = useState('');
  const [connecting, setConnecting] = useState(false);

  // Add Team Member Form State
  const [devName, setDevName] = useState('');
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [addingMember, setAddingMember] = useState(false);

  // Key Reveal Dialog State
  const [revealedKey, setRevealedKey] = useState(null);
  const [revealedDevName, setRevealedDevName] = useState('');
  const [copied, setCopied] = useState(false);

  // Edit Route Modal State
  const [editingRoute, setEditingRoute] = useState(null);
  const [editLabel, setEditLabel] = useState('');
  const [editBaseUrl, setEditBaseUrl] = useState('');
  const [editApiKey, setEditApiKey] = useState('');
  const [savingRoute, setSavingRoute] = useState(false);

  // Reassign Key Modal State
  const [reassigningKey, setReassigningKey] = useState(null);
  const [reassignTargetRouteId, setReassignTargetRouteId] = useState('');
  const [savingReassign, setSavingReassign] = useState(false);

  // Auto-update base URL placeholder when mode changes
  const handleModeChange = (newMode) => {
    setConnectMode(newMode);
    if (newMode === 'openai-compatible' && (baseUrlInput === '' || baseUrlInput === 'https://api.anthropic.com')) {
      setBaseUrlInput('https://api.openai.com/v1');
    } else if (newMode === 'anthropic-compatible' && (baseUrlInput === '' || baseUrlInput === 'https://api.openai.com/v1')) {
      setBaseUrlInput('https://api.anthropic.com');
    }
  };

  // Load Data
  const fetchData = async () => {
    try {
      setError('');
      const headers = { Authorization: `Bearer ${token}` };

      const [routesRes, keysRes, summaryRes] = await Promise.all([
        fetch('/api/proxy-routes', { headers }),
        fetch('/api/developer-keys', { headers }),
        fetch('/api/team-usage-summary', { headers })
      ]);

      if (!routesRes.ok || !keysRes.ok || !summaryRes.ok) {
        throw new Error('Failed to load team data. Make sure backend is running.');
      }

      const routes = await routesRes.json();
      const keys = await keysRes.json();
      const summary = await summaryRes.json();

      setProxyRoutes(routes);
      setDeveloperKeys(keys);
      setUsageSummary(summary);

      // Auto-select route for add member if exactly 1 exists
      if (routes.length === 1) {
        setSelectedRouteId(routes[0].id);
      } else if (routes.length > 1 && !selectedRouteId) {
        setSelectedRouteId('');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [token]);

  // Connect Provider (Generic Form)
  const handleConnectProvider = async (e) => {
    e.preventDefault();
    if (!connectLabel || !connectKey || !baseUrlInput) {
      setError('Please fill out all provider fields.');
      return;
    }

    try {
      setConnecting(true);
      setError('');
      setSuccessMsg('');
      const res = await fetch('/api/proxy-routes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          label: connectLabel,
          upstream_base_url: baseUrlInput,
          upstream_api_key: connectKey,
          compatibility_mode: connectMode
        })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to connect provider.');
      }

      setConnectLabel('');
      setConnectKey('');
      setBaseUrlInput(connectMode === 'openai-compatible' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com');
      invalidateClientCache();
      setSuccessMsg('Proxy route connected successfully.');
      setTimeout(() => setSuccessMsg(''), 3000);
      await fetchData();
    } catch (err) {
      setError(err.message);
    } finally {
      setConnecting(false);
    }
  };

  // Delete Route
  const handleDeleteRoute = async (id, label, keyCount) => {
    if (keyCount > 0) {
      setError(`Cannot delete "${label}" while ${keyCount} developer key(s) are still linked to it. Reassign or remove those keys first.`);
      return;
    }

    if (!window.confirm(`Are you sure you want to delete proxy route "${label}"?`)) {
      return;
    }

    try {
      setError('');
      const res = await fetch(`/api/proxy-routes/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to delete route.');
      }

      invalidateClientCache();
      setSuccessMsg(`Proxy route "${label}" deleted.`);
      setTimeout(() => setSuccessMsg(''), 3000);
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Open Edit Route Modal
  const handleOpenEditRoute = (route) => {
    setEditingRoute(route);
    setEditLabel(route.label);
    setEditBaseUrl(route.upstream_base_url);
    setEditApiKey('');
  };

  // Save Edit Route
  const handleSaveEditRoute = async (e) => {
    e.preventDefault();
    if (!editLabel || !editBaseUrl) {
      setError('Label and Base URL are required.');
      return;
    }

    try {
      setSavingRoute(true);
      setError('');
      const body = {
        label: editLabel,
        upstream_base_url: editBaseUrl
      };
      if (editApiKey.trim() !== '') {
        body.upstream_api_key = editApiKey.trim();
      }

      const res = await fetch(`/api/proxy-routes/${editingRoute.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(body)
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to update proxy route.');
      }

      setEditingRoute(null);
      invalidateClientCache();
      setSuccessMsg('Proxy route updated successfully.');
      setTimeout(() => setSuccessMsg(''), 3000);
      await fetchData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingRoute(false);
    }
  };

  // Add Team Member
  const handleAddMember = async (e) => {
    e.preventDefault();
    if (!devName) {
      setError('Developer name is required.');
      return;
    }

    let routeId = selectedRouteId;
    if (proxyRoutes.length === 1) {
      routeId = proxyRoutes[0].id;
    }

    if (!routeId) {
      setError('Please select a proxy route to associate this key with.');
      return;
    }

    try {
      setAddingMember(true);
      setError('');
      const res = await fetch('/api/developer-keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          developer_name: devName,
          proxy_route_id: routeId
        })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to add team member.');
      }

      const newKeyData = await res.json();
      invalidateClientCache();
      setRevealedKey(newKeyData.api_key);
      setRevealedDevName(newKeyData.developer_name);
      setDevName('');
      await fetchData();
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingMember(false);
    }
  };

  // Rotate Key
  const handleRotateKey = async (id, name) => {
    if (!window.confirm(`Are you sure you want to rotate the key for ${name}? The current key will immediately stop working.`)) {
      return;
    }
    try {
      setError('');
      const res = await fetch(`/api/developer-keys/${id}/rotate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to rotate key.');
      }
      const data = await res.json();
      invalidateClientCache();
      setRevealedKey(data.api_key);
      setRevealedDevName(data.developer_name);
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Open Reassign Key Modal
  const handleOpenReassignKey = (keyItem) => {
    setReassigningKey(keyItem);
    setReassignTargetRouteId(keyItem.proxy_route_id || '');
  };

  // Save Reassign Key
  const handleSaveReassignKey = async (e) => {
    e.preventDefault();
    if (!reassignTargetRouteId) {
      setError('Please select a target route.');
      return;
    }

    try {
      setSavingReassign(true);
      setError('');
      const res = await fetch(`/api/developer-keys/${reassigningKey.id}/reassign`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ proxy_route_id: reassignTargetRouteId })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to reassign developer key.');
      }

      setReassigningKey(null);
      invalidateClientCache();
      setSuccessMsg(`Developer key reassigned successfully. Future requests take effect immediately.`);
      setTimeout(() => setSuccessMsg(''), 4000);
      await fetchData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingReassign(false);
    }
  };

  // Copy Key
  const handleCopyKey = () => {
    if (!revealedKey) return;
    navigator.clipboard.writeText(revealedKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formatUsd = (num) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4 }).format(num);
  };

  const formatTokens = (num) => {
    return new Intl.NumberFormat('en-US').format(num);
  };

  if (loading) {
    return <div className="text-center py-12 text-muted-foreground text-xs">Loading team settings...</div>;
  }

  const isSetup = proxyRoutes.length > 0 && developerKeys.length > 0;

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-semibold flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-red-500 hover:text-red-400">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-xs font-semibold">
          {successMsg}
        </div>
      )}

      {/* API Key Reveal Modal / Callout */}
      {revealedKey && (
        <div className="p-5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-foreground shadow-2xl relative animate-slide-in-up">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center flex-shrink-0 text-emerald-500">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="space-y-2 flex-1">
              <h4 className="text-sm font-bold text-emerald-400">Virtual Key Provisioned Successfully</h4>
              <p className="text-xs text-muted-foreground">
                Copy this virtual proxy API key for <strong className="text-foreground">{revealedDevName}</strong>.
                For security reasons, it will <span className="text-emerald-400 underline font-bold">never be shown again</span>.
              </p>

              <div className="flex items-center gap-2 mt-3 bg-secondary/80 rounded border border-border p-2 max-w-xl font-mono text-xs text-foreground justify-between">
                <span className="break-all select-all font-semibold tracking-wide">{revealedKey}</span>
                <button
                  onClick={handleCopyKey}
                  type="button"
                  className="p-1.5 hover:bg-card rounded text-muted-foreground hover:text-foreground transition-all duration-200"
                  title="Copy Key"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button
              onClick={() => { setRevealedKey(null); setRevealedDevName(''); }}
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-secondary"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Edit Route Modal */}
      {editingRoute && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-lg p-6 max-w-md w-full shadow-2xl space-y-4 animate-slide-in-up">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-primary" />
                <span>Edit Proxy Route — {editingRoute.label}</span>
              </h3>
              <button onClick={() => setEditingRoute(null)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditRoute} className="space-y-3.5">
              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Route Label</label>
                <input
                  type="text"
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Upstream Base URL</label>
                <input
                  type="text"
                  value={editBaseUrl}
                  onChange={(e) => setEditBaseUrl(e.target.value)}
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground font-mono focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Rotate Upstream API Key (Optional)</label>
                <input
                  type="password"
                  value={editApiKey}
                  onChange={(e) => setEditApiKey(e.target.value)}
                  placeholder="Leave blank to keep current upstream key"
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground font-mono focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex gap-2 justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRoute(null)}
                  className="py-2 px-3 rounded border border-border bg-secondary text-xs text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRoute}
                  className="py-2 px-4 rounded bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/95 flex items-center gap-1"
                >
                  {savingRoute ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reassign Key Modal */}
      {reassigningKey && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-lg p-6 max-w-md w-full shadow-2xl space-y-4 animate-slide-in-up">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-primary" />
                <span>Reassign Route for {reassigningKey.developer_name}</span>
              </h3>
              <button onClick={() => setReassigningKey(null)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              Reassigning this developer key changes which upstream provider route future API requests will hit. The virtual API key string itself remains unchanged.
            </p>

            <form onSubmit={handleSaveReassignKey} className="space-y-4">
              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Select Target Proxy Route</label>
                <select
                  value={reassignTargetRouteId}
                  onChange={(e) => setReassignTargetRouteId(e.target.value)}
                  required
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary"
                >
                  <option value="">-- Choose Target Route --</option>
                  {proxyRoutes.map(route => (
                    <option key={route.id} value={route.id}>
                      {route.label} ({route.compatibility_mode}) — {route.upstream_base_url}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-2 justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setReassigningKey(null)}
                  className="py-2 px-3 rounded border border-border bg-secondary text-xs text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingReassign}
                  className="py-2 px-4 rounded bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/95 flex items-center gap-1"
                >
                  {savingReassign ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  Confirm Reassign
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Connected Gateway Providers Management Panel (Always visible at top when routes exist) */}
      {proxyRoutes.length > 0 && (
        <div className="bg-card border border-border rounded-lg p-5 shadow-lg space-y-4 animate-slide-in-up">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-bold text-foreground">Connected Gateway Provider Routes</h3>
            </div>
            <span className="text-[11px] font-mono font-bold bg-secondary px-2.5 py-0.5 rounded text-muted-foreground border border-border">
              {proxyRoutes.length} Route{proxyRoutes.length !== 1 ? 's' : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {proxyRoutes.map(route => (
              <div key={route.id} className="p-4 rounded-lg bg-secondary/30 border border-border hover:border-primary/50 transition duration-200 flex flex-col justify-between space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-foreground truncate">{route.label}</span>
                    <span className="text-[9px] px-2 py-0.5 rounded font-mono font-extrabold uppercase border border-primary/20 bg-primary/10 text-primary">
                      {route.compatibility_mode.replace('-compatible', '')}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-muted-foreground truncate" title={route.upstream_base_url}>
                    {route.upstream_base_url}
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] pt-2 border-t border-border/50">
                  <span className="text-muted-foreground font-mono text-[10px]">
                    {route.developer_keys_count || 0} linked key{(route.developer_keys_count || 0) !== 1 ? 's' : ''}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleOpenEditRoute(route)}
                      className="p-1 text-muted-foreground hover:text-foreground rounded hover:bg-secondary"
                      title="Edit Route / Rotate Upstream Key"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteRoute(route.id, route.label, route.developer_keys_count || 0)}
                      className="p-1 text-muted-foreground hover:text-red-500 rounded hover:bg-red-500/10"
                      title="Deactivate Route"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!isSetup ? (
        /* STATE A: Setup Gateway & First Key */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

          {/* Card 1: Generic Connect Provider Form */}
          <div className="p-6 rounded-lg bg-card border border-border shadow-lg space-y-4">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-bold text-foreground">Connect a Proxy Gateway Provider</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Integrate any OpenAI-compatible or Anthropic-compatible provider (Groq, Together, Mistral, DeepSeek, or self-hosted).
            </p>

            <form onSubmit={handleConnectProvider} className="space-y-3.5">
              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Proxy Route Label</label>
                <input
                  type="text"
                  value={connectLabel}
                  onChange={(e) => setConnectLabel(e.target.value)}
                  placeholder="e.g. Main OpenAI Route, Groq Team B"
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Compatibility Mode</label>
                <select
                  value={connectMode}
                  onChange={(e) => handleModeChange(e.target.value)}
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary font-semibold"
                >
                  <option value="openai-compatible">OpenAI-compatible (OpenAI, Groq, Together, DeepSeek)</option>
                  <option value="anthropic-compatible">Anthropic-compatible (Claude / Anthropic API)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Upstream Base URL</label>
                <input
                  type="text"
                  value={baseUrlInput}
                  onChange={(e) => setBaseUrlInput(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground font-mono focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Real Upstream API Key</label>
                <input
                  type="password"
                  value={connectKey}
                  onChange={(e) => setConnectKey(e.target.value)}
                  placeholder="sk-proj-... / gsk_... / sk-ant-..."
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={connecting}
                className="w-full py-2 px-4 rounded bg-primary text-primary-foreground font-bold hover:bg-primary/95 text-xs transition duration-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {connecting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Connect Provider Route
              </button>
            </form>
          </div>

          {/* Card 2: Add Team Member Key */}
          <div className="p-6 rounded-lg bg-card border border-border shadow-lg space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-bold text-foreground">Add Team Member / Developer</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              {proxyRoutes.length === 0
                ? "Connect at least one provider proxy route first before assigning keys to team members."
                : "Create a named virtual API key for an engineer to authenticate requests."}
            </p>

            <form onSubmit={handleAddMember} className="space-y-4">
              <div>
                <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Developer / Employee Name</label>
                <input
                  type="text"
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder="e.g. Developer Name"
                  disabled={proxyRoutes.length === 0}
                  className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary disabled:opacity-50"
                />
              </div>

              {proxyRoutes.length > 1 ? (
                <div>
                  <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Link to Provider Route</label>
                  <select
                    value={selectedRouteId}
                    onChange={(e) => setSelectedRouteId(e.target.value)}
                    required
                    className="w-full text-xs p-2.5 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary"
                  >
                    <option value="">-- Choose Proxy Route --</option>
                    {proxyRoutes.map(route => (
                      <option key={route.id} value={route.id}>
                        {route.label} ({route.compatibility_mode})
                      </option>
                    ))}
                  </select>
                </div>
              ) : proxyRoutes.length === 1 ? (
                <div className="p-2.5 rounded bg-secondary/40 border border-border text-xs text-muted-foreground flex items-center justify-between">
                  <span>Linked Route:</span>
                  <span className="font-semibold text-foreground font-mono text-[11px]">{proxyRoutes[0].label}</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={addingMember || proxyRoutes.length === 0}
                className="w-full py-2 px-4 rounded bg-primary text-primary-foreground font-bold hover:bg-primary/95 text-xs transition duration-200 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {addingMember ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                Add Team Member Key
              </button>
            </form>
          </div>

        </div>
      ) : (
        /* STATE B: Active Team Directory & Aggregated Usage Table */
        <div className="space-y-6">

          {/* Quick Header Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Quick Stats: Developer Count */}
            <div className="p-5 rounded-lg bg-card border border-border shadow-lg flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider block">Authorized Keys</span>
                <span className="text-2xl font-extrabold text-foreground mt-1 block">{developerKeys.length}</span>
              </div>
              <div className="w-10 h-10 rounded-full bg-secondary flex items-center justify-center">
                <Key className="w-5 h-5 text-primary" />
              </div>
            </div>

            {/* Quick Form: Add Team Member */}
            <div className="lg:col-span-2 p-5 rounded-lg bg-card border border-border shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="text-xs font-bold text-foreground">Provision Named Key</h4>
                <p className="text-[11px] text-muted-foreground">Assign a new virtual key to a team member.</p>
              </div>

              <form onSubmit={handleAddMember} className="flex flex-col sm:flex-row gap-2 flex-1 max-w-lg justify-end items-end">
                <input
                  type="text"
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder="Employee Name"
                  className="text-xs p-2 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary w-full max-w-[180px]"
                />

                {proxyRoutes.length > 1 ? (
                  <select
                    value={selectedRouteId}
                    onChange={(e) => setSelectedRouteId(e.target.value)}
                    required
                    className="text-xs p-2 rounded bg-secondary border border-border text-foreground focus:outline-none focus:border-primary w-full max-w-[180px]"
                  >
                    <option value="">-- Select Route --</option>
                    {proxyRoutes.map(route => (
                      <option key={route.id} value={route.id}>
                        {route.label}
                      </option>
                    ))}
                  </select>
                ) : null}

                <button
                  type="submit"
                  disabled={addingMember}
                  className="py-2 px-3 rounded bg-primary text-primary-foreground font-bold hover:bg-primary/95 text-[11px] transition flex-shrink-0 cursor-pointer"
                >
                  {addingMember ? 'Adding...' : 'Add Key'}
                </button>
              </form>
            </div>

          </div>

          {/* Core Table: Aggregate employee usage and cost loop waste */}
          <div className="bg-card border border-border rounded-lg p-6 shadow-lg animate-slide-in-up">
            <div className="mb-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
              <div>
                <h3 className="text-sm font-bold text-foreground">Team Member Usage Directory</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Aggregated token metrics, assigned provider routes, and cost waste audit</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                    <th className="py-2.5 px-3">Developer</th>
                    <th className="py-2.5 px-3">Linked Provider Route</th>
                    <th className="py-2.5 px-3 text-right">Tokens Used</th>
                    <th className="py-2.5 px-3 text-right">Tokens Wasted</th>
                    <th className="py-2.5 px-3 text-right">Estimated Waste ($)</th>
                    <th className="py-2.5 px-3 text-right">Waste Ratio (%)</th>
                    <th className="py-2.5 px-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {usageSummary.map((summary) => {
                    const matchingKey = developerKeys.find(k => k.id === summary.developer_key_id);
                    const isHighWaste = summary.waste_pct > 15;
                    const routeLabel = matchingKey?.proxy_route_label || 'Unassigned';
                    return (
                      <tr key={summary.developer_key_id} className="border-b border-border hover:bg-secondary/40 transition-all">
                        <td className="py-3 px-3">
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground">{summary.developer_name}</span>
                            <span className="text-[10px] text-muted-foreground font-mono mt-0.5">
                              {matchingKey?.api_key || 'sk-sc-dev-xxxx...'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span className="text-xs font-semibold text-foreground border border-border bg-secondary/50 px-2 py-1 rounded inline-block font-mono">
                            {routeLabel}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-foreground">
                          {formatTokens(summary.tokens_used)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-muted-foreground">
                          {formatTokens(summary.tokens_wasted)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-amber-500">
                          {formatUsd(Number(summary.cost_wasted || 0))}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isHighWaste && <ShieldAlert className="w-3.5 h-3.5 text-amber-500 animate-pulse" />}
                            <span className={`font-mono font-bold ${isHighWaste ? 'text-amber-500' : 'text-emerald-500'}`}>
                              {summary.waste_pct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {matchingKey && (
                              <button
                                onClick={() => handleOpenReassignKey(matchingKey)}
                                type="button"
                                className="py-1 px-2 rounded bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground text-[10px] transition duration-200 border border-border cursor-pointer flex items-center gap-1"
                                title="Reassign Proxy Route"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                                Reassign
                              </button>
                            )}
                            <button
                              onClick={() => handleRotateKey(summary.developer_key_id, summary.developer_name)}
                              type="button"
                              className="py-1 px-2 rounded bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground text-[10px] transition duration-200 border border-border cursor-pointer flex items-center gap-1"
                              title="Rotate Virtual Key"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Rotate
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* HR footnotes & legal limits */}
            <div className="mt-6 p-3 rounded bg-secondary/30 border border-border/50 text-[10px] text-muted-foreground flex items-start gap-2 max-w-3xl">
              <Info className="w-3.5 h-3.5 text-primary flex-shrink-0 mt-0.5" />
              <span>
                <strong>Note:</strong> Cross-employee comparison is restricted to structurally similar work clusters (leveraging semantic similarity and role matching analysis). SaaSCheck strictly blocks simple leaderboards comparing developers in unrelated roles to protect workplace trust and support meaningful optimization metrics.
              </span>
            </div>

          </div>

        </div>
      )}
    </div>
  );
}
