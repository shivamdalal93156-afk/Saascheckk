import React, { useState, useEffect, useRef } from 'react';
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
  ShieldCheck,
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
import ServicesTab from './ServicesTab.jsx';
import ApiUsageTab from './ApiUsageTab.jsx';
import BudgetAlertsTab from './BudgetAlertsTab.jsx';
import IntegrationsTab from './IntegrationsTab.jsx';
import TeamMembersTab from './TeamMembersTab.jsx';
import EvalHarnessTab from './EvalHarnessTab.jsx';
import Documentation from './Documentation.jsx';
import PrivacyPolicy from './PrivacyPolicy.jsx';
import TermsOfService from './TermsOfService.jsx';
import { supabase } from './supabaseClient.js';
import { prefetchData, invalidateClientCache } from './utils/cache.js';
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
  const [authView, setAuthView] = useState(() => {
    const hash = window.location.hash;
    const path = window.location.pathname;
    if (hash.startsWith('#/auth') || path.startsWith('/auth')) {
      return 'auth';
    }
    if (hash.startsWith('#/docs') || path.startsWith('/docs') || hash.startsWith('#docs')) {
      return 'docs';
    }
    if (hash.startsWith('#/privacy') || path.startsWith('/privacy') || hash.startsWith('#privacy')) {
      return 'privacy';
    }
    if (hash.startsWith('#/terms') || path.startsWith('/terms') || hash.startsWith('#terms')) {
      return 'terms';
    }
    return 'landing';
  });
  const [authExchangeLoading, setAuthExchangeLoading] = useState(() => window.location.pathname === '/auth/callback' || window.location.hash.includes('access_token'));

  // Synchronize browser history for Landing <-> Auth <-> Docs <-> Privacy <-> Terms navigation
  useEffect(() => {
    const hash = window.location.hash;
    const path = window.location.pathname;
    const isAuthPath = hash.startsWith('#/auth') || path.startsWith('/auth');
    const isDocsPath = hash.startsWith('#/docs') || path.startsWith('/docs') || hash.startsWith('#docs');
    const isPrivacyPath = hash.startsWith('#/privacy') || path.startsWith('/privacy') || hash.startsWith('#privacy');
    const isTermsPath = hash.startsWith('#/terms') || path.startsWith('/terms') || hash.startsWith('#terms');

    if (!window.history.state) {
      if (isAuthPath) {
        window.history.replaceState({ view: 'auth', step: 1 }, '', '#/auth');
      } else if (isDocsPath) {
        window.history.replaceState({ view: 'docs' }, '', '#/docs');
      } else if (isPrivacyPath) {
        window.history.replaceState({ view: 'privacy' }, '', '#/privacy');
      } else if (isTermsPath) {
        window.history.replaceState({ view: 'terms' }, '', '#/terms');
      } else {
        window.history.replaceState({ view: 'landing' }, '', '/');
      }
    }

    const handlePopState = (e) => {
      const h = window.location.hash;
      const p = window.location.pathname;
      if (e.state?.view) {
        setAuthView(e.state.view);
      } else if (h.startsWith('#/auth') || p.startsWith('/auth')) {
        setAuthView('auth');
      } else if (h.startsWith('#/docs') || p.startsWith('/docs') || h.startsWith('#docs')) {
        setAuthView('docs');
      } else if (h.startsWith('#/privacy') || p.startsWith('/privacy') || h.startsWith('#privacy')) {
        setAuthView('privacy');
      } else if (h.startsWith('#/terms') || p.startsWith('/terms') || h.startsWith('#terms')) {
        setAuthView('terms');
      } else {
        setAuthView('landing');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateToAuth = () => {
    window.history.pushState({ view: 'auth', step: 1 }, '', '#/auth');
    setAuthView('auth');
  };

  const navigateToDocs = () => {
    window.history.pushState({ view: 'docs' }, '', '#/docs');
    setAuthView('docs');
  };

  const navigateToPrivacy = () => {
    window.history.pushState({ view: 'privacy' }, '', '#/privacy');
    setAuthView('privacy');
  };

  const navigateToTerms = () => {
    window.history.pushState({ view: 'terms' }, '', '#/terms');
    setAuthView('terms');
  };

  const navigateToLanding = () => {
    if (window.history.state?.view === 'auth' || window.history.state?.view === 'docs' || window.history.state?.view === 'privacy' || window.history.state?.view === 'terms') {
      window.history.back();
    } else {
      window.history.pushState({ view: 'landing' }, '', '/');
      setAuthView('landing');
    }
  };

  // Navigation / Tabs State
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'pipelines' | 'calendar' | 'analytics' | 'loops' | 'settings' | 'help'
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [showSubModal, setShowSubModal] = useState(false);
  const [dashboardRefreshKey, setDashboardRefreshKey] = useState(0);

  // Global Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Theme support
  const [theme, setTheme] = useState(() => localStorage.getItem('saascheck-theme') || 'dark');

  // Shortcut key listener for Search (Ctrl+F / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        setIsSearchOpen(true);
        const searchInput = document.getElementById('global-search-input');
        if (searchInput) searchInput.focus();
      } else if (e.key === 'Escape') {
        setIsSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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

  // Organization details & Current user profile state
  const [currentUser, setCurrentUser] = useState(null);
  const [orgDetails, setOrgDetails] = useState(null);
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [convertOrgName, setConvertOrgName] = useState('');
  const [convertLoading, setConvertLoading] = useState(false);
  const [convertError, setConvertError] = useState('');

  // Parse URL search parameters on mount
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const inviteToken = searchParams.get('invite_token');
    const intent = searchParams.get('intent');

    if (inviteToken) {
      sessionStorage.setItem('saascheck_invite_token', inviteToken);
      sessionStorage.setItem('saascheck_oauth_intent', 'developer');
      setAuthView('auth');
    } else if (intent) {
      sessionStorage.setItem('saascheck_oauth_intent', intent);
    }
  }, []);

  useEffect(() => {
    if (token) {
      // Background prefetch for admin dashboard data (only for admin roles)
      if (userRole !== 'developer') {
        prefetchData('/api/dashboard/rollup?timeframe=week', token);
        prefetchData('/api/teams/spend-summary', token);
        prefetchData('/api/organization/weekly-insights', token);
      }

      fetch('/api/auth/me', {
        headers: { 'Authorization': `Bearer ${token}` }
      })
        .then(res => res.json())
        .then(data => {
          if (data.userId) {
            setCurrentUser(data);
            setOrgDetails({ id: data.orgId, name: data.orgName, account_type: data.accountType });
          }
        })
        .catch(err => console.error(err));
    }
  }, [token, userRole]);

  const handleConvertOrgSubmit = async (e) => {
    e.preventDefault();
    if (!convertOrgName.trim()) return;
    setConvertError('');
    setConvertLoading(true);

    try {
      const res = await fetch('/api/organization/convert', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name: convertOrgName.trim() })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to convert organization.');

      setOrgDetails(data);
      setShowConvertModal(false);
      setConvertOrgName('');
      alert('Workspace successfully converted to an Organisation!');
    } catch (err) {
      setConvertError(err.message);
    } finally {
      setConvertLoading(false);
    }
  };

  // Notification & Profile Dropdown states
  const [notifications, setNotifications] = useState([]);
  const [showNotificationDropdown, setShowNotificationDropdown] = useState(false);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [editName, setEditName] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState('');

  const profileDropdownTimeoutRef = useRef(null);
  const profileDropdownRef = useRef(null);
  const notificationDropdownRef = useRef(null);

  const handleProfileMouseEnter = () => {
    if (profileDropdownTimeoutRef.current) {
      clearTimeout(profileDropdownTimeoutRef.current);
      profileDropdownTimeoutRef.current = null;
    }
    setShowProfileDropdown(true);
    setShowNotificationDropdown(false);
  };

  const handleProfileMouseLeave = () => {
    if (profileDropdownTimeoutRef.current) {
      clearTimeout(profileDropdownTimeoutRef.current);
    }
    // Keep profile dropdown visible for 3 seconds after mouse leaves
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
    setShowNotificationDropdown(false);
  };

  // Close dropdowns on outside click and cleanup timer
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(event.target)) {
        if (profileDropdownTimeoutRef.current) {
          clearTimeout(profileDropdownTimeoutRef.current);
          profileDropdownTimeoutRef.current = null;
        }
        setShowProfileDropdown(false);
      }
      if (notificationDropdownRef.current && !notificationDropdownRef.current.contains(event.target)) {
        setShowNotificationDropdown(false);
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

  // Fetch notifications
  const fetchNotifications = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/alerts/notifications', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
      }
    } catch (err) {
      console.error('Error fetching notifications:', err);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 60000); // refresh every 60s
    return () => clearInterval(interval);
  }, [token]);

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

      // Update local currentUser state
      setCurrentUser(prev => prev ? { ...prev, name: data.name, initials: data.initials } : null);
      setShowEditProfileModal(false);
      setShowProfileDropdown(false);
      setEditName('');
    } catch (err) {
      setEditError(err.message);
    } finally {
      setEditLoading(false);
    }
  };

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

  // Handle Google OAuth Callback on page mount
  useEffect(() => {
    const handleOAuthCallback = async () => {
      if (window.location.pathname === '/auth/callback' || window.location.hash.includes('access_token')) {
        try {
          const { data: { session }, error } = await supabase.auth.getSession();
          if (error || !session?.access_token) {
            throw new Error(error?.message || 'Google OAuth authentication failed.');
          }

          const searchParams = new URLSearchParams(window.location.search);
          const inviteToken = searchParams.get('invite_token') || sessionStorage.getItem('saascheck_invite_token') || '';
          if (inviteToken) sessionStorage.removeItem('saascheck_invite_token');

          const intent = searchParams.get('intent') || sessionStorage.getItem('saascheck_oauth_intent') || 'organisation';
          if (sessionStorage.getItem('saascheck_oauth_intent')) sessionStorage.removeItem('saascheck_oauth_intent');

          // Send access_token & optional invite_token/intent to backend POST /api/auth/oauth/callback for server-side verification
          const res = await fetch('/api/auth/oauth/callback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              access_token: session.access_token,
              invite_token: inviteToken,
              intent
            })
          });

          const authData = await res.json();
          if (!res.ok) throw new Error(authData.error || 'OAuth token exchange failed');

          // Save session & enter dashboard
          localStorage.setItem('saascheck_token', authData.token);
          localStorage.setItem('saascheck_org_id', authData.orgId);
          localStorage.setItem('saascheck_user_role', authData.role);

          setToken(authData.token);
          setOrgId(authData.orgId);
          setUserRole(authData.role);

          // Clean URL
          window.history.replaceState({}, document.title, '/');
          setAuthExchangeLoading(false);
        } catch (err) {
          console.error('[OAuth Callback Exception]:', err.message);
          window.history.replaceState({}, document.title, '/');
          setAuthExchangeLoading(false);
        }
      }
    };

    handleOAuthCallback();
  }, []);

  // Helper to handle unauthorized sessions
  const handleUnauthorized = () => {
    setToken('');
    localStorage.removeItem('saascheck_token');
  };

  // Fetch integrations and usage data when orgId/token changes (Admin roles only)
  useEffect(() => {
    if (token && orgId && userRole !== 'developer') {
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
  }, [token, orgId, userRole]);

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
      invalidateClientCache('/api/services/summary');
      invalidateClientCache('/api/dashboard/rollup');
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
    invalidateClientCache();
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
      description: formValues.notes || '',
      assignee_type: formValues.assignee_type,
      assignee_id: formValues.assignee_id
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

    // Refresh manual spend logs list and trigger live Dashboard cards re-fetch
    invalidateClientCache();
    await Promise.all([
      fetchManualData(),
      fetchIntegrations()
    ]);
    setDashboardRefreshKey(prev => prev + 1);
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

      invalidateClientCache();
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

      invalidateClientCache();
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
      invalidateClientCache();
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

  if (authExchangeLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center gap-4 text-slate-100 font-sans">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
        <div className="space-y-1 text-center">
          <h2 className="text-sm font-semibold tracking-wide text-foreground">Completing authentication...</h2>
          <p className="text-xs text-muted-foreground animate-pulse">Securing your session credentials</p>
        </div>
      </div>
    );
  }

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
            window.history.replaceState({ view: 'dashboard' }, '', '/');
          }}
          onBackToLanding={navigateToLanding}
        />
      );
    }
    if (authView === 'docs') {
      return (
        <Documentation
          onBack={navigateToLanding}
          onEnterDashboard={navigateToAuth}
        />
      );
    }
    if (authView === 'privacy') {
      return (
        <PrivacyPolicy
          onBack={navigateToLanding}
          onEnterDashboard={navigateToAuth}
        />
      );
    }
    if (authView === 'terms') {
      return (
        <TermsOfService
          onBack={navigateToLanding}
          onEnterDashboard={navigateToAuth}
        />
      );
    }
    return (
      <Landing
        onEnterDashboard={navigateToAuth}
        onOpenDocs={navigateToDocs}
        onOpenPrivacy={navigateToPrivacy}
        onOpenTerms={navigateToTerms}
      />
    );
  }

  // If user role is developer, render Developer Portal
  if (userRole === 'developer') {
    return <DeveloperPortal token={token} onLogout={handleLogout} theme={theme} setTheme={setTheme} />;
  }

  // Admin Portal consolidated 5-item menu navigation (Dashboard, Team & Routes, Alerts, Integrations, Settings)
  const menuItems = [
    { id: 'overview', label: 'Dashboard', icon: Activity },
    { id: 'services', label: 'Services', icon: Layers },
    { id: 'api_usage', label: 'API Usage', icon: Database },
    { id: 'budget_alerts', label: 'Budget & Alerts', icon: ShieldAlert },
    { id: 'pipelines', label: 'Integrations', icon: HardDrive, badge: integrations.length > 0 ? String(integrations.length) : null },
    { id: 'team', label: 'Team / Members', icon: UserCheck }
  ];

  const isPlatformSuperAdmin = (currentUser?.email || '').toLowerCase() === 'shivamdalal93156@gmail.com';

  const generalItems = [
    ...(isPlatformSuperAdmin ? [{ id: 'eval_harness', label: 'Eval Harness', icon: ShieldCheck }] : []),
    { id: 'help', label: 'Help', icon: Info }
  ];

  // Common Sidebar renderer shared between desktop & mobile
  const SidebarContent = ({ isMobile }) => {
    const [hoveredIndex, setHoveredIndex] = useState(null);
    const isCollapsed = !isMobile && desktopSidebarCollapsed;

    const allItems = [
      ...menuItems.map(item => ({ ...item, onClick: () => { setActiveTab(item.id); setMobileSidebarOpen(false); } })),
      ...generalItems.map(item => ({ ...item, onClick: () => { setActiveTab(item.id); setMobileSidebarOpen(false); } })),
      { id: 'logout', label: 'Logout', icon: LogOut, onClick: handleLogout }
    ];

    if (isCollapsed) {
      return (
        <div className="flex flex-col h-full items-center space-y-6 animate-fade-in">
          {/* SaaSCheck Logo - Mini */}
          <div className="w-10 h-10 overflow-hidden rounded-xl flex items-center justify-center bg-transparent border border-border/40 shadow-sm shrink-0 mb-4 transition-all duration-300 hover:scale-110 cursor-pointer">
            <img src="/logo.png?v=2" alt="Logo" className="w-full h-full object-contain p-1" />
          </div>

          {/* Dock Icons */}
          <div
            className="flex flex-col gap-4 w-full items-center justify-center flex-1 relative"
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {allItems.map((item, index) => {
              const IconComponent = item.icon;
              const isActive = activeTab === item.id;

              let scaleClass = 'scale-100 opacity-60';
              let zIndexClass = 'z-10';

              if (hoveredIndex !== null) {
                const dist = Math.abs(hoveredIndex - index);
                if (dist === 0) { scaleClass = 'scale-[1.7] opacity-100'; zIndexClass = 'z-50'; }
                else if (dist === 1) { scaleClass = 'scale-[1.3] opacity-90'; zIndexClass = 'z-40'; }
                else if (dist === 2) { scaleClass = 'scale-110 opacity-70'; zIndexClass = 'z-30'; }
                else { scaleClass = 'scale-90 opacity-40'; zIndexClass = 'z-10'; }
              } else if (isActive) {
                scaleClass = 'scale-110 opacity-100';
                zIndexClass = 'z-20';
              }

              return (
                <button
                  key={item.id}
                  onClick={item.onClick}
                  onMouseEnter={() => setHoveredIndex(index)}
                  className={`relative p-3 rounded-2xl transition-all duration-300 ease-out flex items-center justify-center group ${scaleClass} ${zIndexClass} ${isActive ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/30' : 'bg-secondary/50 text-foreground hover:bg-primary/20'}`}
                >
                  <IconComponent className="w-5 h-5" />

                  {/* Tooltip */}
                  <div className="absolute left-16 px-3 py-1.5 rounded-lg bg-foreground text-background text-xs font-bold whitespace-nowrap opacity-0 group-hover:opacity-100 transition-all duration-200 pointer-events-none drop-shadow-xl translate-x-2 group-hover:translate-x-0">
                    {item.label}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    // Default expanded layout (existing)
    return (
      <div className="flex flex-col h-full justify-between animate-fade-in">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2 py-1 select-none">
            <div className="w-8 h-8 overflow-hidden rounded-lg flex items-center justify-center bg-transparent border border-border/20 shadow-sm shrink-0">
              <img src="/logo.png?v=2" alt="SaaSCheck Logo" className="w-full h-full object-contain" />
            </div>
            <span className="text-lg font-bold text-foreground">SaaSCheck</span>
          </div>

          <div className="space-y-1">
            <div className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground px-2.5 pb-2">Menu</div>
            {menuItems.map((item) => {
              const IconComponent = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => { setActiveTab(item.id); setMobileSidebarOpen(false); }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 cursor-pointer group ${isActive ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20' : 'text-muted-foreground hover:bg-secondary hover:text-foreground hover:translate-x-1'}`}
                >
                  <IconComponent className={`w-4 h-4 transition-transform duration-300 ${isActive ? '' : 'group-hover:scale-110'}`} />
                  <span>{item.label}</span>
                  {item.badge && (
                    <span className="ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary text-primary-foreground animate-pulse">{item.badge}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="space-y-1">
            <div className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground px-2.5 pb-2">General</div>
            {generalItems.map((item) => {
              const IconComponent = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => { setActiveTab(item.id); setMobileSidebarOpen(false); }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 cursor-pointer group ${isActive ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20' : 'text-muted-foreground hover:bg-secondary hover:text-foreground hover:translate-x-1'}`}
                >
                  <IconComponent className={`w-4 h-4 transition-transform duration-300 ${isActive ? '' : 'group-hover:scale-110'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-destructive hover:bg-destructive/10 transition-all duration-300 cursor-pointer group mt-4"
        >
          <LogOut className="w-4 h-4 transition-transform duration-300 group-hover:scale-110" />
          <span>Logout</span>
        </button>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground relative">

      {/* Desktop Sidebar Layout */}
      <aside className={`hidden lg:block fixed top-0 bottom-0 left-0 bg-card/90 backdrop-blur-xl border-r border-border transition-all duration-400 ease-in-out z-40 ${desktopSidebarCollapsed ? 'w-24 px-2 py-6 overflow-visible' : 'w-64 p-4 overflow-y-auto'}`}>
        <SidebarContent isMobile={false} />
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
              className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-all duration-200 z-50"
            >
              <X className="w-5 h-5" />
            </button>
            <SidebarContent isMobile={true} />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 transition-all duration-400 ease-in-out ${desktopSidebarCollapsed ? 'lg:ml-24' : 'lg:ml-64'}`}>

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
              <button
                onClick={() => setDesktopSidebarCollapsed(!desktopSidebarCollapsed)}
                className="hidden lg:block p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-all duration-200"
                title={desktopSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              >
                <Menu className="w-5 h-5" />
              </button>

              {/* Global Search Bar & Command Palette */}
              <div className="relative w-full group">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground group-focus-within:text-primary transition-colors duration-200" />
                <input
                  id="global-search-input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setIsSearchOpen(true);
                  }}
                  onFocus={() => setIsSearchOpen(true)}
                  placeholder="Search pages, services, subscriptions... (Ctrl+K)"
                  className="w-full h-9 pl-9 pr-10 rounded-lg border border-border bg-card text-xs text-foreground focus:outline-none focus:border-primary focus:shadow-lg focus:shadow-primary/10 transition-all"
                />
                {searchQuery ? (
                  <button
                    onClick={() => {
                      setSearchQuery('');
                      setIsSearchOpen(false);
                    }}
                    className="absolute right-3 top-2 text-muted-foreground hover:text-foreground text-xs font-bold"
                  >
                    ×
                  </button>
                ) : (
                  <kbd className="hidden sm:inline-block absolute right-3 top-2.5 px-1.5 py-0.5 rounded border border-border bg-muted text-[9px] font-mono text-muted-foreground pointer-events-none select-none leading-none">
                    ⌘K
                  </kbd>
                )}

                {/* Command Palette Dropdown Menu */}
                {isSearchOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsSearchOpen(false)}
                    />
                    <div className="absolute left-0 right-0 mt-2 bg-card/95 backdrop-blur-md border border-border rounded-xl shadow-2xl z-50 p-2 space-y-2 animate-fade-in max-h-96 overflow-y-auto text-left">
                      {(() => {
                        const q = searchQuery.trim().toLowerCase();

                        const navItems = [
                          { id: 'overview', title: 'Dashboard Cost Overview', subtitle: 'Main analytics, totals, & team spend', icon: Activity },
                          { id: 'analytics', title: 'Services & Cost Breakdown', subtitle: 'View all connected cloud & SaaS tools', icon: Layers },
                          { id: 'pipelines', title: 'API Usage & Proxy Gateway', subtitle: 'Monitor virtual keys, tokens, and prompt logs', icon: HardDrive },
                          { id: 'loops', title: 'Budget & Cost Alerts', subtitle: 'Configure spending caps and threshold warnings', icon: ShieldAlert },
                          { id: 'calendar', title: 'Integrations & API Keys', subtitle: 'Connect OpenAI, Anthropic, Datadog, etc.', icon: Database },
                          { id: 'settings', title: 'Team & Members Directory', subtitle: 'Manage organization teams and member access', icon: UserCheck },
                          { id: 'help', title: 'Help & Documentation', subtitle: 'API integration guides and proxy setup', icon: Info }
                        ].filter(item => !q || item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q));

                        const actionItems = [
                          { id: 'act-log', title: 'Log SaaS Subscription', subtitle: 'Add Notion, ChatGPT, GitHub, Slack etc.', icon: PlusCircle, action: () => setShowSubModal(true) },
                          { id: 'act-connect', title: 'Connect API Service', subtitle: 'Link OpenAI, Anthropic, Twilio key', icon: Database, action: () => setShowConnectModal(true) }
                        ].filter(item => !q || item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q));

                        const matchingSubs = manualRows.filter(m =>
                          q && (m.provider?.toLowerCase().includes(q) || m.description?.toLowerCase().includes(q))
                        );

                        const matchingIntegrations = integrations.filter(i =>
                          q && i.provider?.toLowerCase().includes(q)
                        );

                        const totalMatches = navItems.length + actionItems.length + matchingSubs.length + matchingIntegrations.length;

                        if (totalMatches === 0) {
                          return (
                            <div className="p-4 text-center text-xs text-muted-foreground italic">
                              No resources or commands found matching "<span className="font-bold text-foreground">{searchQuery}</span>"
                            </div>
                          );
                        }

                        return (
                          <>
                            {/* Quick Actions */}
                            {actionItems.length > 0 && (
                              <div className="space-y-1">
                                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                  Quick Actions
                                </div>
                                {actionItems.map((act) => {
                                  const Icon = act.icon;
                                  return (
                                    <div
                                      key={act.id}
                                      onClick={() => {
                                        act.action();
                                        setIsSearchOpen(false);
                                        setSearchQuery('');
                                      }}
                                      className="p-2 rounded-lg hover:bg-primary/10 cursor-pointer flex items-center gap-3 transition-colors group"
                                    >
                                      <div className="p-1.5 rounded-md bg-primary/10 text-primary group-hover:scale-110 transition-transform">
                                        <Icon className="w-4 h-4" />
                                      </div>
                                      <div>
                                        <div className="text-xs font-bold text-foreground">{act.title}</div>
                                        <div className="text-[10px] text-muted-foreground">{act.subtitle}</div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Pages & Navigation */}
                            {navItems.length > 0 && (
                              <div className="space-y-1 border-t border-border/40 pt-1">
                                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                  Navigation Pages
                                </div>
                                {navItems.map((nav) => {
                                  const Icon = nav.icon;
                                  return (
                                    <div
                                      key={nav.id}
                                      onClick={() => {
                                        setActiveTab(nav.id);
                                        setIsSearchOpen(false);
                                        setSearchQuery('');
                                      }}
                                      className="p-2 rounded-lg hover:bg-secondary cursor-pointer flex items-center justify-between transition-colors group"
                                    >
                                      <div className="flex items-center gap-3">
                                        <div className="p-1.5 rounded-md bg-secondary text-muted-foreground group-hover:text-primary transition-colors">
                                          <Icon className="w-4 h-4" />
                                        </div>
                                        <div>
                                          <div className="text-xs font-bold text-foreground">{nav.title}</div>
                                          <div className="text-[10px] text-muted-foreground">{nav.subtitle}</div>
                                        </div>
                                      </div>
                                      <ArrowRight className="w-3.5 h-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all" />
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Logged Subscriptions */}
                            {matchingSubs.length > 0 && (
                              <div className="space-y-1 border-t border-border/50 pt-2">
                                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                  Logged SaaS Subscriptions
                                </div>
                                {matchingSubs.map((m) => (
                                  <div
                                    key={m.id}
                                    onClick={() => {
                                      setActiveTab('analytics');
                                      setIsSearchOpen(false);
                                      setSearchQuery('');
                                    }}
                                    className="p-2 rounded-lg hover:bg-secondary cursor-pointer flex items-center justify-between text-xs"
                                  >
                                    <div>
                                      <span className="font-bold text-foreground uppercase">{m.provider}</span>
                                      <span className="text-[10px] text-muted-foreground block">{m.description || 'Logged Subscription'}</span>
                                    </div>
                                    <span className="font-mono text-primary font-bold">${Number(m.cost_usd || 0).toFixed(2)}/mo</span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Connected API Integrations */}
                            {matchingIntegrations.length > 0 && (
                              <div className="space-y-1 border-t border-border/50 pt-2">
                                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                  Connected API Integrations
                                </div>
                                {matchingIntegrations.map((i) => (
                                  <div
                                    key={i.id}
                                    onClick={() => {
                                      setActiveTab('calendar');
                                      setIsSearchOpen(false);
                                      setSearchQuery('');
                                    }}
                                    className="p-2 rounded-lg hover:bg-secondary cursor-pointer flex items-center justify-between text-xs"
                                  >
                                    <span className="font-bold text-foreground uppercase">{i.provider}</span>
                                    <span className="text-[10px] bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded font-bold">Connected</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </>
                )}
              </div>
            </div>
            {/* Right side: Bell Notification Icon, Theme toggle + Profile info */}
            <div className="flex items-center gap-3 relative">

              {/* Bell Icon with dynamic alerts dropdown */}
              <div className="relative" ref={notificationDropdownRef}>
                <button
                  onClick={() => {
                    if (profileDropdownTimeoutRef.current) {
                      clearTimeout(profileDropdownTimeoutRef.current);
                      profileDropdownTimeoutRef.current = null;
                    }
                    setShowNotificationDropdown(!showNotificationDropdown);
                    setShowProfileDropdown(false);
                  }}
                  className="p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-transform duration-200 hover:scale-110 relative cursor-pointer"
                  title="Notifications"
                >
                  <Bell className="w-4.5 h-4.5" />
                  {notifications.length > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-destructive animate-pulse" />
                  )}
                </button>

                {/* Notifications Dropdown menu */}
                {showNotificationDropdown && (
                  <div className="absolute right-0 mt-2 w-80 bg-card border border-border rounded-xl shadow-2xl z-50 p-4 space-y-3 animate-fade-in text-left">
                    <div className="flex items-center justify-between border-b border-border/60 pb-2">
                      <span className="text-xs font-bold text-foreground">Workspace Alerts</span>
                      <span className="text-[10px] font-semibold bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                        {notifications.length} Alert{notifications.length !== 1 ? 's' : ''}
                      </span>
                    </div>

                    <div className="max-h-60 overflow-y-auto space-y-2.5 pr-1">
                      {notifications.length === 0 ? (
                        <p className="text-xs text-muted-foreground text-center py-4">No active warnings or alerts.</p>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className="p-2.5 rounded-lg bg-secondary/35 border border-border/50 text-left space-y-1">
                            <div className="flex items-center justify-between">
                              <span className={`text-[10px] font-bold uppercase tracking-wider ${
                                n.type === 'task_cap_exceeded' ? 'text-amber-400' : n.type === 'unpriced_model_fallback' ? 'text-orange-400' : 'text-destructive'
                              }`}>
                                {n.type === 'budget_breach' ? 'Budget Breach' : n.type === 'task_cap_exceeded' ? 'Task Cap Exceeded' : n.type === 'unpriced_model_fallback' ? 'Catalog Pricing Missing' : 'Loop Detected'}
                              </span>
                              <span className="text-[9px] text-muted-foreground">
                                {new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <h4 className="text-xs font-bold text-foreground">{n.title}</h4>
                            <p className="text-[11px] text-muted-foreground leading-relaxed">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Theme Toggle Button */}
              <button
                type="button"
                onClick={() => setTheme(prev => prev === 'dark' ? 'light' : 'dark')}
                className="p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-all duration-200 cursor-pointer"
                title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              >
                {theme === 'dark' ? (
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
                  className="flex items-center gap-2.5 group cursor-pointer text-left focus:outline-none"
                  title={currentUser?.name || 'User Profile'}
                  aria-expanded={showProfileDropdown}
                  aria-haspopup="true"
                >
                  <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center font-bold text-xs text-primary transition-all duration-300 group-hover:scale-105 ring-2 ring-primary/20 group-hover:ring-primary/40">
                    {currentUser?.initials || 'US'}
                  </div>
                  <div className="hidden sm:flex flex-col text-left">
                    <span className="text-xs font-bold text-foreground">{currentUser?.name || 'User'}</span>
                    <span className="text-[9px] text-muted-foreground">{currentUser?.email || ''}</span>
                  </div>
                </button>

                {/* Profile actions dropdown with invisible hover bridge & 3-sec timer retention */}
                <div
                  className={`absolute right-0 top-full pt-1.5 w-48 z-50 text-left transition-all duration-200 transform origin-top-right ${showProfileDropdown ? 'opacity-100 scale-100 visible pointer-events-auto' : 'opacity-0 scale-95 invisible pointer-events-none'}`}
                >
                  <div className="bg-card border border-border rounded-xl shadow-2xl p-2 space-y-1">
                    <div className="px-3 py-2 border-b border-border/60">
                      <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Signed In As</p>
                      <p className="text-xs font-bold text-foreground truncate">{currentUser?.name || 'User'}</p>
                    </div>
                    <button
                      onClick={() => {
                        if (profileDropdownTimeoutRef.current) {
                          clearTimeout(profileDropdownTimeoutRef.current);
                          profileDropdownTimeoutRef.current = null;
                        }
                        setEditName(currentUser?.name || '');
                        setEditError('');
                        setShowEditProfileModal(true);
                        setShowProfileDropdown(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-secondary transition-colors cursor-pointer"
                    >
                      Edit Profile
                    </button>
                    <button
                      onClick={() => {
                        if (profileDropdownTimeoutRef.current) {
                          clearTimeout(profileDropdownTimeoutRef.current);
                          profileDropdownTimeoutRef.current = null;
                        }
                        setShowProfileDropdown(false);
                        handleLogout();
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              </div>

            </div>

          </div>

          {/* Subheader Title & Descriptions */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2">
            <div>
              <h2 className="text-xl md:text-2xl font-extrabold tracking-tight capitalize text-foreground">
                {activeTab === 'overview' && 'SaaSCheck Cost Overview'}
                {activeTab === 'services' && 'Services & Subscriptions Summary'}
                {activeTab === 'api_usage' && 'Per-Request API Usage Logs'}
                {activeTab === 'budget_alerts' && 'Budget Governance & Alerts'}
                {activeTab === 'pipelines' && 'Virtual Key Integrations'}
                {activeTab === 'team' && 'Team & Members Directory'}
                {activeTab === 'settings' && 'Workspace Settings'}
                {activeTab === 'help' && 'SaaSCheck Support Help'}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {activeTab === 'overview' && 'AI spend visibility + efficiency for small agency/startup teams.'}
                {activeTab === 'services' && 'Section A (API Key Services) and Section B (SaaS Subscriptions) stacked breakdown.'}
                {activeTab === 'api_usage' && 'Granular per-request prompt logs, token counts, and cost rates.'}
                {activeTab === 'budget_alerts' && 'Unified governance panel for alerts and organizational budget limits.'}
                {activeTab === 'pipelines' && 'Provision N virtual developer proxy keys off 1 upstream provider key.'}
                {activeTab === 'team' && 'Manage team directory, member roles, and assigned virtual developer keys.'}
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
          {activeTab === 'overview' && <Dashboard token={token} refreshKey={dashboardRefreshKey} />}

          {/* Services Tab: Section A (API Key Services) & Section B (SaaS Subscriptions) */}
          {activeTab === 'services' && (
            <ServicesTab
              token={token}
              onOpenLogSubModal={() => setShowSubModal(true)}
              onOpenConnectModal={() => setShowConnectModal(true)}
              onRefreshDashboard={() => setDashboardRefreshKey(prev => prev + 1)}
            />
          )}

          {/* API Usage Tab: Per-Request Granular Logs */}
          {activeTab === 'api_usage' && <ApiUsageTab token={token} />}

          {/* Budget & Alerts Tab: Merged Loop Alerts & Budget Governance */}
          {activeTab === 'budget_alerts' && <BudgetAlertsTab token={token} />}

          {/* Integrations Tab: Redesigned N-Key Generator Flow */}
          {activeTab === 'pipelines' && <IntegrationsTab token={token} />}

          {/* Team / Members Tab: Directory View of Teams & Member Key Assignments */}
          {activeTab === 'team' && <TeamMembersTab token={token} />}

          {activeTab === 'settings' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Individual to Organisation Conversion Card */}
              {orgDetails?.account_type === 'single_person' && (
                <div className="p-6 rounded-lg bg-gradient-to-r from-amber-500/10 to-primary/10 border border-amber-500/30 shadow-lg animate-slide-in-up md:col-span-2">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/20 text-amber-600 dark:text-amber-400">
                          Individual Account
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-foreground">Upgrade Workspace to Organisation</h3>
                      <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
                        You are currently using an Individual / Solo account. Converting to an Organisation unlocks team member invitations, role-based key assignments, and shared team budget caps.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowConvertModal(true)}
                      className="h-10 px-5 rounded-full bg-primary text-white font-bold text-xs cursor-pointer hover:shadow-lg transition-all shrink-0"
                    >
                      Convert to Organisation
                    </button>
                  </div>
                </div>
              )}

              <div className="p-6 rounded-lg bg-card border border-border shadow-lg animate-slide-in-up">
                <h3 className="text-base font-bold text-foreground mb-2">Workspace & Organization Settings</h3>
                <p className="text-xs text-muted-foreground mb-4">Current Workspace: <strong>{orgDetails?.name || 'Loading...'}</strong> ({orgDetails?.account_type || 'organisation'})</p>
                <form onSubmit={handleCreateOrg} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">Create Additional Workspace Name:</label>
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
                    Create Workspace
                  </button>
                </form>
              </div>

              <div className="p-6 rounded-lg bg-card border border-border shadow-lg animate-slide-in-up">
                <h3 className="text-base font-bold text-foreground mb-2">Threshold Controls</h3>
                <p className="text-xs text-muted-foreground">Configure budget alerts, daily spending limits, and email notification parameters.</p>
                <div className="h-40 mt-4 border border-dashed border-border rounded-lg flex items-center justify-center text-xs text-muted-foreground">
                  Budget settings visual display is currently active.
                </div>
              </div>
            </div>
          )}

          {activeTab === 'eval_harness' && isPlatformSuperAdmin && (
            <EvalHarnessTab token={token} />
          )}

          {activeTab === 'help' && (
            <div className="animate-slide-in-up">
              <Documentation isEmbedded={true} />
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

      {/* Convert to Organisation Modal */}
      {showConvertModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-card border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">Convert to Organisation</h3>
              <button
                onClick={() => setShowConvertModal(false)}
                className="text-muted-foreground hover:text-foreground text-sm font-bold"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Please enter your official Organisation Name to upgrade your workspace. This will unlock team member invitations and shared team budget caps.
            </p>

            {convertError && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs font-semibold">
                {convertError}
              </div>
            )}

            <form onSubmit={handleConvertOrgSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Organisation Name:</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Acme Corp"
                  value={convertOrgName}
                  onChange={(e) => setConvertOrgName(e.target.value)}
                  className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowConvertModal(false)}
                  className="h-9 px-4 rounded-lg border border-border text-foreground hover:bg-secondary text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={convertLoading}
                  className="h-9 px-5 rounded-lg bg-primary text-white text-xs font-bold hover:shadow-lg disabled:opacity-50"
                >
                  {convertLoading ? 'Converting...' : 'Confirm Upgrade'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
              Update your display name across your SaaSCheck workspace and developer keys.
            </p>

            {editError && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs font-semibold">
                {editError}
              </div>
            )}

            <form onSubmit={handleEditProfileSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Full Name:</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Shivam Dalal"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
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

    </div>
  );
}
