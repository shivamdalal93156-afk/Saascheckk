import React, { useState, useEffect, useRef } from 'react';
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
  Loader2,
  Cpu,
  DollarSign,
  Save,
  RotateCcw,
  CheckCircle2,
  Terminal
} from 'lucide-react';
import { invalidateClientCache } from './utils/cache.js';
import SetupInstructionsCard from './SetupInstructionsCard';
export default function DeveloperPortal({ token, onLogout, theme: propTheme, setTheme: propSetTheme }) {
  const [activeTab, setActiveTab] = useState('key'); // 'key' | 'setup' | 'controls' | 'usage' | 'library'

  // Light / Dark Theme Support (reusing admin theme system)
  const [internalTheme, setInternalTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('saascheck-theme') || 'dark';
    }
    return 'dark';
  });

  const currentTheme = propTheme || internalTheme;

  const toggleTheme = () => {
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    if (propSetTheme) {
      propSetTheme(nextTheme);
    } else {
      setInternalTheme(nextTheme);
      if (nextTheme === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      localStorage.setItem('saascheck-theme', nextTheme);
    }
  };

  // Profile states
  const [currentUser, setCurrentUser] = useState(null);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [editName, setEditName] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState('');

  const profileDropdownTimeoutRef = useRef(null);
  const profileDropdownRef = useRef(null);

  const handleProfileMouseEnter = () => {
    if (profileDropdownTimeoutRef.current) {
      clearTimeout(profileDropdownTimeoutRef.current);
      profileDropdownTimeoutRef.current = null;
    }
    setShowProfileDropdown(true);
  };

  const handleProfileMouseLeave = () => {
    if (profileDropdownTimeoutRef.current) {
      clearTimeout(profileDropdownTimeoutRef.current);
    }
    // Keep profile dropdown visible for 3 seconds after cursor leaves
    profileDropdownTimeoutRef.current = setTimeout(() => {
      setShowProfileDropdown(false);
    }, 3000);
  };

  const handleProfileToggle = () => {
    if (profileDropdownTimeoutRef.current) {
      clearTimeout(profileDropdownTimeoutRef.current);
      profileDropdownTimeoutRef.current = null;
    }
    setShowProfileDropdown(prev => !prev);
  };

  // Close dropdowns on click outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(event.target)) {
        if (profileDropdownTimeoutRef.current) {
          clearTimeout(profileDropdownTimeoutRef.current);
          profileDropdownTimeoutRef.current = null;
        }
        setShowProfileDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      if (profileDropdownTimeoutRef.current) {
        clearTimeout(profileDropdownTimeoutRef.current);
      }
    };
  }, []);

  // Keys state
  const [keysList, setKeysList] = useState([]);
  const [selectedKeyId, setSelectedKeyId] = useState('');
  const [keyLoading, setKeyLoading] = useState(true);
  const [keyError, setKeyError] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [rotating, setRotating] = useState(false);

  // Usage State
  const [usage, setUsage] = useState({ tokens_used: 0, real_cost_usd: 0 });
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

  //- Spend Guard Task Cap Override (Per-Key)
  const [taskCapData, setTaskCapData] = useState(null);
  const [inputTaskCap, setInputTaskCap] = useState('');
  const [loadingTaskCap, setLoadingTaskCap] = useState(false);
  const [savingTaskCap, setSavingTaskCap] = useState(false);
  const [taskCapToast, setTaskCapToast] = useState('');
  const [taskCapError, setTaskCapError] = useState('');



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

  // Initial Fetch of Key Details, Profile, Routing
  useEffect(() => {
    fetchKeyDetails();
    if (token) {
      fetchUserProfile();
      fetchRoutingPreferences();
      fetchLatestRoutingSuggestion();
    }
  }, [token]);

  // Fetch Usage, Suggestions & Task Cap when selectedKeyId changes
  useEffect(() => {
    if (token) {
      fetchUsage(selectedKeyId);
      fetchSuggestions(selectedKeyId);
      fetchTaskCap(selectedKeyId);
    }
  }, [token, selectedKeyId]);

  const fetchTaskCap = async (keyId) => {
    if (!keyId) return;
    setLoadingTaskCap(true);
    setTaskCapError('');
    try {
      const res = await fetch(`/api/developer/task-spend-cap?developer_key_id=${keyId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setTaskCapData(data);
        if (data.manual_task_cap_usd !== null && data.manual_task_cap_usd !== undefined) {
          setInputTaskCap(data.manual_task_cap_usd.toString());
        } else {
          setInputTaskCap('');
        }
      } else {
        const err = await res.json();
        setTaskCapError(err.error || 'Failed to load task spend cap.');
      }
    } catch (err) {
      console.error('Error fetching key task cap:', err);
      setTaskCapError(err.message);
    } finally {
      setLoadingTaskCap(false);
    }
  };

  const handleSaveTaskCap = async (e, clear = false) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!selectedKeyId) return;

    let valToSave = null;
    if (!clear) {
      if (!inputTaskCap || inputTaskCap.trim() === '') {
        setTaskCapError('Please enter a valid dollar amount or click reset.');
        return;
      }
      const parsed = parseFloat(inputTaskCap);
      if (isNaN(parsed) || parsed <= 0) {
        setTaskCapError('Please enter a valid positive dollar amount.');
        return;
      }
      valToSave = parsed;
    }

    try {
      setSavingTaskCap(true);
      setTaskCapError('');
      setTaskCapToast('');
      const res = await fetch('/api/developer/task-spend-cap', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          developer_key_id: selectedKeyId,
          manual_task_cap_usd: valToSave
        })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to update task spend cap.');
      }

      const updated = await res.json();
      setTaskCapData(updated);
      if (updated.manual_task_cap_usd !== null && updated.manual_task_cap_usd !== undefined) {
        setInputTaskCap(updated.manual_task_cap_usd.toString());
        setTaskCapToast(`Task cap saved: $${Number(updated.manual_task_cap_usd).toFixed(2)} for this key.`);
      } else {
        setInputTaskCap('');
        setTaskCapToast(`Task cap reset to default for this key.`);
      }
      setTimeout(() => setTaskCapToast(''), 4000);
    } catch (err) {
      setTaskCapError(err.message);
    } finally {
      setSavingTaskCap(false);
    }
  };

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
            <p className="text-xs text-muted-foreground mt-0.5">API key management, integration setup, and runtime controls</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Theme Toggle Button (Matches Admin Dashboard exactly) */}
          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-all duration-200 cursor-pointer"
            title={currentTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={currentTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {currentTheme === 'dark' ? (
              <svg className="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24">
                <path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zm0-2c.55 0 1-.45 1-1V3c0-.55-.45-1-1-1s-1 .45-1 1v1c0 .55.45 1 1 1zm0 14c-.55 0-1 .45-1 1v1c0 .55.45 1 1 1s1-.45 1-1v-1c0-.55-.45-1-1-1zm7.07-12.07c-.39-.39-1.02-.39-1.41 0l-.7.7c-.39.39-.39 1.02 0 1.41s1.02.39 1.41 0l.7-.7c.39-.38.39-1.02 0-1.41zm-12.02 12c-.39-.39-1.02-.39-1.41 0l-.7.7c-.39.39-.39 1.02 0 1.41s1.02.39 1.41 0l.7-.7c.39-.38.39-1.02 0-1.41zM20 11h-1c-.55 0-1 .45-1 1s.45 1 1 1h1c.55 0 1-.45 1-1s-.45-1-1-1zM6 11H5c-.55 0-1 .45-1 1s.45 1 1 1h1c.55 0 1-.45 1-1s-.45-1-1-1zm11.07 5.07c-.39-.39-1.02-.39-1.41 0l-.7.7c-.39.39-.39 1.02 0 1.41s1.02.39 1.41 0l.7-.7c.39-.39.39-1.03 0-1.42zm-12.02-12c-.39-.39-1.02-.39-1.41 0l-.7.7c-.39.39-.39 1.02 0 1.41s1.02.39 1.41 0l.7-.7c.39-.39.39-1.03 0-1.42z" />
              </svg>
            ) : (
              <svg className="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24">
                <path d="M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9 9-4.03 9-9c0-.46-.04-.92-.1-1.36-.98 1.37-2.58 2.26-4.4 2.26-3.03 0-5.5-2.47-5.5-5.5 0-1.82.89-3.42 2.26-4.4-.44-.06-.9-.1-1.36-.1z" />
              </svg>
            )}
          </button>

          {/* Vertical divider */}
          <div className="h-6 w-px bg-border" />

          {/* User Profile Info & Dropdown Trigger */}
          <div 
            ref={profileDropdownRef}
            className="relative"
            onMouseEnter={handleProfileMouseEnter}
            onMouseLeave={handleProfileMouseLeave}
          >
            <button
              type="button"
              onClick={handleProfileToggle}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-secondary border border-transparent hover:border-border transition-all cursor-pointer text-left focus:outline-none"
              aria-expanded={showProfileDropdown}
              aria-haspopup="true"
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

            {/* Profile actions dropdown with invisible bridge & 3-sec timer retention */}
            <div 
              className={`absolute right-0 top-full pt-1.5 z-50 w-56 text-left transition-all duration-200 transform origin-top-right ${showProfileDropdown ? 'opacity-100 scale-100 visible pointer-events-auto' : 'opacity-0 scale-95 invisible pointer-events-none'}`}
            >
              <div className="rounded-xl bg-card border border-border p-1.5 shadow-xl">
                <div className="px-3 py-2 border-b border-border/60">
                  <div className="text-xs font-bold text-foreground truncate">{currentUser?.name}</div>
                  <div className="text-[10px] text-muted-foreground truncate font-mono mt-0.5">{currentUser?.email}</div>
                </div>
                <button
                  onClick={() => {
                    if (profileDropdownTimeoutRef.current) {
                      clearTimeout(profileDropdownTimeoutRef.current);
                      profileDropdownTimeoutRef.current = null;
                    }
                    setShowEditProfileModal(true);
                    setShowProfileDropdown(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-secondary transition-all text-left mt-1.5 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  <span>Edit Profile</span>
                </button>
                <button
                  onClick={() => {
                    if (profileDropdownTimeoutRef.current) {
                      clearTimeout(profileDropdownTimeoutRef.current);
                      profileDropdownTimeoutRef.current = null;
                    }
                    setShowProfileDropdown(false);
                    onLogout();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold text-destructive hover:bg-destructive/10 transition-all text-left mt-1 cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">


        {/* KEY SWITCHER BAR (If multiple keys assigned) */}
        {keysList.length > 1 && (
          <div className="bg-card border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <span className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
              <Sliders className="w-4 h-4 text-primary" />
              <span>Active Developer Key:</span>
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
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer ${
              activeTab === 'key'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <Key className="w-4 h-4" />
            <span>Key Details</span>
          </button>

          <button
            onClick={() => setActiveTab('setup')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer ${
              activeTab === 'setup'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <Terminal className="w-4 h-4" />
            <span>Setup & Integration</span>
          </button>

          <button
            onClick={() => setActiveTab('controls')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer ${
              activeTab === 'controls'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>Controls</span>
          </button>

          <button
            onClick={() => setActiveTab('usage')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer ${
              activeTab === 'usage'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>Token Usage Breakdown</span>
          </button>

          <button
            onClick={() => setActiveTab('library')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer ${
              activeTab === 'library'
                ? 'bg-primary text-primary-foreground shadow-md'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Prompt Library</span>
            <span className="text-[9px] px-1.5 py-0.2 rounded bg-secondary text-muted-foreground uppercase font-bold">Soon</span>
          </button>
        </div>

        {/* TAB 1: KEY DETAILS */}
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
                      <p className="text-xs text-muted-foreground mt-0.5">Authenticate SDK and HTTP requests using this virtual key</p>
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
                      className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all cursor-pointer"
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
                      className="text-xs text-amber-400 hover:text-amber-300 font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                      <span>{rotating ? 'Rotating...' : 'Rotate Key'}</span>
                    </button>
                  </div>
                </div>

                {/* Proxy Base URL Card */}
                <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-foreground">Proxy Base URL</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Configure this as the base URL in your OpenAI or Anthropic client</p>
                  </div>

                  {(() => {
                    const isLocalDev = typeof window !== 'undefined' && (
                      window.location.hostname === 'localhost' ||
                      window.location.hostname === '127.0.0.1' ||
                      window.location.hostname.endsWith('.local')
                    );
                    const rawUrl = activeKeyObject.custom_domain || activeKeyObject.proxy_base_url || '';
                    const mode = activeKeyObject.compatibility_mode || 'openai-compatible';
                    let displayUrl = rawUrl;
                    if (!isLocalDev && (displayUrl.includes('localhost') || displayUrl.includes('127.0.0.1') || !displayUrl)) {
                      displayUrl = `https://api.saascheck.software/api/proxy/${mode}`;
                    } else if (isLocalDev && (!displayUrl || (!displayUrl.includes('localhost') && !displayUrl.includes('127.0.0.1')))) {
                      displayUrl = `http://localhost:5000/api/proxy/${mode}`;
                    }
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
                          className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all cursor-pointer"
                        >
                          {copiedUrl ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                          <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* TAB 2: SETUP & INTEGRATION */}
        {activeTab === 'setup' && (
          <div className="space-y-6">
            {keyLoading ? (
              <div className="p-8 text-center text-muted-foreground text-xs">Loading integration setup...</div>
            ) : keyError ? (
              <div className="p-6 bg-destructive/10 border border-destructive/20 text-destructive rounded-xl flex items-center gap-3 text-xs">
                <AlertCircle className="w-5 h-5 flex-shrink-0" />
                <span>{keyError}</span>
              </div>
            ) : activeKeyObject ? (
              <SetupInstructionsCard
                virtualKey={activeKeyObject.api_key}
                proxyBaseUrl={activeKeyObject.custom_domain || activeKeyObject.proxy_base_url}
                provider={activeKeyObject.provider || 'anthropic'}
              />
            ) : null}
          </div>
        )}

        {/* TAB 3: CONTROLS */}
        {activeTab === 'controls' && (
          <div className="space-y-6">
            {keyLoading ? (
              <div className="p-8 text-center text-muted-foreground text-xs">Loading controls...</div>
            ) : keyError ? (
              <div className="p-6 bg-destructive/10 border border-destructive/20 text-destructive rounded-xl flex items-center gap-3 text-xs">
                <AlertCircle className="w-5 h-5 flex-shrink-0" />
                <span>{keyError}</span>
              </div>
            ) : activeKeyObject ? (
              <div className="grid gap-6">
                {/* Model Auto-Routing Card */}
                <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <Zap className="w-4 h-4 text-emerald-400" />
                        <h2 className="text-base font-bold text-foreground">Model Auto-Routing</h2>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Automatically routes requests to cost-effective models based on task complexity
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
                      <div className="font-bold text-foreground">Remembered Preferences:</div>
                      {Object.keys(routingPreferences).length === 0 ? (
                        <p className="text-xs italic opacity-75">No category preferences recorded yet. Preferences will appear here once saved from routing suggestions.</p>
                      ) : (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {Object.entries(routingPreferences).map(([cat, isAcc]) => (
                            <span key={cat} className={`px-2.5 py-1 rounded-md text-[11px] font-bold ${isAcc ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-secondary text-muted-foreground'}`}>
                              {cat}: {isAcc ? 'Routed' : 'Standard'}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Runaway Spend Guard Task Cap Card */}
                <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="w-5 h-5 text-indigo-400" />
                        <h2 className="text-base font-bold text-foreground">Runaway Task Spend Guard</h2>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Alert-only ceiling for autonomous multi-turn tasks on this key. Requests are never blocked or throttled.
                      </p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                      taskCapData?.cap_source === 'dev_key_override'
                        ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30'
                        : 'bg-secondary text-muted-foreground border-border'
                    }`}>
                      {taskCapData?.cap_source === 'dev_key_override'
                        ? 'Key Override'
                        : 'System Default'}
                    </span>
                  </div>

                  {taskCapError && (
                    <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
                      {taskCapError}
                    </div>
                  )}

                  {taskCapToast && (
                    <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs flex items-center gap-2 font-bold">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{taskCapToast}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                    <div className="p-4 rounded-xl bg-secondary/30 border border-border space-y-1">
                      <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Applicable Task Cap</span>
                      {loadingTaskCap ? (
                        <div className="h-8 w-32 bg-secondary/80 rounded animate-pulse" />
                      ) : (
                        <div>
                          <div className="text-2xl font-black text-foreground font-mono">
                            ${Number(taskCapData?.applicable_cap_usd || 25).toFixed(2)}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5 font-medium">
                            {taskCapData?.cap_source === 'dev_key_override'
                              ? `Configured on this key ($${Number(taskCapData?.manual_task_cap_usd).toFixed(2)})`
                              : `Organization default ($${Number(taskCapData?.computed_default_cap_usd || 25).toFixed(2)})`}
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
                            placeholder="Custom cap in USD (e.g., 50.00)"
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
                        Sets a custom alert ceiling for this developer key. When a multi-turn task exceeds this spend, an email notification is sent to you. Upstream API traffic is never blocked or throttled.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* TAB 4: TOKEN USAGE BREAKDOWN */}
        {activeTab === 'usage' && (
          <div className="space-y-6">
            {usageLoading ? (
              <div className="p-8 text-center text-muted-foreground text-xs">Loading token usage metrics...</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-card border border-border rounded-xl p-5 space-y-2 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Total Tokens Processed</span>
                    <Cpu className="w-4 h-4 text-primary" />
                  </div>
                  <div className="text-3xl font-black font-mono text-foreground">{(usage.tokens_used || 0).toLocaleString()}</div>
                  <p className="text-[11px] text-muted-foreground">Prompt and completion tokens across all requests for this key</p>
                </div>

                <div className="bg-card border border-border rounded-xl p-5 space-y-2 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Accrued Spend</span>
                    <DollarSign className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="text-3xl font-black font-mono text-emerald-500">${Number(usage.real_cost_usd || 0).toFixed(4)}</div>
                  <p className="text-[11px] text-muted-foreground">Upstream AI provider expenditure logged for this key</p>
                </div>
              </div>
            )}
          </div>
        )}


        {/* TAB 3: MY SUGGESTIONS (Disabled/Paused) */}
        {false && activeTab === 'suggestions' && (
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
                      {/* View Trail Toggle Button (Disabled/Commented Out) */}
                      {/*
                      <button
                        onClick={() => setExpandedSessionId(prev => ({ ...prev, [s.id]: !prev[s.id] }))}
                        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground font-semibold px-2.5 py-1 rounded-lg bg-secondary/80 hover:bg-secondary border border-border transition-all cursor-pointer"
                      >
                        <span>{expandedSessionId[s.id] ? 'Hide Trail' : 'View Trail'}</span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${expandedSessionId[s.id] ? 'rotate-180' : ''}`} />
                      </button>
                      */}
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">{s.failed_reason || 'Infinite loop pattern detected.'}</p>

                  {/* Expandable Turn-by-Turn Conversation Trail (Disabled/Commented Out) */}
                  {/*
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
                  */}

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
