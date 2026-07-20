import React, { useState, useEffect } from 'react';
import {
  Activity,
  Layers,
  DollarSign,
  Database,
  Calendar,
  Settings,
  PlusCircle,
  Trash2,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  ArrowRight,
  TrendingUp,
  HardDrive,
  UserCheck,
  Menu,
  X,
  Bell,
  Mail,
  LogOut,
  Info,
  RefreshCcw,
  Search,
  CheckSquare
} from 'lucide-react';
import Dashboard from './Dashboard.jsx';
import Landing from './Landing.jsx';
import AuthPage from './AuthPage.jsx';
import ConnectServiceModal from './ConnectServiceModal.jsx';
import LogSubscriptionModal from './LogSubscriptionModal.jsx';
import TeamTab from './TeamTab.jsx';
import AlertsTab from './AlertsTab.jsx';
import DeveloperPortal from './DeveloperPortal.jsx';
import './connect-service.css';

const PROVIDER_TAGS = {
  openai: { label: 'LIVE', color: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/10' },
  anthropic: { label: 'LIVE', color: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/10' },
  vercel: { label: 'MOCK', color: 'text-amber-400 border-amber-500/20 bg-amber-500/10' },
  github: { label: 'MOCK', color: 'text-amber-400 border-amber-500/20 bg-amber-500/10' },
  twilio: { label: 'LIVE', color: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/10' },
  datadog: { label: 'MIXED', color: 'text-blue-400 border-blue-500/20 bg-blue-500/10' },
  mistral: { label: 'BLOCKED', color: 'text-rose-400 border-rose-500/20 bg-rose-500/10' },
  glm: { label: 'MANUAL', color: 'text-slate-400 border-slate-500/20 bg-slate-500/10' },
  deepseek: { label: 'MANUAL', color: 'text-slate-400 border-slate-500/20 bg-slate-500/10' },
  kimi: { label: 'MANUAL', color: 'text-slate-400 border-slate-500/20 bg-slate-500/10' },
  cohere: { label: 'MANUAL', color: 'text-slate-400 border-slate-500/20 bg-slate-500/10' }
};

const renderCostCell = (costUsd, provider, isManual = false, isEstimated = false) => {
  const displayCost = Number(costUsd || 0).toLocaleString(undefined, {
    minimumFractionDigits: 6,
    maximumFractionDigits: 6
  });

  return (
    <div className="text-right">
      <span className="font-mono text-xs font-semibold text-slate-100">${displayCost}</span>
      <div className="flex items-center justify-end gap-1.5 mt-0.5">
        <span className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">USD</span>
        {isManual && (
          <span className="text-[9px] px-1 py-0.2 rounded font-bold border border-slate-500/20 bg-slate-500/5 text-slate-450">
            Manual
          </span>
        )}
        {isEstimated && (
          <span className="text-[9px] px-1 py-0.2 rounded font-bold border border-amber-500/20 bg-amber-500/5 text-amber-400 animate-pulse">
            Estimated
          </span>
        )}
        {!isManual && !isEstimated && (
          <span className="text-[9px] px-1 py-0.2 rounded font-bold border border-emerald-500/20 bg-emerald-500/5 text-emerald-400">
            Confirmed
          </span>
        )}
      </div>
    </div>
  );
};

export default function App() {

  // Auth & Session State
  const [token, setToken] = useState(() => localStorage.getItem('saascheck_token') || '');
  const [orgId, setOrgId] = useState(() => localStorage.getItem('saascheck_org_id') || '');
  const [userRole, setUserRole] = useState(() => localStorage.getItem('saascheck_user_role') || 'admin');
  const [orgName, setOrgName] = useState(() => localStorage.getItem('saascheck_org_name') || '');
  const [newOrgName, setNewOrgName] = useState('');
  const [authView, setAuthView] = useState('landing'); // 'landing' | 'auth'

  // Navigation / Tabs State
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'pipelines' | 'calendar' | 'analytics' | 'loops' | 'settings' | 'help'
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [showSubModal, setShowSubModal] = useState(false);

  // Theme support
  const [theme, setTheme] = useState(() => localStorage.getItem('saascheck-theme') || 'light');

  // Connect Integration Form State
  const [provider, setProvider] = useState('openai');
  const [apiKey, setApiKey] = useState('');
  const [vercelTeamId, setVercelTeamId] = useState('');
  const [githubOrg, setGithubOrg] = useState('');
  const [twilioSid, setTwilioSid] = useState('');
  const [datadogApiKey, setDatadogApiKey] = useState('');
  const [datadogRegion, setDatadogRegion] = useState('us');
  const [integrationError, setIntegrationError] = useState('');
  const [integrationSuccess, setIntegrationSuccess] = useState('');

  // Data Listing State
  const [integrations, setIntegrations] = useState([]);
  const [usageRows, setUsageRows] = useState([]);
  const [infraRows, setInfraRows] = useState([]);
  const [manualRows, setManualRows] = useState([]);

  // Manual Spend Form State
  const [manualProvider, setManualProvider] = useState('glm');
  const [manualDateBucket, setManualDateBucket] = useState('');
  const [manualCost, setManualCost] = useState('');
  const [manualQuantity, setManualQuantity] = useState('');
  const [manualUnit, setManualUnit] = useState('tokens');
  const [manualDescription, setManualDescription] = useState('');
  const [manualError, setManualError] = useState('');
  const [manualSuccess, setManualSuccess] = useState('');

  // Polling State (Dates and status per integration ID)
  const [pollDates, setPollDates] = useState({ startDate: '', endDate: '' });
  const [pollStatus, setPollStatus] = useState({});

  // Synchronize theme attribute on load & change
  useEffect(() => {
    const root = window.document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('saascheck-theme', theme);
  }, [theme]);

  // Helper to handle unauthorized sessions
  const handleUnauthorized = () => {
    setToken('');
    localStorage.removeItem('saascheck_token');
  };

  // Fetch integrations and usage data when orgId/token changes
  useEffect(() => {
    if (token && orgId) {
      fetchIntegrations();
      fetchUsageData();
      fetchInfraData();
      fetchManualData();
    } else {
      setIntegrations([]);
      setUsageRows([]);
      setInfraRows([]);
      setManualRows([]);
    }
  }, [token, orgId]);

  // API Call: List Integrations
  const fetchIntegrations = async () => {
    try {
      const res = await fetch(`/api/integrations?org_id=${orgId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        if (res.status === 401) return handleUnauthorized();
        const errorText = await res.text();
        throw new Error(errorText || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setIntegrations(data);
    } catch (err) {
      console.error('Error listing integrations:', err.message);
    }
  };

  // API Call: View Synced Token Usage Data
  const fetchUsageData = async () => {
    try {
      const res = await fetch(`/api/usage?org_id=${orgId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        if (res.status === 401) return handleUnauthorized();
        const errorText = await res.text();
        throw new Error(errorText || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setUsageRows(data);
    } catch (err) {
      console.error('Error fetching usage:', err.message);
    }
  };

  // API Call: View Synced Infra Cost Data
  const fetchInfraData = async () => {
    try {
      const res = await fetch(`/api/infra-usage?org_id=${orgId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        if (res.status === 401) return handleUnauthorized();
        const errorText = await res.text();
        throw new Error(errorText || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setInfraRows(data);
    } catch (err) {
      console.error('Error fetching infra usage:', err.message);
    }
  };

  // API Call: View Manual Spend Data
  const fetchManualData = async () => {
    try {
      const res = await fetch(`/api/manual-spend?org_id=${orgId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        if (res.status === 401) return handleUnauthorized();
        const errorText = await res.text();
        throw new Error(errorText || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setManualRows(data);
    } catch (err) {
      console.error('Error fetching manual spend:', err.message);
    }
  };

  // API Call: Create Organization
  const handleCreateOrg = async (e) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;

    try {
      const res = await fetch('/api/orgs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name: newOrgName.trim() })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create organization');
      }

      setOrgId(data.id);
      setOrgName(data.name);
      localStorage.setItem('saascheck_org_id', data.id);
      localStorage.setItem('saascheck_org_name', data.name);
      setNewOrgName('');
      alert(`Organization "${data.name}" created and set as active.`);
    } catch (err) {
      alert(`Error creating organization: ${err.message}`);
    }
  };

  // API Call: Connect & Validate Integration Key
  const handleConnectIntegration = async (e) => {
    e.preventDefault();
    setIntegrationError('');
    setIntegrationSuccess('');

    if (!orgId) {
      setIntegrationError('Please select or create an organization first.');
      return;
    }

    const payload = {
      org_id: orgId,
      provider,
      api_key: apiKey
    };

    if (provider === 'vercel') {
      payload.vercel_team_id = vercelTeamId;
    } else if (provider === 'github') {
      payload.github_org = githubOrg;
    } else if (provider === 'twilio') {
      payload.twilio_sid = twilioSid;
    } else if (provider === 'datadog') {
      payload.datadog_api_key = datadogApiKey;
      payload.datadog_region = datadogRegion;
    }

    try {
      const res = await fetch('/api/integrations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status} error`);
      }

      setIntegrationSuccess(`Successfully connected ${provider} integration.`);
      setApiKey('');
      setVercelTeamId('');
      setGithubOrg('');
      setTwilioSid('');
      setDatadogApiKey('');
      fetchIntegrations();
    } catch (err) {
      setIntegrationError(err.message);
    }
  };

  // Submit Handler for ConnectServiceModal
  const handleConnectModalSubmit = async (providerId, formValues) => {
    if (!orgId) {
      throw new Error('Please select or create an organization first.');
    }

    const payload = {
      provider: providerId
    };

    if (providerId === 'openai' || providerId === 'anthropic' || providerId === 'mistral') {
      payload.api_key = formValues.adminKey;
    } else if (providerId === 'github') {
      payload.api_key = formValues.pat;
      payload.github_org = formValues.orgName;
    } else if (providerId === 'twilio') {
      payload.api_key = formValues.authToken;
      payload.twilio_sid = formValues.accountSid;
    } else if (providerId === 'datadog') {
      payload.api_key = formValues.appKey;
      payload.datadog_api_key = formValues.apiKey;
      payload.datadog_region = formValues.region || 'us';
    } else if (providerId === 'vercel') {
      payload.api_key = formValues.accessToken;
      payload.team_id = formValues.teamId;
    }

    const res = await fetch('/api/integrations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status} error`);
    }

    // Refresh integrations list
    fetchIntegrations();
  };

  // Submit Handler for LogSubscriptionModal
  const handleLogSubscriptionSubmit = async (toolId, formValues) => {
    if (!orgId) {
      throw new Error('Please select or create an organization first.');
    }

    const payload = {
      provider: formValues.name,
      date_bucket: formValues.startDate,
      cost_usd: parseFloat(formValues.price) || 0,
      quantity: 1,
      unit: formValues.billingCycle === 'yearly' ? 'year' : 'month',
      description: formValues.notes || ''
    };

    const res = await fetch('/api/manual-spend', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status} error`);
    }

    // Refresh manual spend logs list
    fetchManualData();
  };

  // API Call: Trigger Integration Poll
  const handleTriggerPoll = async (integrationId, providerName) => {
    setPollStatus(prev => ({
      ...prev,
      [integrationId]: { loading: true }
    }));

    let url = `/api/integrations/${integrationId}/poll`;
    const params = [];
    if (pollDates.startDate) params.push(`startDate=${pollDates.startDate}`);
    if (pollDates.endDate) params.push(`endDate=${pollDates.endDate}`);
    const queryString = params.join('&');
    if (queryString) url += `?${queryString}`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status} error`);
      }

      setPollStatus(prev => ({
        ...prev,
        [integrationId]: {
          loading: false,
          result: `Sync successful. Added ${data.recordsAdded || 0} usage records.`
        }
      }));

      fetchUsageData();
      fetchInfraData();
    } catch (err) {
      setPollStatus(prev => ({
        ...prev,
        [integrationId]: { loading: false, error: err.message }
      }));
    }
  };

  // API Call: Create Manual Spend Record
  const handleAddManualSpend = async (e) => {
    e.preventDefault();
    setManualError('');
    setManualSuccess('');

    if (!orgId) {
      setManualError('Please select or create an organization first.');
      return;
    }

    try {
      const res = await fetch('/api/manual-spend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          org_id: orgId,
          provider: manualProvider,
          date_bucket: manualDateBucket,
          cost_usd: parseFloat(manualCost),
          quantity: parseInt(manualQuantity) || 0,
          unit: manualUnit,
          description: manualDescription
        })
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status} error`);
      }

      setManualSuccess('Manual spend record logged successfully.');
      setManualCost('');
      setManualQuantity('');
      setManualDescription('');
      fetchManualData();
    } catch (err) {
      setManualError(err.message);
    }
  };

  // API Call: Delete Manual Spend Record
  const handleDeleteManualSpend = async (id) => {
    try {
      const res = await fetch(`/api/manual-spend/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      fetchManualData();
    } catch (err) {
      alert(`Error deleting record: ${err.message}`);
    }
  };

  const handleLogout = () => {
    setToken('');
    setOrgId('');
    setUserRole('admin');
    localStorage.removeItem('saascheck_token');
    localStorage.removeItem('saascheck_org_id');
    localStorage.removeItem('saascheck_user_role');
    setAuthView('landing');
  };

  if (!token) {
    if (authView === 'auth') {
      return (
        <AuthPage
          onEnterDashboard={(newOrgId, newToken, newRole = 'admin') => {
            setToken(newToken);
            setOrgId(newOrgId);
            setUserRole(newRole);
            localStorage.setItem('saascheck_token', newToken);
            localStorage.setItem('saascheck_org_id', newOrgId);
            localStorage.setItem('saascheck_user_role', newRole);
          }}
          onBackToLanding={() => setAuthView('landing')}
        />
      );
    }
    return (
      <Landing
        onEnterDashboard={() => setAuthView('auth')}
      />
    );
  }

  // If user role is developer, render Developer Portal
  if (userRole === 'developer') {
    return <DeveloperPortal token={token} onLogout={handleLogout} />;
  }

  // Admin Portal consolidated 5-item menu navigation (Dashboard, Team & Routes, Alerts, Integrations, Settings)
  const menuItems = [
    { id: 'overview', label: 'Dashboard', icon: Activity },
    { id: 'team', label: 'Team & Routes', icon: UserCheck },
    { id: 'alerts', label: 'Alerts', icon: ShieldAlert },
    { id: 'pipelines', label: 'Integrations', icon: Database, badge: integrations.length > 0 ? String(integrations.length) : null },
    { id: 'settings', label: 'Settings', icon: Settings }
  ];

  const generalItems = [
    { id: 'help', label: 'Help', icon: Info }
  ];

  // Common Sidebar renderer shared between desktop & mobile
  const SidebarContent = () => (
    <div className="flex flex-col h-full justify-between">
      <div className="space-y-6">

        {/* Smiley Face Logo */}
        <div className="flex items-center gap-2.5 px-2 py-1 select-none">
          <div className="relative w-8 h-8 rounded-full bg-primary flex items-center justify-center transition-all duration-300 hover:scale-110 cursor-pointer group shadow-lg shadow-primary/20">
            {/* Eyes */}
            <div className="absolute top-[30%] left-[25%] w-1.5 h-1.5 bg-primary-foreground rounded-full" />
            <div className="absolute top-[30%] right-[25%] w-1.5 h-1.5 bg-primary-foreground rounded-full" />
            {/* Smile */}
            <div className="absolute bottom-[20%] w-4 h-2 border-b-2 border-primary-foreground rounded-b-full" />
          </div>
          <span className="text-lg font-bold text-foreground">SaaSCheck</span>
        </div>

        {/* Menu Section */}
        <div className="space-y-1">
          <div className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground px-2.5 pb-2">
            Menu
          </div>
          {menuItems.map((item) => {
            const IconComponent = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 cursor-pointer group ${isActive
                    ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground hover:translate-x-1'
                  }`}
              >
                <IconComponent className={`w-4 h-4 transition-transform duration-300 ${isActive ? '' : 'group-hover:scale-110'}`} />
                <span>{item.label}</span>
                {item.badge && (
                  <span className="ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary text-primary-foreground animate-pulse">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* General Section */}
        <div className="space-y-1">
          <div className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground px-2.5 pb-2">
            General
          </div>
          {generalItems.map((item) => {
            const IconComponent = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 cursor-pointer group ${isActive
                    ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground hover:translate-x-1'
                  }`}
              >
                <IconComponent className={`w-4 h-4 transition-transform duration-300 ${isActive ? '' : 'group-hover:scale-110'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

      </div>

      {/* Logout Action */}
      <button
        onClick={handleLogout}
        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-destructive hover:bg-destructive/10 transition-all duration-300 cursor-pointer group"
      >
        <LogOut className="w-4 h-4 transition-transform duration-300 group-hover:scale-110" />
        <span>Logout</span>
      </button>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground relative">

      {/* Desktop Sidebar Layout */}
      <aside className="hidden lg:block fixed top-0 bottom-0 left-0 w-64 bg-card border-r border-border p-4 overflow-y-auto">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer Slide Navigation Overlay */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity duration-300"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative w-64 max-w-xs h-full bg-card border-r border-border p-4 flex flex-col justify-between animate-fade-in z-50">
            <button
              onClick={() => setMobileSidebarOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-all duration-200"
            >
              <X className="w-5 h-5" />
            </button>
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:ml-64 flex flex-col min-w-0">

        {/* Sticky Top Header Area */}
        <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-md border-b border-border px-4 md:px-6 py-4 flex flex-col gap-4 animate-slide-in-up">
          <div className="flex items-center justify-between gap-4">

            {/* Left side: Hamburger nav trigger + Search */}
            <div className="flex items-center gap-3 flex-1 max-w-md">
              <button
                onClick={() => setMobileSidebarOpen(true)}
                className="lg:hidden p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-all duration-200"
              >
                <Menu className="w-5 h-5" />
              </button>

              {/* Search bar */}
              <div className="relative w-full group">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground group-focus-within:text-primary transition-colors duration-200" />
                <input
                  type="text"
                  placeholder="Search resources..."
                  className="w-full h-9 pl-9 pr-12 rounded-lg border border-border bg-card text-xs text-foreground focus:outline-none focus:border-primary focus:shadow-lg focus:shadow-primary/10 transition-all"
                />
                <kbd className="hidden sm:inline-block absolute right-3 top-2.5 px-1.5 py-0.5 rounded border border-border bg-muted text-[9px] font-mono text-muted-foreground pointer-events-none select-none leading-none">
                  ⌘F
                </kbd>
              </div>
            </div>

            {/* Right side: Mail, Bell Notification Icons, Theme toggle + Profile info */}
            <div className="flex items-center gap-3">

              {/* Mail Icon */}
              <button className="p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-transform duration-200 hover:scale-110">
                <Mail className="w-4.5 h-4.5" />
              </button>

              {/* Bell Icon with pulsing dot */}
              <div className="relative">
                <button className="p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-transform duration-200 hover:scale-110">
                  <Bell className="w-4.5 h-4.5" />
                </button>
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-destructive animate-pulse-ring" />
              </div>

              {/* Theme Toggle Button */}
              <button
                onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
                className="p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-all duration-200"
                title="Toggle Theme"
              >
                {theme === 'light' ? (
                  <svg className="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24">
                    <path d="M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9 9-4.03 9-9c0-.46-.04-.92-.1-1.36-.98 1.37-2.58 2.26-4.4 2.26-3.03 0-5.5-2.47-5.5-5.5 0-1.82.89-3.42 2.26-4.4-.44-.06-.9-.1-1.36-.1z" />
                  </svg>
                ) : (
                  <svg className="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24">
                    <path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zm0-2c.55 0 1-.45 1-1V3c0-.55-.45-1-1-1s-1 .45-1 1v1c0 .55.45 1 1 1zm0 14c-.55 0-1 .45-1 1v1c0 .55.45 1 1 1s1-.45 1-1v-1c0-.55-.45-1-1-1zm7.07-12.07c-.39-.39-1.02-.39-1.41 0l-.7.7c-.39.39-.39 1.02 0 1.41s1.02.39 1.41 0l.7-.7c.39-.38.39-1.02 0-1.41zm-12.02 12c-.39-.39-1.02-.39-1.41 0l-.7.7c-.39.39-.39 1.02 0 1.41s1.02.39 1.41 0l.7-.7c.39-.38.39-1.02 0-1.41zM20 11h-1c-.55 0-1 .45-1 1s.45 1 1 1h1c.55 0 1-.45 1-1s-.45-1-1-1zM6 11H5c-.55 0-1 .45-1 1s.45 1 1 1h1c.55 0 1-.45 1-1s-.45-1-1-1zm11.07 5.07c-.39-.39-1.02-.39-1.41 0l-.7.7c-.39.39-.39 1.02 0 1.41s1.02.39 1.41 0l.7-.7c.39-.39.39-1.03 0-1.42zm-12.02-12c-.39-.39-1.02-.39-1.41 0l-.7.7c-.39.39-.39 1.02 0 1.41s1.02.39 1.41 0l.7-.7c.39-.39.39-1.03 0-1.42z" />
                  </svg>
                )}
              </button>

              {/* Vertical divider */}
              <div className="h-6 w-px bg-border" />

              {/* User Profile Info */}
              <div className="flex items-center gap-2.5 group cursor-pointer">
                <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center font-bold text-xs text-primary transition-all duration-300 group-hover:scale-105 ring-2 ring-primary/20 group-hover:ring-primary/40">
                  JS
                </div>
                <div className="hidden sm:flex flex-col text-left">
                  <span className="text-xs font-bold text-foreground">Jessin Sam</span>
                  <span className="text-[9px] text-muted-foreground">jessin@gmail.com</span>
                </div>
              </div>

            </div>

          </div>

          {/* Subheader Title & Descriptions */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2">
            <div>
              <h2 className="text-xl md:text-2xl font-extrabold tracking-tight capitalize text-foreground">
                {activeTab === 'overview' && 'SaaSCheck Cost Overview'}
                {activeTab === 'team' && 'Team Cost Governance'}
                {activeTab === 'alerts' && 'Governance & Cost Alerts'}
                {activeTab === 'pipelines' && 'Cost Pipelines Manager'}
                {activeTab === 'calendar' && 'Task & Schedule Calendar'}
                {activeTab === 'analytics' && 'Detailed Cost Analytics'}
                {activeTab === 'loops' && 'Governance & Stuck Loops'}
                {activeTab === 'settings' && 'Workspace Settings'}
                {activeTab === 'help' && 'SaaSCheck Support Help'}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {activeTab === 'overview' && 'AI spend visibility + efficiency for small agency/startup teams.'}
                {activeTab === 'team' && 'Manage developer proxy keys, track API usage, and analyze cost waste summaries.'}
                {activeTab === 'alerts' && 'Monitor infinite loops, configure budget thresholds, and manage savings policies.'}
                {activeTab === 'pipelines' && 'Manage API integrations and manual spend streams.'}
                {activeTab === 'calendar' && 'Track synchronization polling times and scheduled thresholds.'}
                {activeTab === 'analytics' && 'Deep-dive analysis of token counts, projects, and vendor billing.'}
                {activeTab === 'loops' && 'Review AI cost optimization logs and stuck loop mitigation metrics.'}
                {activeTab === 'settings' && 'Configure workspace parameters, API security and encryption keys.'}
                {activeTab === 'help' && 'Browse API references, view documentation, or contact support engineering.'}
              </p>
            </div>

            {/* Header Actions Slot */}
            <div className="flex items-center gap-2">
              {activeTab === 'pipelines' && (
                <button
                  onClick={() => setShowConnectModal(true)}
                  className="h-9 px-4 rounded-full bg-primary hover:shadow-lg hover:shadow-primary/30 text-white text-xs font-semibold flex items-center gap-1.5 transition-all duration-300 hover:scale-105 cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Add Pipeline</span>
                </button>
              )}

              {activeTab === 'overview' && (
                <button
                  onClick={() => setShowSubModal(true)}
                  className="h-9 px-4 rounded-full border border-border text-foreground hover:bg-secondary text-xs font-semibold flex items-center gap-1.5 transition-all duration-300 hover:scale-105 cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Log Spend</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main content grid containers */}
        <main className="flex-grow p-4 md:p-6 space-y-6">

          {/* Overview Dashboard Widgets */}
          {activeTab === 'overview' && <Dashboard token={token} />}

          {/* Team Settings and Developer Key Usage directory */}
          {activeTab === 'team' && <TeamTab token={token} />}

          {/* Governance alerts and Budget settings */}
          {activeTab === 'alerts' && <AlertsTab token={token} />}

          {/* Connected Integrations & Manual Spend Forms */}
          {activeTab === 'pipelines' && (
            <div className="space-y-6">

              {/* Connected Integrations table */}
              <div className="bg-card border border-border rounded-lg p-5 shadow-lg animate-slide-in-up">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-sm font-bold text-foreground">Connected Integrations</h3>

                  {/* Optional Polling Dates */}
                  <div className="flex items-center gap-2 bg-secondary border border-border px-2.5 py-1 rounded-lg text-[10px]">
                    <span className="text-muted-foreground font-bold">Start:</span>
                    <input
                      type="date"
                      value={pollDates.startDate}
                      onChange={(e) => setPollDates(prev => ({ ...prev, startDate: e.target.value }))}
                      className="bg-transparent border-none outline-none text-foreground w-20 text-[10px]"
                    />
                    <span className="text-muted-foreground font-bold">End:</span>
                    <input
                      type="date"
                      value={pollDates.endDate}
                      onChange={(e) => setPollDates(prev => ({ ...prev, endDate: e.target.value }))}
                      className="bg-transparent border-none outline-none text-foreground w-20 text-[10px]"
                    />
                  </div>
                </div>

                {integrations.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">No pipelines synced to this workspace.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                          <th className="py-2.5 px-3">Pipeline ID</th>
                          <th className="py-2.5 px-3">Provider</th>
                          <th className="py-2.5 px-3">Created</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {integrations.map((item) => {
                          const status = pollStatus[item.id] || {};
                          return (
                            <tr key={item.id} className="border-b border-border hover:bg-secondary transition-all">
                              <td className="py-3 px-3 font-mono text-[11px] text-muted-foreground truncate max-w-[120px]">{item.id}</td>
                              <td className="py-3 px-3">
                                <span className="font-semibold text-foreground mr-2">{item.provider}</span>
                                {PROVIDER_TAGS[item.provider] && (
                                  <span className={`text-[8px] px-1.5 py-0.2 rounded border font-extrabold ${PROVIDER_TAGS[item.provider].color}`}>
                                    {PROVIDER_TAGS[item.provider].label}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-muted-foreground">{new Date(item.created_at).toLocaleDateString()}</td>
                              <td className="py-3 px-3 text-right">
                                <button
                                  onClick={() => handleTriggerPoll(item.id, item.provider)}
                                  disabled={status.loading}
                                  className="bg-secondary border border-border text-foreground text-xs px-2.5 py-1 rounded hover:bg-primary hover:text-white transition-all font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  {status.loading ? (
                                    <>
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      <span>Syncing...</span>
                                    </>
                                  ) : (
                                    <span>Trigger Poll</span>
                                  )}
                                </button>
                                {status.result && <div className="text-[9px] text-emerald-400 mt-1">{status.result}</div>}
                                {status.error && <div className="text-[9px] text-rose-500 mt-1 max-w-[200px] ml-auto">{status.error}</div>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Token usage table */}
              <div className="bg-card border border-border rounded-lg p-5 shadow-lg animate-slide-in-up">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-sm font-bold text-foreground">LLM Token Usage Logs (provider_usage)</h3>
                  <button
                    onClick={fetchUsageData}
                    className="text-[10px] font-semibold text-muted-foreground hover:text-foreground bg-secondary px-2.5 py-1 rounded-lg border border-border transition-all cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>

                {usageRows.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">No token logs synchronized.</p>
                ) : (
                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px] sticky top-0 bg-card z-10">
                          <th className="py-2.5 px-3">Provider</th>
                          <th className="py-2.5 px-3">Model</th>
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3 text-right">Input</th>
                          <th className="py-2.5 px-3 text-right">Output</th>
                          <th className="py-2.5 px-3 text-right">Cost (USD)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {usageRows.map((row) => (
                          <tr key={row.id} className="border-b border-border hover:bg-secondary transition-all">
                            <td className="py-3 px-3">
                              <span className="font-semibold text-foreground mr-1.5">{row.provider}</span>
                              {PROVIDER_TAGS[row.provider] && (
                                <span className={`text-[7px] px-1 py-0.2 rounded border font-extrabold ${PROVIDER_TAGS[row.provider].color}`}>
                                  {PROVIDER_TAGS[row.provider].label}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-semibold text-foreground text-[11px]">{row.model}</td>
                            <td className="py-3 px-3 text-muted-foreground text-[11px]">{row.date_bucket}</td>
                            <td className="py-3 px-3 text-right font-mono text-[11px] text-muted-foreground">{Number(row.input_tokens).toLocaleString()}</td>
                            <td className="py-3 px-3 text-right font-mono text-[11px] text-muted-foreground">{Number(row.output_tokens).toLocaleString()}</td>
                            <td className="py-3 px-3">{renderCostCell(row.cost_usd, row.provider, false, row.cost_is_estimated)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Cloud Infrastructure table */}
              <div className="bg-card border border-border rounded-lg p-5 shadow-lg animate-slide-in-up">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-sm font-bold text-foreground">Cloud Infrastructure Logs (infra_usage)</h3>
                  <button
                    onClick={fetchInfraData}
                    className="text-[10px] font-semibold text-muted-foreground hover:text-foreground bg-secondary px-2.5 py-1 rounded-lg border border-border transition-all cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>

                {infraRows.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">No infra logs synchronized.</p>
                ) : (
                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px] sticky top-0 bg-card z-10">
                          <th className="py-2.5 px-3">Provider</th>
                          <th className="py-2.5 px-3">SKU / Service</th>
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3 text-right">Quantity</th>
                          <th className="py-2.5 px-3">Unit</th>
                          <th className="py-2.5 px-3 text-right">Billed Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {infraRows.map((row) => (
                          <tr key={row.id} className="border-b border-border hover:bg-secondary transition-all">
                            <td className="py-3 px-3">
                              <span className="font-semibold text-foreground mr-1.5">{row.provider}</span>
                              {PROVIDER_TAGS[row.provider] && (
                                <span className={`text-[7px] px-1 py-0.2 rounded border font-extrabold ${PROVIDER_TAGS[row.provider].color}`}>
                                  {PROVIDER_TAGS[row.provider].label}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-semibold text-foreground text-[11px]">{row.resource_or_sku}</td>
                            <td className="py-3 px-3 text-muted-foreground text-[11px]">{row.date_bucket}</td>
                            <td className="py-3 px-3 text-right font-mono text-[11px] text-muted-foreground">{Number(row.quantity).toLocaleString()}</td>
                            <td className="py-3 px-3 text-muted-foreground text-[11px]">{row.unit}</td>
                            <td className="py-3 px-3">{renderCostCell(row.cost_usd, row.provider, false, row.cost_is_estimated)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Manual Spend table */}
              <div className="bg-card border border-border rounded-lg p-5 shadow-lg animate-slide-in-up">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-sm font-bold text-foreground">Manual Spend Logs (manual_spend)</h3>
                  <button
                    onClick={fetchManualData}
                    className="text-[10px] font-semibold text-muted-foreground hover:text-foreground bg-secondary px-2.5 py-1 rounded-lg border border-border transition-all cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>

                {manualRows.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">No manual spend logs entered.</p>
                ) : (
                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground uppercase tracking-wider font-bold text-[10px]">
                          <th className="py-2.5 px-3">Provider</th>
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3 text-right">Cost (USD)</th>
                          <th className="py-2.5 px-3 text-right">Quantity</th>
                          <th className="py-2.5 px-3">Unit</th>
                          <th className="py-2.5 px-3">Description</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {manualRows.map((row) => (
                          <tr key={row.id} className="border-b border-border hover:bg-secondary transition-all">
                            <td className="py-3 px-3">
                              <span className="font-semibold text-foreground mr-1.5">{row.provider}</span>
                              {PROVIDER_TAGS[row.provider] && (
                                <span className={`text-[7px] px-1 py-0.2 rounded border font-extrabold ${PROVIDER_TAGS[row.provider].color}`}>
                                  {PROVIDER_TAGS[row.provider].label}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-muted-foreground text-[11px]">{row.date_bucket}</td>
                            <td className="py-3 px-3">{renderCostCell(row.cost_usd, row.provider, true)}</td>
                            <td className="py-3 px-3 text-right font-mono text-[11px] text-muted-foreground">{Number(row.quantity).toLocaleString()}</td>
                            <td className="py-3 px-3 text-muted-foreground text-[11px]">{row.unit}</td>
                            <td className="py-3 px-3 text-foreground text-[11px] truncate max-w-[120px]">{row.description || 'N/A'}</td>
                            <td className="py-3 px-3 text-right">
                              <button
                                onClick={() => handleDeleteManualSpend(row.id)}
                                className="text-destructive hover:bg-destructive/10 p-1.5 rounded transition-all cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Other tab placeholders */}
          {activeTab === 'calendar' && (
            <div className="p-6 rounded-lg bg-card border border-border shadow-lg animate-slide-in-up">
              <h3 className="text-base font-bold text-foreground mb-2">Polling Schedule & Calendars</h3>
              <p className="text-xs text-muted-foreground">Threshold monitoring scheduled calendar view details.</p>
              <div className="h-64 mt-4 border border-dashed border-border rounded-lg flex items-center justify-center text-xs text-muted-foreground">
                Calendar visual logs display is currently a mock placeholder.
              </div>
            </div>
          )}

          {activeTab === 'analytics' && (
            <div className="p-6 rounded-lg bg-card border border-border shadow-lg animate-slide-in-up">
              <h3 className="text-base font-bold text-foreground mb-2">Deep Cost Analytics Report</h3>
              <p className="text-xs text-muted-foreground">Analyze infrastructure and API spending details with advanced filtering.</p>
              <div className="h-64 mt-4 border border-dashed border-border rounded-lg flex items-center justify-center text-xs text-muted-foreground">
                Advanced filtration logs display is currently a mock placeholder.
              </div>
            </div>
          )}

          {activeTab === 'loops' && (
            <div className="p-6 rounded-lg bg-card border border-border shadow-lg animate-slide-in-up">
              <h3 className="text-base font-bold text-foreground mb-2">Cost Waste Loops Mitigation</h3>
              <p className="text-xs text-muted-foreground">Inspect detected infinite API cost loop incidents and action resolution states.</p>
              <div className="h-64 mt-4 border border-dashed border-border rounded-lg flex items-center justify-center text-xs text-muted-foreground">
                Live cost mitigation logs display is currently a mock placeholder.
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-6 rounded-lg bg-card border border-border shadow-lg animate-slide-in-up">
                <h3 className="text-base font-bold text-foreground mb-2">Workspace & Organization Settings</h3>
                <p className="text-xs text-muted-foreground mb-4">Create a new organization workspace to isolate your pipeline resources.</p>
                <form onSubmit={handleCreateOrg} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">Organization Name:</label>
                    <input
                      type="text"
                      placeholder="Enter new workspace name"
                      value={newOrgName}
                      onChange={(e) => setNewOrgName(e.target.value)}
                      className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full h-10 rounded-lg bg-primary text-white font-semibold text-xs cursor-pointer hover:shadow-lg transition-all"
                  >
                    Create Organization Workspace
                  </button>
                </form>
              </div>

              <div className="p-6 rounded-lg bg-card border border-border shadow-lg animate-slide-in-up">
                <h3 className="text-base font-bold text-foreground mb-2">Threshold Controls</h3>
                <p className="text-xs text-muted-foreground">Configure budget alerts, daily spending limits, and email notification parameters.</p>
                <div className="h-40 mt-4 border border-dashed border-border rounded-lg flex items-center justify-center text-xs text-muted-foreground">
                  Budget settings visual display is currently a mock placeholder.
                </div>
              </div>
            </div>
          )}

          {activeTab === 'help' && (
            <div className="p-6 rounded-lg bg-card border border-border shadow-lg animate-slide-in-up">
              <h3 className="text-base font-bold text-foreground mb-2">Help Center & API References</h3>
              <p className="text-xs text-muted-foreground">Read optimization guides, view credentials management guidelines, or contact engineering support.</p>
              <div className="h-64 mt-4 border border-dashed border-border rounded-lg flex items-center justify-center text-xs text-muted-foreground">
                API references and support chat display is currently a mock placeholder.
              </div>
            </div>
          )}

        </main>
      </div>

      <ConnectServiceModal
        open={showConnectModal}
        onClose={() => setShowConnectModal(false)}
        onSubmit={handleConnectModalSubmit}
      />
      <LogSubscriptionModal
        open={showSubModal}
        onClose={() => setShowSubModal(false)}
        onSubmit={handleLogSubscriptionSubmit}
      />

    </div>
  );
}
