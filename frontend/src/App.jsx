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
  UserCheck
} from 'lucide-react';

const PROVIDER_TAGS = {
  openai: { label: 'LIVE', color: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/10' },
  anthropic: { label: 'LIVE', color: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/10' },
  vercel: { label: 'MOCK', color: 'text-amber-400 border-amber-500/20 bg-amber-500/10' },
  github: { label: 'MOCK', color: 'text-amber-400 border-amber-500/20 bg-amber-500/10' },
  twilio: { label: 'LIVE', color: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/10' },
  datadog: { label: 'MIXED (LIVE Usage / MOCK Cost)', color: 'text-blue-400 border-blue-500/20 bg-blue-500/10' },
  mistral: { label: 'BLOCKED', color: 'text-rose-400 border-rose-500/20 bg-rose-500/10' }
};

const renderCostCell = (costUsd, provider, isManual = false) => {
  const cost = Number(costUsd).toFixed(6);
  if (isManual) {
    return (
      <div className="text-right font-mono">
        <div className="font-bold text-slate-300">${cost}</div>
        <div className="text-[9px] text-slate-500 font-semibold tracking-wider uppercase">manual</div>
      </div>
    );
  }
  
  if (provider === 'vercel' || provider === 'github') {
    return (
      <div className="text-right font-mono">
        <div className="font-bold text-amber-400">${cost}</div>
        <div className="text-[9px] text-amber-500/80 font-semibold tracking-wider uppercase">estimated</div>
      </div>
    );
  }
  
  if (provider === 'datadog') {
    return (
      <div className="text-right font-mono">
        <div className="font-bold text-amber-400">${cost}</div>
        <div className="text-[9px] text-amber-500/70 font-semibold tracking-wider uppercase">est. cost</div>
      </div>
    );
  }
  
  return (
    <div className="text-right font-mono">
      <div className="font-bold text-emerald-450">${cost}</div>
      <div className="text-[9px] text-emerald-500/60 font-semibold tracking-wider uppercase">real-time</div>
    </div>
  );
};

export default function App() {

  // Session State
  const [orgId, setOrgId] = useState('');
  const [orgName, setOrgName] = useState('');
  const [newOrgName, setNewOrgName] = useState('');
  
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

  // Fetch integrations and usage data when orgId changes
  useEffect(() => {
    if (orgId) {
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
  }, [orgId]);

  // API Call: List Integrations
  const fetchIntegrations = async () => {
    try {
      const res = await fetch(`/api/integrations?org_id=${orgId}`);
      if (!res.ok) {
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
      const res = await fetch(`/api/usage?org_id=${orgId}`);
      if (!res.ok) {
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
      const res = await fetch(`/api/infra-usage?org_id=${orgId}`);
      if (!res.ok) {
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
      const res = await fetch(`/api/manual-spend?org_id=${orgId}`);
      if (!res.ok) {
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
      const res = await fetch('/api/organizations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newOrgName })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${res.status}`);
      }

      const data = await res.json();
      setOrgId(data.id);
      setOrgName(newOrgName);
      setNewOrgName('');
    } catch (err) {
      alert(`Failed to create organization: ${err.message}`);
    }
  };

  // API Call: Connect Integration
  const handleConnectIntegration = async (e) => {
    e.preventDefault();
    setIntegrationError('');
    setIntegrationSuccess('');

    if (!orgId) {
      setIntegrationError('Organization ID is required.');
      return;
    }
    if (!apiKey.trim()) {
      setIntegrationError('API key/token is required.');
      return;
    }
    if (provider === 'vercel' && !vercelTeamId.trim()) {
      setIntegrationError('Vercel Team ID is required.');
      return;
    }
    if (provider === 'github' && !githubOrg.trim()) {
      setIntegrationError('GitHub Organization Name is required.');
      return;
    }
    if (provider === 'twilio' && !twilioSid.trim()) {
      setIntegrationError('Twilio Account SID is required.');
      return;
    }
    if (provider === 'datadog' && !datadogApiKey.trim()) {
      setIntegrationError('Datadog API Key is required.');
      return;
    }

    // Temporary copy of credential fields
    const keyToSend = apiKey;
    const teamIdToSend = vercelTeamId;
    const githubOrgToSend = githubOrg;
    const twilioSidToSend = twilioSid;
    const datadogApiKeyToSend = datadogApiKey;
    const datadogRegionToSend = datadogRegion;
    
    // SECURITY CONSTRAINT: Clear credentials inputs immediately upon submission
    setApiKey('');
    setVercelTeamId('');
    setGithubOrg('');
    setTwilioSid('');
    setDatadogApiKey('');
    setDatadogRegion('us');

    try {
      const payload = {
        org_id: orgId,
        provider: provider,
        api_key: keyToSend
      };
      
      if (provider === 'vercel') {
        payload.team_id = teamIdToSend;
      } else if (provider === 'github') {
        payload.github_org = githubOrgToSend;
      } else if (provider === 'twilio') {
        payload.twilio_sid = twilioSidToSend;
      } else if (provider === 'datadog') {
        payload.datadog_api_key = datadogApiKeyToSend;
        payload.datadog_region = datadogRegionToSend;
      }

      const res = await fetch('/api/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status} ${res.statusText}`);
      }

      setIntegrationSuccess(`Successfully connected! ID: ${data.id} (${data.provider})`);
      fetchIntegrations();
    } catch (err) {
      setIntegrationError(err.message);
    }
  };

  // API Call: Trigger Poll
  const handleTriggerPoll = async (integrationId, integrationProvider) => {
    setPollStatus(prev => ({
      ...prev,
      [integrationId]: { loading: true, result: '', error: '' }
    }));

    let url = `/api/integrations/${integrationId}/poll`;
    const params = new URLSearchParams();
    if (pollDates.startDate.trim()) params.append('start_date', pollDates.startDate.trim());
    if (pollDates.endDate.trim()) params.append('end_date', pollDates.endDate.trim());
    
    const queryString = params.toString();
    if (queryString) url += `?${queryString}`;

    try {
      const res = await fetch(url, { method: 'POST' });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status} ${res.statusText}`);
      }

      setPollStatus(prev => ({
        ...prev,
        [integrationId]: { 
          loading: false, 
          result: `Poll completed! Mutated rows: ${data.inserted_or_updated}`, 
          error: '' 
        }
      }));

      // Refresh list tables based on provider type
      if (['vercel', 'github', 'twilio', 'datadog'].includes(integrationProvider)) {
        fetchInfraData();
      } else {
        fetchUsageData();
      }
    } catch (err) {
      setPollStatus(prev => ({
        ...prev,
        [integrationId]: { loading: false, result: '', error: err.message }
      }));
    }
  };

  // API Call: Add Manual Spend Record
  const handleAddManualSpend = async (e) => {
    e.preventDefault();
    setManualError('');
    setManualSuccess('');

    if (!orgId) {
      setManualError('Organization ID is required.');
      return;
    }
    if (!manualDateBucket) {
      setManualError('Date bucket is required.');
      return;
    }

    try {
      const res = await fetch('/api/manual-spend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          org_id: orgId,
          provider: manualProvider,
          date_bucket: manualDateBucket,
          cost_usd: manualCost || '0',
          quantity: manualQuantity || '0',
          unit: manualUnit,
          description: manualDescription
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      setManualSuccess('Successfully added manual spend record!');
      setManualDateBucket('');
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
        method: 'DELETE'
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      fetchManualData();
    } catch (err) {
      alert(`Delete failed: ${err.message}`);
    }
  };

  // UI Calculation helper
  const totalCost = 
    usageRows.reduce((acc, row) => acc + Number(row.cost_usd), 0) +
    infraRows.reduce((acc, row) => acc + Number(row.cost_usd), 0) +
    manualRows.reduce((acc, row) => acc + Number(row.cost_usd), 0);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-indigo-500/30 selection:text-indigo-200">
      
      {/* Background aesthetic blobs */}
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl -z-10 pointer-events-none" />
      <div className="absolute top-1/3 right-1/4 w-[450px] h-[450px] bg-purple-500/5 rounded-full blur-3xl -z-10 pointer-events-none" />

      {/* Floating Glassmorphic Top Navbar */}
      <nav className="sticky top-0 z-50 backdrop-blur-md bg-slate-900/60 border-b border-slate-800/80 px-6 py-4 shadow-lg">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-gradient-to-tr from-indigo-500 to-purple-500 p-2 rounded-xl shadow-lg shadow-indigo-500/20">
              <TrendingUp className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-indigo-200 via-slate-100 to-purple-200 bg-clip-text text-transparent">
                SaaSCheck
              </h1>
              <p className="text-xs text-slate-400 font-medium">Cloud & LLM Cost Analytics Engine</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-end">
            <span className="text-xs font-semibold text-slate-400 bg-slate-800/40 px-3 py-1.5 rounded-lg border border-slate-800">
              Active Org: {orgName || 'None Selected'}
            </span>
            <div className="relative flex items-center gap-2">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Org UUID:</span>
              <input
                type="text"
                placeholder="Paste Org ID UUID"
                value={orgId}
                onChange={(e) => setOrgId(e.target.value)}
                className="bg-slate-950/80 border border-slate-850 rounded-xl px-3 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-indigo-500/50 w-72 transition-all font-mono"
              />
            </div>
          </div>
        </div>
      </nav>

      {/* Main Workspace Layout */}
      <main className="max-w-7xl mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Column 1: Forms & Configurations */}
        <div className="space-y-8 lg:col-span-1">
          
          {/* Card 1: Org Registration */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-xl hover:border-slate-800 transition-all duration-300">
            <div className="flex items-center gap-2 mb-4">
              <UserCheck className="w-5 h-5 text-indigo-400" />
              <h2 className="text-md font-bold text-slate-200">1. Setup Organization</h2>
            </div>
            
            <form onSubmit={handleCreateOrg} className="space-y-3">
              <input
                type="text"
                placeholder="New Organization Name"
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-all"
              />
              <button
                type="submit"
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold py-2.5 rounded-xl cursor-pointer hover:shadow-lg hover:shadow-indigo-500/10 transition-all flex items-center justify-center gap-2"
              >
                <span>Create Organization</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          {/* Card 2: Connect Integration */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-xl hover:border-slate-800 transition-all duration-300">
            <div className="flex items-center gap-2 mb-4">
              <Settings className="w-5 h-5 text-purple-400" />
              <h2 className="text-md font-bold text-slate-200">2. Connect Integration</h2>
            </div>

            <form onSubmit={handleConnectIntegration} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-400 font-semibold mb-1">Provider:</label>
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
                >
                  <option value="openai">OpenAI (sk-admin-...) [LIVE]</option>
                  <option value="anthropic">Anthropic (sk-ant-admin-...) [LIVE]</option>
                  <option value="vercel">Vercel (Token + Team ID) [MOCK]</option>
                  <option value="github">GitHub (PAT + Org Name) [MOCK]</option>
                  <option value="twilio">Twilio (Token + Account SID) [LIVE]</option>
                  <option value="datadog">Datadog (App Key + API Key) [MIXED]</option>
                  <option value="mistral">Mistral (Admin API Key) [BLOCKED]</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 font-semibold mb-1">
                  {provider === 'vercel' 
                    ? 'Vercel API Token:' 
                    : provider === 'github' 
                      ? 'GitHub Personal Access Token (PAT):' 
                      : provider === 'twilio'
                        ? 'Twilio Auth Token:'
                        : provider === 'datadog'
                          ? 'Datadog Application Key (appKey):'
                          : 'Admin API Key:'}
                </label>
                <input
                  type="password"
                  placeholder={
                    provider === 'vercel' 
                      ? "Paste Vercel Access Token" 
                      : provider === 'github' 
                        ? "Paste GitHub Classic PAT (ghp_...)" 
                        : provider === 'twilio'
                          ? "Paste Twilio Auth Token"
                          : provider === 'datadog'
                            ? "Paste Datadog Application Key"
                            : "Paste provider admin secret key"
                  }
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {provider === 'github' && (
                <div className="text-[11px] text-amber-400 bg-amber-500/5 border border-amber-500/10 p-2.5 rounded-lg">
                  ⚠️ <strong>Classic PAT required:</strong> GitHub billing APIs only support Classic PAT tokens with `repo` and `admin:org` scopes. Fine-Grained tokens are NOT supported.
                </div>
              )}
              {provider === 'mistral' && (
                <div className="text-[11px] text-rose-400 bg-rose-500/5 border border-rose-500/10 p-2.5 rounded-lg">
                  ⚠️ <strong>Blocked:</strong> Mistral Admin API requires a Team/Enterprise plan and an Admin API key created via the Backoffice panel.
                </div>
              )}
              {provider === 'datadog' && (
                <div className="text-[11px] text-blue-400 bg-blue-500/5 border border-blue-500/10 p-2.5 rounded-lg">
                  ℹ️ <strong>Usage Live, Cost Mocked:</strong> Fetches live daily metrics from Datadog, but cost fields are estimated/mocked due to parent-org requirement limits.
                </div>
              )}
              {provider === 'vercel' && (
                <div className="text-[11px] text-amber-400 bg-amber-500/5 border border-amber-500/10 p-2.5 rounded-lg">
                  ℹ️ <strong>Mocked:</strong> Standard Vercel Hobby accounts lack access to programmatic charges API. Stubbed via FOCUS v1.3 JSONL mock values.
                </div>
              )}

              {provider === 'vercel' && (
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">Vercel Team ID:</label>
                  <input
                    type="text"
                    placeholder="team_..."
                    value={vercelTeamId}
                    onChange={(e) => setVercelTeamId(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {provider === 'github' && (
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">GitHub Org Name:</label>
                  <input
                    type="text"
                    placeholder="Enter organization slug"
                    value={githubOrg}
                    onChange={(e) => setGithubOrg(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {provider === 'twilio' && (
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">Twilio Account SID:</label>
                  <input
                    type="text"
                    placeholder="AC..."
                    value={twilioSid}
                    onChange={(e) => setTwilioSid(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {provider === 'datadog' && (
                <>
                  <div>
                    <label className="block text-xs text-slate-400 font-semibold mb-1">Datadog API Key (apiKey):</label>
                    <input
                      type="password"
                      placeholder="Paste Datadog API Key"
                      value={datadogApiKey}
                      onChange={(e) => setDatadogApiKey(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 font-semibold mb-1">Datadog Region:</label>
                    <select
                      value={datadogRegion}
                      onChange={(e) => setDatadogRegion(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="us">US1 (api.datadoghq.com)</option>
                      <option value="us3">US3 (api.datadoghq.us3)</option>
                      <option value="us5">US5 (api.datadoghq.us5)</option>
                      <option value="eu">EU (api.datadoghq.eu)</option>
                      <option value="ap1">AP1 (api.ap1.datadoghq.com)</option>
                      <option value="gov">Gov (api.ddog-gov.com)</option>
                    </select>
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={!orgId}
                className="w-full bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-semibold py-2.5 rounded-xl cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none hover:shadow-lg hover:shadow-indigo-500/10 transition-all flex items-center justify-center gap-2 text-sm"
              >
                <span>Connect & Validate Key</span>
              </button>
            </form>

            {integrationError && (
              <div className="mt-4 p-3 bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-xl flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{integrationError}</span>
              </div>
            )}
            {integrationSuccess && (
              <div className="mt-4 p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs rounded-xl flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{integrationSuccess}</span>
              </div>
            )}
          </div>

          {/* Card 3: Add Manual Spend */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-xl hover:border-slate-800 transition-all duration-300">
            <div className="flex items-center gap-2 mb-4">
              <PlusCircle className="w-5 h-5 text-indigo-400" />
              <h2 className="text-md font-bold text-slate-200">3. Log Manual Spend</h2>
            </div>

            <form onSubmit={handleAddManualSpend} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">Provider:</label>
                  <select
                    value={manualProvider}
                    onChange={(e) => setManualProvider(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="glm">GLM/Z.ai [MANUAL]</option>
                    <option value="deepseek">DeepSeek [MANUAL]</option>
                    <option value="kimi">Kimi [MANUAL]</option>
                    <option value="cohere">Cohere [MANUAL]</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">Date:</label>
                  <input
                    type="date"
                    value={manualDateBucket}
                    onChange={(e) => setManualDateBucket(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">Cost (USD):</label>
                  <input
                    type="number"
                    step="0.000001"
                    placeholder="0.00"
                    value={manualCost}
                    onChange={(e) => setManualCost(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">Quantity:</label>
                  <input
                    type="number"
                    placeholder="0"
                    value={manualQuantity}
                    onChange={(e) => setManualQuantity(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">Unit:</label>
                  <input
                    type="text"
                    placeholder="e.g. tokens, seats"
                    value={manualUnit}
                    onChange={(e) => setManualUnit(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 font-semibold mb-1">Notes:</label>
                  <input
                    type="text"
                    placeholder="Spend details"
                    value={manualDescription}
                    onChange={(e) => setManualDescription(e.target.value)}
                    className="w-full bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!orgId}
                className="w-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold py-2.5 rounded-xl cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-all text-xs border border-slate-750"
              >
                Log Spend Record
              </button>
            </form>

            {manualError && (
              <div className="mt-4 p-3 bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-xl flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{manualError}</span>
              </div>
            )}
            {manualSuccess && (
              <div className="mt-4 p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs rounded-xl flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{manualSuccess}</span>
              </div>
            )}
          </div>

        </div>

        {/* Column 2: Dashboard Stats & Live Logs */}
        <div className="space-y-8 lg:col-span-2">
          
          {/* Dashboard Summary Statistics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            
            <div className="bg-gradient-to-br from-indigo-950/20 via-slate-900/40 to-slate-900/20 border border-indigo-500/10 p-5 rounded-2xl backdrop-blur-xl flex flex-col justify-between">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Total Combined Cost</span>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-3xl font-extrabold text-indigo-400">${totalCost.toFixed(4)}</span>
                <span className="text-xs text-slate-500 font-semibold">USD</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-2 font-medium">Aggregated across all connected/manual pipelines</p>
            </div>

            <div className="bg-slate-900/40 border border-slate-850 p-5 rounded-2xl backdrop-blur-xl flex flex-col justify-between">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Connected Pipes</span>
              <div className="mt-2">
                <span className="text-3xl font-extrabold text-slate-200">{integrations.length}</span>
                <span className="text-xs text-slate-500 ml-1.5">active integrations</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-2 font-medium">Listening to API logs dynamically</p>
            </div>

            <div className="bg-slate-900/40 border border-slate-850 p-5 rounded-2xl backdrop-blur-xl flex flex-col justify-between">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Manual Streams</span>
              <div className="mt-2">
                <span className="text-3xl font-extrabold text-slate-200">{manualRows.length}</span>
                <span className="text-xs text-slate-500 ml-1.5">manual inputs</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-2 font-medium">Tier 3 providers tracked monthly</p>
            </div>

          </div>

          {/* Section: Connected Integrations */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-xl hover:border-slate-800 transition-all duration-300">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-indigo-400" />
                <h3 className="text-md font-bold text-slate-200">Connected Integrations</h3>
              </div>

              {/* Optional Polling Date Selection */}
              <div className="flex items-center gap-3 bg-slate-950/60 border border-slate-800 p-2 rounded-xl text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500 font-bold">Start:</span>
                  <input
                    type="date"
                    value={pollDates.startDate}
                    onChange={(e) => setPollDates(prev => ({ ...prev, startDate: e.target.value }))}
                    className="bg-transparent text-slate-300 border-none outline-none focus:ring-0 w-24"
                  />
                </div>
                <div className="h-4 w-px bg-slate-800" />
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500 font-bold">End:</span>
                  <input
                    type="date"
                    value={pollDates.endDate}
                    onChange={(e) => setPollDates(prev => ({ ...prev, endDate: e.target.value }))}
                    className="bg-transparent text-slate-300 border-none outline-none focus:ring-0 w-24"
                  />
                </div>
              </div>
            </div>

            {integrations.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No integrations connected for this organization.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider font-bold">
                      <th className="py-3 px-4">Integration ID</th>
                      <th className="py-3 px-4">Provider</th>
                      <th className="py-3 px-4">Connected At</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {integrations.map((item) => {
                      const status = pollStatus[item.id] || {};
                      return (
                        <tr key={item.id} className="border-b border-slate-850 hover:bg-slate-900/20 transition-all">
                          <td className="py-3.5 px-4 font-mono text-slate-400">{item.id}</td>
                          <td className="py-3.5 px-4">
                            <span className="font-semibold text-slate-200 mr-2">{item.provider}</span>
                            {PROVIDER_TAGS[item.provider] && (
                              <span className={`text-[9px] px-2 py-0.5 rounded-full border font-extrabold ${PROVIDER_TAGS[item.provider].color}`}>
                                {PROVIDER_TAGS[item.provider].label}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-slate-400">{new Date(item.created_at).toLocaleDateString()}</td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              onClick={() => handleTriggerPoll(item.id, item.provider)}
                              disabled={status.loading}
                              className="bg-slate-800 hover:bg-indigo-600 hover:text-white border border-slate-700/80 hover:border-indigo-500 text-slate-300 text-xs px-3 py-1.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                            >
                              {status.loading ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Syncing...</span>
                                </>
                              ) : (
                                <span>Trigger Poll</span>
                              )}
                            </button>

                            {status.result && (
                              <div className="text-[10px] text-emerald-400 mt-1">{status.result}</div>
                            )}
                            {status.error && (
                              <div className="text-[10px] text-rose-400 mt-1 max-w-xs ml-auto">
                                <strong>Error:</strong> {status.error}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section: Synced Token Usage Logs (provider_usage) */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-xl hover:border-slate-800 transition-all duration-300">
            <div className="flex justify-between items-center mb-6">
              <div className="flex items-center gap-2">
                <Database className="w-5 h-5 text-indigo-400" />
                <h3 className="text-md font-bold text-slate-200">LLM Token Usage Logs (provider_usage)</h3>
              </div>
              <button 
                onClick={fetchUsageData} 
                disabled={!orgId}
                className="text-xs font-semibold text-slate-400 hover:text-white bg-slate-850 hover:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-800 transition-all cursor-pointer"
              >
                Refresh Data
              </button>
            </div>

            {usageRows.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No LLM usage records synchronized yet.</p>
            ) : (
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider font-bold sticky top-0 bg-slate-950 z-10 py-2">
                      <th className="py-2.5 px-4">Provider</th>
                      <th className="py-2.5 px-4">Workspace/Project</th>
                      <th className="py-2.5 px-4">Model</th>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4 text-right">Input Tokens</th>
                      <th className="py-2.5 px-4 text-right">Output Tokens</th>
                      <th className="py-2.5 px-4 text-right">Cost (USD)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usageRows.map((row) => (
                      <tr key={row.id} className="border-b border-slate-850 hover:bg-slate-900/20 transition-all">
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-200 mr-2">{row.provider}</span>
                          {PROVIDER_TAGS[row.provider] && (
                            <span className={`text-[8px] px-1.5 py-0.2 rounded border font-extrabold ${PROVIDER_TAGS[row.provider].color}`}>
                              {PROVIDER_TAGS[row.provider].label}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-400 max-w-[120px] truncate">{row.provider_workspace_id || 'N/A'}</td>
                        <td className="py-3 px-4 text-slate-300 font-semibold">{row.model}</td>
                        <td className="py-3 px-4 text-slate-400">{row.date_bucket}</td>
                        <td className="py-3 px-4 text-right font-mono text-slate-400">{Number(row.input_tokens).toLocaleString()}</td>
                        <td className="py-3 px-4 text-right font-mono text-slate-400">{Number(row.output_tokens).toLocaleString()}</td>
                        <td className="py-3 px-4">{renderCostCell(row.cost_usd, row.provider)}</td>
                      </tr>

                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section: Synced Infra Resource Logs (infra_usage) */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-xl hover:border-slate-800 transition-all duration-300">
            <div className="flex justify-between items-center mb-6">
              <div className="flex items-center gap-2">
                <HardDrive className="w-5 h-5 text-indigo-400" />
                <h3 className="text-md font-bold text-slate-200">Cloud Infrastructure Logs (infra_usage)</h3>
              </div>
              <button 
                onClick={fetchInfraData} 
                disabled={!orgId}
                className="text-xs font-semibold text-slate-400 hover:text-white bg-slate-850 hover:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-800 transition-all cursor-pointer"
              >
                Refresh Data
              </button>
            </div>

            {infraRows.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No infrastructure charges records synchronized yet.</p>
            ) : (
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider font-bold sticky top-0 bg-slate-950 z-10 py-2">
                      <th className="py-2.5 px-4">Provider</th>
                      <th className="py-2.5 px-4">SKU / Service</th>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4 text-right">Quantity</th>
                      <th className="py-2.5 px-4">Unit</th>
                      <th className="py-2.5 px-4 text-right">Billed Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {infraRows.map((row) => (
                      <tr key={row.id} className="border-b border-slate-850 hover:bg-slate-900/20 transition-all">
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-200 mr-2">{row.provider}</span>
                          {PROVIDER_TAGS[row.provider] && (
                            <span className={`text-[8px] px-1.5 py-0.2 rounded border font-extrabold ${PROVIDER_TAGS[row.provider].color}`}>
                              {PROVIDER_TAGS[row.provider].label}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-300 font-semibold">{row.resource_or_sku}</td>
                        <td className="py-3 px-4 text-slate-400">{row.date_bucket}</td>
                        <td className="py-3 px-4 text-right font-mono text-slate-400">{Number(row.quantity).toLocaleString()}</td>
                        <td className="py-3 px-4 text-slate-450">{row.unit}</td>
                        <td className="py-3 px-4">{renderCostCell(row.cost_usd, row.provider)}</td>
                      </tr>

                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section: Manual Spend Records (manual_spend) */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-xl hover:border-slate-800 transition-all duration-300">
            <div className="flex justify-between items-center mb-6">
              <div className="flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-indigo-400" />
                <h3 className="text-md font-bold text-slate-200">Manual Spend Logs (manual_spend)</h3>
              </div>
              <button 
                onClick={fetchManualData} 
                disabled={!orgId}
                className="text-xs font-semibold text-slate-400 hover:text-white bg-slate-850 hover:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-800 transition-all cursor-pointer"
              >
                Refresh Data
              </button>
            </div>

            {manualRows.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No manual spend logs entered yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider font-bold">
                      <th className="py-3 px-4">Provider</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Cost (USD)</th>
                      <th className="py-3 px-4 text-right">Quantity</th>
                      <th className="py-3 px-4">Unit</th>
                      <th className="py-3 px-4">Description</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {manualRows.map((row) => (
                      <tr key={row.id} className="border-b border-slate-850 hover:bg-slate-900/20 transition-all">
                        <td className="py-3.5 px-4">
                          <span className="font-semibold text-slate-200 mr-2">{row.provider}</span>
                          <span className="text-[8px] px-1.5 py-0.2 rounded border font-extrabold text-slate-400 border-slate-500/20 bg-slate-500/10">
                            MANUAL
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-slate-400">{row.date_bucket}</td>
                        <td className="py-3.5 px-4">{renderCostCell(row.cost_usd, row.provider, true)}</td>
                        <td className="py-3.5 px-4 text-right font-mono text-slate-400">{Number(row.quantity).toLocaleString()}</td>
                        <td className="py-3.5 px-4 text-slate-450">{row.unit}</td>
                        <td className="py-3.5 px-4 text-slate-300 max-w-[180px] truncate">{row.description || 'N/A'}</td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => handleDeleteManualSpend(row.id)}
                            className="text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 p-1.5 rounded-lg transition-all cursor-pointer"
                            title="Delete Record"
                          >
                            <Trash2 className="w-4 h-4" />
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

      </main>
      
      {/* Footer footer info */}
      <footer className="max-w-7xl mx-auto px-6 py-8 text-center text-xs text-slate-500 border-t border-slate-900/80 mt-12">
        <p>© 2026 SaaSCheck Corp. All rights reserved. Real-time cost governance and prompt efficiency analyzer.</p>
      </footer>
    </div>
  );
}
