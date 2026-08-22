import React, { useState, useEffect } from 'react';
import {
  Key,
  Activity,
  Sparkles,
  Copy,
  Check,
  RefreshCw,
  AlertCircle,
  ShieldAlert,
  BookOpen,
  Sliders,
  ChevronDown,
  User,
  Zap,
  X,
  Loader2
} from 'lucide-react';
import { invalidateClientCache } from './utils/cache.js';
export default function DeveloperPortal({ token, onLogout }) {
  const [activeTab, setActiveTab] = useState('key'); // 'key' | 'usage' | 'suggestions' | 'library'

  // Profile states
  const [currentUser, setCurrentUser] = useState(null);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [editName, setEditName] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState('');

  // Keys state
  const [keysList, setKeysList] = useState([]);
  const [selectedKeyId, setSelectedKeyId] = useState('');
  const [keyLoading, setKeyLoading] = useState(true);
  const [keyError, setKeyError] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [setupSnippetTab, setSetupSnippetTab] = useState('cmd');
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [rotating, setRotating] = useState(false);

  // Usage State
  const [usage, setUsage] = useState({ tokens_used: 0, tokens_wasted: 0, cost_wasted: 0, waste_pct: 0 });
  const [usageLoading, setUsageLoading] = useState(true);

  // Suggestions State
  const [suggestions, setSuggestions] = useState([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(true);
  const [expandedSessionId, setExpandedSessionId] = useState({});

  // Manual "I'm Stuck" Trigger States
  const [stuckStatus, setStuckStatus] = useState({ remaining_assists: 5, daily_limit: 5, used_today: 0 });
  const [stuckLoading, setStuckLoading] = useState(false);
  const [stuckError, setStuckError] = useState('');
  const [stuckModalOpen, setStuckModalOpen] = useState(false);
  const [currentStuckSuggestion, setCurrentStuckSuggestion] = useState(null);
  const [copiedStuckPrompt, setCopiedStuckPrompt] = useState(false);

  //- Model Routing States
  const [routingEnabled, setRoutingEnabled] = useState(false);
  const [routingPreferences, setRoutingPreferences] = useState({});
  const [latestRoutingSuggestion, setLatestRoutingSuggestion] = useState(null);
  const [routingToast, setRoutingToast] = useState('');

  // Real-Time Skill Suggestions State
  const [skillSuggestions, setSkillSuggestions] = useState([]);

  const fetchSkillSuggestions = async () => {
    try {
      const res = await fetch('/api/developer/skill-suggestions', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSkillSuggestions(data.suggestions || []);
      }
    } catch (err) {
      console.error('Error fetching skill suggestions:', err);
    }
  };

  const handleAcknowledgeSkillSuggestion = async (id) => {
    try {
      await fetch(`/api/developer/skill-suggestions/${id}/acknowledge`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      setSkillSuggestions(prev => prev.filter(s => s.id !== id));
    } catch (err) {
      console.error('Error acknowledging skill suggestion:', err);
    }
  };

  const fetchRoutingPreferences = async () => {
    try {
      const res = await fetch('/api/routing/preferences', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setRoutingEnabled(Boolean(data.enabled));
        setRoutingPreferences(data.accepted_categories || {});
      }
    } catch (err) {
      console.error('Error fetching routing preferences:', err);
    }
  };

  const fetchLatestRoutingSuggestion = async () => {
    try {
      const res = await fetch('/api/routing/latest-suggestion', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (data && !data.user_accepted) {
          setLatestRoutingSuggestion(data);
        } else {
          setLatestRoutingSuggestion(null);
        }
      }
    } catch (err) {
      console.error('Error fetching latest routing suggestion:', err);
    }
  };

  const toggleRoutingPreferences = async (newEnabled) => {
    setRoutingEnabled(newEnabled);
    try {
      await fetch('/api/routing/preferences', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ enabled: newEnabled })
      });
      setRoutingToast(`Model routing suggestions ${newEnabled ? 'enabled' : 'disabled'}.`);
      setTimeout(() => setRoutingToast(''), 3000);
    } catch (err) {
      console.error('Error toggling routing preference:', err);
    }
  };

  const handleAcceptRoutingSuggestion = async (suggestion) => {
    try {
      const res = await fetch('/api/routing/accept', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          category: suggestion.category,
          accepted: true,
          suggestion_id: suggestion.id
        })
      });
      if (res.ok) {
        setLatestRoutingSuggestion(null);
        setRoutingToast(`Preference saved! Future ${suggestion.category} tasks will surface ${suggestion.suggested_model}.`);
        setTimeout(() => setRoutingToast(''), 4000);
        fetchRoutingPreferences();
      }
    } catch (err) {
      console.error('Error accepting routing suggestion:', err);
    }
  };

  // Fetch User Profile
  const fetchUserProfile = async () => {
    try {
      const res = await fetch('/api/auth/me', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setCurrentUser(data);
        setEditName(data.name || '');
      }
    } catch (err) {
      console.error('Error fetching user profile:', err);
    }
  };

  // Initial Fetch of Key Details, Profile, Routing, Skill Suggestions
  useEffect(() => {
    fetchKeyDetails();
    if (token) {
      fetchUserProfile();
      fetchRoutingPreferences();
      fetchLatestRoutingSuggestion();
      fetchSkillSuggestions();
    }
  }, [token]);

  // Fetch Usage & Suggestions when selectedKeyId changes
  useEffect(() => {
    if (token) {
      fetchUsage(selectedKeyId);
      fetchSuggestions(selectedKeyId);
    }
  }, [token, selectedKeyId]);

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
      const list = data.keys || [];
      setKeysList(list);
      if (list.length > 0) {
        setSelectedKeyId(list[0].key_id);
      }
    } catch (err) {
      setKeyError(err.message);
    } finally {
      setKeyLoading(false);
    }
  };

  const fetchUsage = async (keyId) => {
    setUsageLoading(true);
    try {
      const url = keyId ? `/api/developer/usage?developer_key_id=${keyId}` : '/api/developer/usage';
      const res = await fetch(url, {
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

  const fetchSuggestions = async (keyId) => {
    setSuggestionsLoading(true);
    try {
      const url = keyId ? `/api/developer/suggestions?developer_key_id=${keyId}` : '/api/developer/suggestions';
      const res = await fetch(url, {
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

  const fetchStuckStatus = async () => {
    try {
      const res = await fetch('/api/developer/stuck-status', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setStuckStatus(data);
      }
    } catch (err) {
      console.error('Error fetching stuck status:', err);
    }
  };

  const handleTriggerStuck = async () => {
    setStuckLoading(true);
    setStuckError('');
    try {
      const res = await fetch('/api/developer/stuck', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) {
        setStuckError(data.error || 'Manual trigger failed.');
        if (data.remaining_assists !== undefined) {
          setStuckStatus(prev => ({ ...prev, remaining_assists: data.remaining_assists }));
        }
      } else {
        setCurrentStuckSuggestion(data.suggestion);
        setStuckModalOpen(true);
        if (data.remaining_assists !== undefined) {
          setStuckStatus(prev => ({ ...prev, remaining_assists: data.remaining_assists }));
        }
        fetchSuggestions(selectedKeyId);
      }
    } catch (err) {
      setStuckError(`Manual assist failed: ${err.message}`);
    } finally {
      setStuckLoading(false);
    }
  };

  const handleRotateKey = async () => {
    if (!selectedKeyId) return;
    if (!window.confirm('Are you sure you want to rotate this virtual developer API key? Upstream services using your old key will be invalidated immediately.')) {
      return;
    }
    setRotating(true);
    try {
      const res = await fetch('/api/developer/rotate-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ developer_key_id: selectedKeyId })
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Key rotation failed.');
      }
      invalidateClientCache();
      await fetchKeyDetails();
      alert('Virtual API Key rotated successfully!');
    } catch (err) {
      alert(`Key rotation error: ${err.message}`);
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

  const copySnippetToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 2000);
  };

  const handleEditProfileSubmit = async (e) => {
    e.preventDefault();
    if (!editName.trim()) return;
    setEditError('');
    setEditLoading(true);

    try {
      const res = await fetch('/api/auth/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name: editName.trim() })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update display name.');

      invalidateClientCache();
      setCurrentUser(prev => prev ? { ...prev, name: data.name, initials: data.initials } : null);
      setShowEditProfileModal(false);
      setShowProfileDropdown(false);
    } catch (err) {
      setEditError(err.message);
    } finally {
      setEditLoading(false);
    }
  };

  const activeKeyObject = keysList.find(k => k.key_id === selectedKeyId) || keysList[0];

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-border bg-card/50 backdrop-blur-md px-6 py-4 flex items-center justify-between relative">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 overflow-hidden rounded-lg flex items-center justify-center bg-transparent border border-border/20 shadow-sm shrink-0">
            <img 
              src="/logo.png?v=2" 
              alt="SaaSCheck Logo" 
              className="w-full h-full object-contain" 
            />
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

        {/* User Profile Info & Dropdown Trigger */}
        <div className="relative">
          <button
            onClick={() => setShowProfileDropdown(!showProfileDropdown)}
            className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-secondary border border-transparent hover:border-border transition-all"
          >
            <div className="w-7 h-7 rounded-full bg-primary/10 border border-primary/20 text-primary flex items-center justify-center text-xs font-bold font-mono">
              {currentUser?.initials || 'US'}
            </div>
            <div className="hidden md:block text-left">
              <div className="text-xs font-bold text-foreground leading-none">{currentUser?.name || 'Loading...'}</div>
              <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">{currentUser?.email}</div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          {/* Profile actions dropdown */}
          {showProfileDropdown && (
            <div className="absolute right-0 top-11 z-50 w-56 rounded-xl bg-card border border-border p-1.5 shadow-xl animate-fade-in text-left">
              <div className="px-3 py-2 border-b border-border/60">
                <div className="text-xs font-bold text-foreground truncate">{currentUser?.name}</div>
                <div className="text-[10px] text-muted-foreground truncate font-mono mt-0.5">{currentUser?.email}</div>
              </div>
              <button
                onClick={() => {
                  setShowEditProfileModal(true);
                  setShowProfileDropdown(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-secondary transition-all text-left mt-1.5"
              >
                <User className="w-3.5 h-3.5 text-slate-400" />
                <span>Edit Profile</span>
              </button>
              <button
                onClick={onLogout}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold text-destructive hover:bg-destructive/10 transition-all text-left mt-1"
              >
                Sign Out
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Real-Time Skill Suggestions Banner (Disabled: pending real skill file validation) */}
        {false && skillSuggestions.length > 0 && (
          <div className="space-y-2">
            {skillSuggestions.map(s => (
              <div key={s.id} className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex items-center justify-between shadow-sm animate-fade-in">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
                      <span>Real-Time Skill Recommendation (Turn {s.turn_count})</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 uppercase font-mono">{s.category}</span>
                    </div>
                    <p className="text-xs text-foreground mt-0.5">{s.suggestion_text}</p>
                    {(s.verification || {
                      'debugging': 'Error reproduction test passes and root cause log trace is confirmed',
                      'database': 'Migration runs cleanly and rollback is tested',
                      'api': 'Endpoint returns expected 200 payload and matches contract schema',
                      'data-analysis': 'Output data matches target schema and aggregation numbers reconcile',
                      'document-generation': 'Document builds without overflow and visual export layout passes',
                      'frontend-ui': 'Component renders without console errors and matches design tokens'
                    }[s.category]) && (
                      <p className="text-[11px] text-emerald-400 font-mono mt-1 flex items-center gap-1.5">
                        <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                        <span>Verification Step: {s.verification || {
                          'debugging': 'Error reproduction test passes and root cause log trace is confirmed',
                          'database': 'Migration runs cleanly and rollback is tested',
                          'api': 'Endpoint returns expected 200 payload and matches contract schema',
                          'data-analysis': 'Output data matches target schema and aggregation numbers reconcile',
                          'document-generation': 'Document builds without overflow and visual export layout passes',
                          'frontend-ui': 'Component renders without console errors and matches design tokens'
                        }[s.category]}</span>
                      </p>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => handleAcknowledgeSkillSuggestion(s.id)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Acknowledge</span>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* KEY SWITCHER BAR (If multiple keys assigned) */}
        {keysList.length > 1 && (
          <div className="bg-card border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <span className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
              <Sliders className="w-4 h-4 text-primary" />
              <span>Select Active Developer Key Breakdown:</span>
            </span>
            <select
              value={selectedKeyId}
              onChange={(e) => setSelectedKeyId(e.target.value)}
              className="h-9 px-3 rounded-lg bg-background border border-border text-xs font-mono font-bold text-primary focus:outline-none focus:border-primary"
            >
              {keysList.map((k) => (
                <option key={k.key_id} value={k.key_id}>
                  {k.key_label} ({k.proxy_route_label})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 border-b border-border pb-3 overflow-x-auto">
          <button
            onClick={() => setActiveTab('key')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'key'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <Key className="w-4 h-4" />
            <span>My Key Details</span>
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
            <span>Token Usage Breakdown</span>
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
            <span>Prompt Optimizations</span>
            {suggestions.length > 0 && (
              <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 font-bold">
                {suggestions.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('library')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'library'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Prompt Library</span>
            <span className="text-[9px] px-1.5 py-0.2 rounded bg-secondary text-muted-foreground uppercase font-bold">Soon</span>
          </button>

          {/* MANUAL I'M STUCK ACTION BUTTON */}
          <button
            onClick={handleTriggerStuck}
            disabled={stuckLoading || stuckStatus?.remaining_assists === 0}
            className="ml-auto flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-all shadow-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            title="Request an instant breakout prompt suggestion for your active session"
          >
            {stuckLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5 fill-current" />
            )}
            <span>{stuckLoading ? 'Analyzing Context...' : "⚡ I'm Stuck"}</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-950/20 text-slate-950 font-mono font-extrabold">
              {stuckStatus?.remaining_assists ?? 5}/5 Left
            </span>
          </button>
        </div>

        {/* TAB 1: MY KEY DETAILS */}
        {activeTab === 'key' && (
          <div className="space-y-6">
            {keyLoading ? (
              <div className="p-8 text-center text-muted-foreground text-xs">Loading key details...</div>
            ) : keyError ? (
              <div className="p-6 bg-destructive/10 border border-destructive/20 text-destructive rounded-xl flex items-center gap-3 text-xs">
                <AlertCircle className="w-5 h-5 flex-shrink-0" />
                <span>{keyError}</span>
              </div>
            ) : activeKeyObject ? (
              <div className="grid gap-6">
                {/* Virtual Key Card */}
                <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold text-foreground">{activeKeyObject.key_label}</h2>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          activeKeyObject.status === 'revoked'
                            ? 'bg-rose-500/10 text-rose-500 border border-rose-500/20'
                            : 'bg-emerald-500/10 dark:bg-sky-500/10 text-emerald-600 dark:text-sky-400 border border-emerald-500/20 dark:border-sky-500/20'
                        }`}>
                          {activeKeyObject.status === 'revoked' ? 'REVOKED' : 'ACTIVE'}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">Use this virtual key in your SDK or HTTP client headers</p>
                    </div>
                    <span className="text-xs font-mono font-bold px-2.5 py-1 rounded bg-secondary text-primary border border-border">
                      {activeKeyObject.proxy_route_label || 'Default Gateway'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex-1 bg-background border border-border rounded-lg px-3 py-2 font-mono text-xs text-emerald-400 font-bold tracking-wider overflow-x-auto">
                      {activeKeyObject.api_key}
                    </div>
                    <button
                      onClick={() => copyToClipboard(activeKeyObject.api_key, 'key')}
                      className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all"
                    >
                      {copiedKey ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div className="pt-2 flex items-center justify-between border-t border-border/50 text-xs">
                    <span className="text-muted-foreground">Created: {new Date(activeKeyObject.created_at).toLocaleDateString()}</span>
                    <button
                      onClick={handleRotateKey}
                      disabled={rotating}
                      className="text-xs text-amber-400 hover:text-amber-300 font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                      <span>{rotating ? 'Rotating...' : 'Rotate Key'}</span>
                    </button>
                  </div>
                </div>

                {/* Proxy Base URL (custom_domain) Card */}
                <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-foreground">Proxy Base URL (Custom Domain)</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Set this as `baseURL` in OpenAI or Anthropic SDKs</p>
                  </div>

                  {(() => {
                    const rawUrl = activeKeyObject.custom_domain || activeKeyObject.proxy_base_url || '';
                    const mode = activeKeyObject.compatibility_mode || 'openai-compatible';
                    let displayUrl = rawUrl;
                    if (displayUrl.startsWith('http://') && (displayUrl.includes('saascheck.software') || displayUrl.includes('vercel.app'))) {
                      displayUrl = displayUrl.replace('http://', 'https://');
                    }
                    if (mode === 'openai-compatible' && !displayUrl.endsWith('/v1')) {
                      displayUrl = displayUrl + '/v1';
                    }
                    return (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 bg-background border border-border rounded-lg px-3 py-2 font-mono text-xs text-primary font-bold tracking-wider overflow-x-auto">
                          {displayUrl}
                        </div>
                        <button
                          onClick={() => copyToClipboard(displayUrl, 'url')}
                          className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all"
                        >
                          {copiedUrl ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                          <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>

                {/* Model Routing Suggestions Preferences Card */}
                <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <Zap className="w-4 h-4 text-emerald-400" />
                        <h2 className="text-base font-bold text-foreground">Model Auto-Routing</h2>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Classify task complexity and automatically route requests to lower-cost models when available
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={routingEnabled}
                        onChange={(e) => toggleRoutingPreferences(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-secondary peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
                    </label>
                  </div>

                  {routingEnabled && (
                    <div className="pt-2 border-t border-border/50 text-xs space-y-2 font-mono text-muted-foreground">
                      <div className="font-bold text-foreground">Remembered Category Preferences:</div>
                      {Object.keys(routingPreferences).length === 0 ? (
                        <p className="text-xs italic opacity-75">No accepted categories yet. Click "Accept & Remember" on routing banners to train future suggestions.</p>
                      ) : (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {Object.entries(routingPreferences).map(([cat, isAcc]) => (
                            <span key={cat} className={`px-2.5 py-1 rounded-md text-[11px] font-bold ${isAcc ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-secondary text-muted-foreground'}`}>
                              {cat}: {isAcc ? 'Auto-suggest Enabled' : 'Standard'}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Setup Instructions Card */}
                {(() => {
                  const virtualKey = activeKeyObject.api_key || 'sk-live-xxxxxxxx';
                  const rawUrl = activeKeyObject.custom_domain || activeKeyObject.proxy_base_url || 'https://api.saascheck.software/api/proxy/anthropic-compatible';

                  let hostBase = rawUrl;
                  if (hostBase.startsWith('http://') && (hostBase.includes('saascheck.software') || hostBase.includes('vercel.app'))) {
                    hostBase = hostBase.replace('http://', 'https://');
                  }

                  if (hostBase.includes('/api/proxy')) {
                    hostBase = hostBase.split('/api/proxy')[0] + '/api/proxy';
                  } else if (hostBase.includes('/api')) {
                    hostBase = hostBase.split('/api')[0] + '/api/proxy';
                  } else {
                    hostBase = 'https://api.saascheck.software/api/proxy';
                  }

                  const anthropicBaseUrl = `${hostBase}/anthropic-compatible`;
                  const openaiBaseUrl = `${hostBase}/openai-compatible/v1`;

                  const tabs = [
                    { id: 'cmd', label: 'cmd' },
                    { id: 'powershell', label: 'powershell' },
                    { id: 'linux', label: 'linux' },
                    { id: 'opencode', label: 'opencode' },
                    { id: 'cursor', label: 'cursor' },
                    { id: 'claude code', label: 'claude code' }
                  ];

                  let snippetText = '';
                  let noteText = null;
                  let isCursor = false;

                  if (setupSnippetTab === 'cmd') {
                    snippetText = `set ANTHROPIC_BASE_URL=${anthropicBaseUrl}\nset ANTHROPIC_API_KEY=${virtualKey}`;
                  } else if (setupSnippetTab === 'powershell') {
                    snippetText = `$env:ANTHROPIC_BASE_URL = "${anthropicBaseUrl}"\n$env:ANTHROPIC_API_KEY = "${virtualKey}"`;
                  } else if (setupSnippetTab === 'linux') {
                    snippetText = `export ANTHROPIC_BASE_URL="${anthropicBaseUrl}"\nexport ANTHROPIC_API_KEY="${virtualKey}"`;
                  } else if (setupSnippetTab === 'opencode') {
                    snippetText = `mkdir -p ~/.config/opencode && cat > ~/.config/opencode/config.json << 'EOF'
{
  "provider": {
    "anthropic": {
      "options": {
        "baseURL": "${anthropicBaseUrl}",
        "apiKey": "${virtualKey}"
      }
    }
  }
}
EOF`;
                    noteText = 'Creates ~/.config/opencode/config.json (On Windows: save the JSON at %USERPROFILE%\\.config\\opencode\\config.json).';
                  } else if (setupSnippetTab === 'claude code') {
                    snippetText = `export ANTHROPIC_BASE_URL="${anthropicBaseUrl}"\nexport ANTHROPIC_API_KEY="${virtualKey}"`;
                    noteText = 'Run `claude` after exporting — Claude Code reads these env vars automatically.';
                  } else if (setupSnippetTab === 'cursor') {
                    isCursor = true;
                    snippetText = `Base URL: ${openaiBaseUrl}\nAPI Key:  ${virtualKey}`;
                  }

                  return (
                    <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                      <div>
                        <h2 className="text-base font-bold text-foreground">Setup Instructions</h2>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Quickly configure your local environment, terminal, or IDE to route requests through SaaSCheck.
                        </p>
                      </div>

                      {/* Tab Switcher */}
                      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-secondary/50 border border-border/60 rounded-lg">
                        {tabs.map((t) => (
                          <button
                            key={t.id}
                            onClick={() => setSetupSnippetTab(t.id)}
                            className={`px-3 py-1.5 text-xs rounded-md transition-all ${
                              setupSnippetTab === t.id
                                ? 'bg-background text-foreground font-bold shadow-sm border border-border/80'
                                : 'text-muted-foreground hover:text-foreground font-medium'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>

                      {/* Code Block / Instructions View */}
                      {isCursor ? (
                        <div className="space-y-3">
                          <div className="bg-background border border-border rounded-lg p-4 text-xs space-y-2 text-foreground">
                            <ol className="list-decimal list-inside space-y-1.5 font-medium text-muted-foreground">
                              <li>
                                Go to <span className="font-semibold text-foreground">Settings → Cursor Settings → Models</span>.
                              </li>
                              <li>
                                Enable <span className="font-semibold text-foreground">"Override OpenAI Base URL"</span> (and ensure OpenAI API Key is toggled ON).
                              </li>
                              <li>
                                Paste <span className="font-mono text-primary font-bold">{openaiBaseUrl}</span> as the <span className="font-semibold text-foreground">Base URL</span>.
                              </li>
                              <li>
                                Paste <span className="font-mono text-emerald-400 font-bold">{virtualKey}</span> as the <span className="font-semibold text-foreground">API Key</span>.
                              </li>
                              <li>
                                Click <span className="font-semibold text-foreground">Verify</span> to test the connection and show a checkmark.
                              </li>
                            </ol>
                          </div>
                          <div className="flex items-center justify-between bg-secondary/40 border border-border/50 rounded-lg px-3 py-2 text-xs">
                            <span className="text-muted-foreground font-mono text-[11px] truncate max-w-[70%]">{openaiBaseUrl}</span>
                            <button
                              onClick={() => copySnippetToClipboard(openaiBaseUrl)}
                              className="px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1 border border-border transition-all flex-shrink-0"
                            >
                              {copiedSnippet ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedSnippet ? 'Copied URL' : 'Copy Base URL'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="relative bg-background border border-border rounded-lg p-4 font-mono text-xs text-emerald-400 font-bold overflow-x-auto whitespace-pre leading-relaxed">
                            <button
                              onClick={() => copySnippetToClipboard(snippetText)}
                              className="absolute top-2.5 right-2.5 px-2.5 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all shadow-sm"
                            >
                              {copiedSnippet ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedSnippet ? 'Copied' : 'Copy'}</span>
                            </button>
                            <code>{snippetText}</code>
                          </div>
                          {noteText && (
                            <p className="text-xs text-muted-foreground italic pl-1">
                              {noteText}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            ) : null}
          </div>
        )}

        {/* TAB 2: MY USAGE */}
        {activeTab === 'usage' && (
          <div className="space-y-6">
            {usageLoading ? (
              <div className="p-8 text-center text-muted-foreground text-xs">Loading token usage metrics...</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-card border border-border rounded-xl p-5 space-y-2">
                  <span className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Total Tokens Used</span>
                  <div className="text-2xl font-black font-mono text-foreground">{usage.tokens_used.toLocaleString()}</div>
                </div>

                <div className="bg-card border border-border rounded-xl p-5 space-y-2">
                  <span className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Tokens Wasted in Loops</span>
                  <div className="text-2xl font-black font-mono text-amber-400">{usage.tokens_wasted.toLocaleString()}</div>
                </div>

                <div className="bg-card border border-border rounded-xl p-5 space-y-2">
                  <span className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Cost Wasted</span>
                  <div className="text-2xl font-black font-mono text-rose-400">${usage.cost_wasted.toFixed(4)}</div>
                </div>

                <div className="bg-card border border-border rounded-xl p-5 space-y-2">
                  <span className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Waste Ratio</span>
                  <div className="text-2xl font-black font-mono text-primary">{usage.waste_pct}%</div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MY SUGGESTIONS */}
        {activeTab === 'suggestions' && (
          <div className="space-y-4">
            {suggestionsLoading ? (
              <div className="p-8 text-center text-muted-foreground text-xs">Loading prompt suggestions...</div>
            ) : suggestions.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-8 text-center text-muted-foreground space-y-2">
                <Sparkles className="w-8 h-8 text-emerald-400 mx-auto opacity-80" />
                <h3 className="font-bold text-foreground text-sm">No Active Loop Waste Detected</h3>
                <p className="text-xs max-w-md mx-auto">Your prompts for this key are running efficiently without redundant retry loops.</p>
              </div>
            ) : (
              suggestions.map((s) => (
                <div key={s.id} className="bg-card border border-border rounded-xl p-5 space-y-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4" />
                      Loop Flagged in {s.project_name || 'Session'}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-muted-foreground font-mono">{new Date(s.flagged_at).toLocaleString()}</span>
                      <button
                        onClick={() => setExpandedSessionId(prev => ({ ...prev, [s.id]: !prev[s.id] }))}
                        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground font-semibold px-2.5 py-1 rounded-lg bg-secondary/80 hover:bg-secondary border border-border transition-all cursor-pointer"
                      >
                        <span>{expandedSessionId[s.id] ? 'Hide Trail' : 'View Trail'}</span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${expandedSessionId[s.id] ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">{s.failed_reason || 'Infinite loop pattern detected.'}</p>

                  {/* Expandable Turn-by-Turn Conversation Trail */}
                  {expandedSessionId[s.id] && (
                    <div className="bg-background/90 border border-border/80 rounded-xl p-4 space-y-3 animate-fade-in my-2">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground font-mono flex items-center justify-between border-b border-border/50 pb-2">
                        <span>Real Session Conversation Trail ({s.prompt_trail?.length || 0} turns)</span>
                        <span className="text-primary font-bold">Session ID: {s.session_id?.slice(0, 8)}...</span>
                      </div>
                      
                      {!s.prompt_trail || s.prompt_trail.length === 0 ? (
                        <div className="p-4 text-center text-xs text-muted-foreground">No historical turns recorded for this session.</div>
                      ) : (
                        <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                          {s.prompt_trail.map((t) => (
                            <div key={t.id || t.turn} className="bg-card border border-border/60 rounded-lg p-3 space-y-2 text-xs font-mono shadow-2xs">
                              <div className="flex items-center justify-between text-[11px] border-b border-border/40 pb-1.5">
                                <span className="font-bold text-primary">Turn {t.turn}</span>
                                <span className="text-muted-foreground text-[10px]">{new Date(t.created_at).toLocaleTimeString()} • {t.input_tokens?.toLocaleString()} in / {t.output_tokens?.toLocaleString()} out</span>
                              </div>
                              <div className="space-y-1">
                                <div className="text-[10px] text-amber-400 font-bold uppercase tracking-wider">Developer Prompt:</div>
                                <p className="text-foreground text-xs leading-relaxed whitespace-pre-wrap">{t.user_prompt || '(Empty prompt)'}</p>
                              </div>
                              {t.ai_response && (
                                <div className="space-y-1 pt-1.5 border-t border-border/30">
                                  <div className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider">AI Assistant Response:</div>
                                  <p className="text-muted-foreground text-xs leading-relaxed whitespace-pre-wrap line-clamp-4 hover:line-clamp-none cursor-pointer" title="Click to expand full response">
                                    {t.ai_response}
                                  </p>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {s.resolved_prompt && (
                    <div className="bg-secondary/40 border border-border rounded-lg p-3 text-xs font-mono space-y-1">
                      <span className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider block">Suggested Optimized Prompt:</span>
                      <p className="text-foreground whitespace-pre-wrap">{s.resolved_prompt}</p>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs pt-2 border-t border-border/50 text-muted-foreground font-mono">
                    <span>Tokens Saved: <strong className="text-foreground">{s.estimated_tokens_saved?.toLocaleString()}</strong></span>
                    <span>Cost Saved: <strong className="text-emerald-400">${Number(s.estimated_cost_saved || 0).toFixed(4)}</strong></span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 4: PROMPT LIBRARY PLACEHOLDER */}
        {activeTab === 'library' && (
          <div className="bg-card border border-border rounded-xl p-12 text-center space-y-4 shadow-sm">
            <BookOpen className="w-12 h-12 text-primary mx-auto opacity-80" />
            <div>
              <h3 className="text-base font-bold text-foreground">Prompt Library — Coming Soon</h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                Shared organizational prompt templates, version control, and automated prompt optimization benchmarks will be available here.
              </p>
            </div>
            <span className="inline-block px-3 py-1 rounded-full bg-secondary border border-border text-xs text-primary font-bold">
              Feature Roadmap v2.0
            </span>
          </div>
        )}

      </div>

      {/* Edit Profile Modal */}
      {showEditProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-card border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">Edit User Profile</h3>
              <button
                onClick={() => setShowEditProfileModal(false)}
                className="text-muted-foreground hover:text-foreground text-sm font-bold"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Update your display name. Your login email address cannot be edited.
            </p>

            {editError && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs font-semibold">
                {editError}
              </div>
            )}

            <form onSubmit={handleEditProfileSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Email Address:</label>
                <input
                  type="text"
                  disabled
                  value={currentUser?.email || ''}
                  className="w-full bg-secondary/60 border border-border rounded-lg px-3 py-2 text-xs text-muted-foreground cursor-not-allowed focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Display Name:</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Shivam"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditProfileModal(false)}
                  className="h-9 px-4 rounded-lg border border-border text-foreground hover:bg-secondary text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editLoading}
                  className="h-9 px-5 rounded-lg bg-primary text-white text-xs font-bold hover:shadow-lg disabled:opacity-50"
                >
                  {editLoading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MANUAL STUCK ASSIST ERROR TOAST */}
      {stuckError && (
        <div className="fixed bottom-6 right-6 z-50 p-4 bg-destructive text-destructive-foreground rounded-xl shadow-2xl flex items-center gap-3 text-xs max-w-md animate-slide-up">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <div className="flex-1 font-medium">{stuckError}</div>
          <button onClick={() => setStuckError('')} className="text-white/80 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* BREAKOUT PROMPT SUGGESTION MODAL */}
      {stuckModalOpen && currentStuckSuggestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-card border border-border rounded-xl max-w-xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-bold text-foreground">Manual Breakout Suggestion</h3>
              </div>
              <button onClick={() => setStuckModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-5 h-5" />
              </button>
            </div>

            {currentStuckSuggestion.failed_reason && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-500 font-mono">Friction Diagnostic</div>
                <p className="text-xs text-foreground leading-relaxed">{currentStuckSuggestion.failed_reason}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-500 font-mono">Recommended Breakout Prompt</div>
              <div className="p-3.5 bg-secondary/60 border border-border rounded-lg font-mono text-xs text-foreground leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto">
                {currentStuckSuggestion.resolved_prompt}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-[11px] text-muted-foreground font-mono">
                Assists remaining today: <strong className="text-emerald-400">{stuckStatus?.remaining_assists ?? 'N/A'} / 5</strong>
              </span>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(currentStuckSuggestion.resolved_prompt);
                  setCopiedStuckPrompt(true);
                  setTimeout(() => setCopiedStuckPrompt(false), 2000);
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all shadow-md cursor-pointer"
              >
                {copiedStuckPrompt ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedStuckPrompt ? 'Copied Prompt!' : 'Copy Breakout Prompt'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
