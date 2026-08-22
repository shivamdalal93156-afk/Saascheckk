import React, { useState, useEffect, useRef } from 'react';
import {
  HardDrive,
  Key,
  Copy,
  Check,
  Loader2,
  Sparkles,
  CheckCircle2,
  Terminal,
  ChevronDown,
  Globe,
  Lock
} from 'lucide-react';

const PROVIDER_OPTIONS = [
  {
    id: 'OpenAI',
    name: 'OpenAI',
    badge: 'Tier 1 Flagship',
    badgeColor: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20',
    description: 'GPT-5.6 Sol, GPT-4o, o3, and GPT-4o-mini',
    placeholder: 'sk-proj-... or sk-...'
  },
  {
    id: 'Anthropic',
    name: 'Anthropic',
    badge: 'Coding & Agents',
    badgeColor: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20',
    description: 'Claude Opus 5, Claude Sonnet 5, Claude 3.5 Haiku',
    placeholder: 'sk-ant-api03-...'
  },
  {
    id: 'Google Gemini',
    name: 'Google Gemini',
    badge: 'Multimodal',
    badgeColor: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20',
    description: 'Gemini 3.1 Pro Preview, Gemini 3.6 Flash',
    placeholder: 'AIzaSy...'
  },
  {
    id: 'DeepSeek',
    name: 'DeepSeek',
    badge: 'Dynamic Peak/Off-Peak',
    badgeColor: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20',
    description: 'DeepSeek-V4 Pro, DeepSeek-V4 Flash',
    placeholder: 'sk-...'
  },
  {
    id: 'Zhipu (GLM)',
    name: 'Zhipu (GLM)',
    badge: 'Bilingual Reasoning',
    badgeColor: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20',
    description: 'GLM-5.2 Flagship Reasoning',
    placeholder: 'api_key.secret_key...'
  },
  {
    id: 'Modal.com',
    name: 'Modal.com',
    badge: 'Custom Deployment',
    badgeColor: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20',
    description: 'Modal Serverless Container Endpoint',
    placeholder: 'sk-modal-... or endpoint token'
  },
  {
    id: 'OpenRouter',
    name: 'OpenRouter',
    badge: 'Unified Gateway',
    badgeColor: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20',
    description: 'Universal Gateway for all AI Models',
    placeholder: 'sk-or-v1-...'
  }
];

function ProviderDropdown({ selectedProvider, onSelectProvider }) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  const selected = PROVIDER_OPTIONS.find(p => p.id === selectedProvider) || PROVIDER_OPTIONS[0];

  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative w-full" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full h-10 px-3 rounded-lg bg-background border border-border text-left text-xs font-semibold flex items-center justify-between transition-all focus:outline-none focus:border-primary cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0 pr-2">
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${selected.badgeColor}`}>
            {selected.name}
          </span>
          <span className="text-muted-foreground truncate text-xs font-medium">
            {selected.description}
          </span>
        </div>
        <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180 text-primary' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-1.5 rounded-xl bg-card border border-border shadow-2xl overflow-hidden p-1.5 space-y-1 animate-slide-in-up">
          {PROVIDER_OPTIONS.map(prov => {
            const isSelected = prov.id === selectedProvider;
            return (
              <button
                key={prov.id}
                type="button"
                onClick={() => {
                  onSelectProvider(prov.id);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-primary/10 text-primary font-bold'
                    : 'hover:bg-secondary text-foreground'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs">{prov.name}</span>
                    <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono ${prov.badgeColor}`}>
                      {prov.badge}
                    </span>
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    {prov.description}
                  </div>
                </div>
                {isSelected && <Check className="w-4 h-4 shrink-0 text-primary" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function IntegrationsTab({ token }) {
  const [selectedProvider, setSelectedProvider] = useState('OpenAI');
  const [providerApiKey, setProviderApiKey] = useState('');
  const [modalBaseUrl, setModalBaseUrl] = useState('');
  
  // Bedrock specific form states
  const [bedrockBearerToken, setBedrockBearerToken] = useState('');
  const [bedrockRegion, setBedrockRegion] = useState('us-east-1');

  const [numKeys, setNumKeys] = useState(1);
  const [keyEntries, setKeyEntries] = useState([
    { name: 'Developer Key 1', assignee_type: 'user', assignee_id: '', assignee_value: '' }
  ]);

  // Options for assignees (Teams & Members)
  const [assignmentOptions, setAssignmentOptions] = useState({ people: [], teams: [] });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Result modal state after successful batch key generation
  const [resultData, setResultData] = useState(null);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [copiedEnv, setCopiedEnv] = useState(false);

  // Fetch teams and members for visual assignees picker
  useEffect(() => {
    async function loadAssignments() {
      try {
        const res = await fetch('/api/members/assignee-options', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setAssignmentOptions(data || { people: [], teams: [] });
        }
      } catch (err) {
        console.error('Error fetching assignments:', err);
      }
    }
    if (token) loadAssignments();
  }, [token]);

  // Handle changes to integer N numKeys
  const handleNumKeysChange = (count) => {
    const val = Math.max(1, Math.min(20, parseInt(count) || 1));
    setNumKeys(val);
    const updated = [];
    for (let i = 0; i < val; i++) {
      if (keyEntries[i]) {
        updated.push(keyEntries[i]);
      } else {
        updated.push({
          name: `Developer Key ${i + 1}`,
          assignee_type: 'user',
          assignee_id: '',
          assignee_value: ''
        });
      }
    }
    setKeyEntries(updated);
  };

  const handleEntryChange = (index, field, value) => {
    const updated = [...keyEntries];
    updated[index][field] = value;
    setKeyEntries(updated);
  };

  // Reset form to blank/fresh state
  const resetForm = () => {
    setSelectedProvider('OpenAI');
    setProviderApiKey('');
    setModalBaseUrl('');
    setBedrockBearerToken('');
    setBedrockRegion('us-east-1');
    setNumKeys(1);
    setKeyEntries([{ name: 'Developer Key 1', assignee_type: 'user', assignee_id: '' }]);
    setError('');
  };

  // Submit Handler
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const isBedrock = selectedProvider.toLowerCase().includes('bedrock');
    const isModal = selectedProvider.toLowerCase().includes('modal');

    if (isBedrock) {
      if (!bedrockBearerToken.trim()) {
        setError('Please provide the AWS Bedrock Bearer Token.');
        return;
      }
      if (!bedrockRegion.trim()) {
        setError('Please provide the AWS Region.');
        return;
      }
    } else if (isModal) {
      if (!modalBaseUrl.trim()) {
        setError('Please provide the Modal endpoint base URL (e.g. https://<org>--<endpoint>.modal.direct).');
        return;
      }
      if (!providerApiKey.trim()) {
        setError('Please provide the Modal endpoint token/key (or enter "modal" if public).');
        return;
      }
    } else {
      if (!providerApiKey.trim()) {
        setError('Please paste the real provider API key.');
        return;
      }
    }

    try {
      setSubmitting(true);
      const payload = {
        provider: selectedProvider.toLowerCase(),
        upstream_api_key: isBedrock ? 'bedrock' : providerApiKey.trim(),
        upstream_base_url: isModal ? modalBaseUrl.trim() : undefined,
        bedrock_bearer_token: isBedrock ? bedrockBearerToken.trim() : undefined,
        bedrock_region: isBedrock ? bedrockRegion.trim() : undefined,
        keys: keyEntries.map(k => ({
          name: k.name.trim() || 'Virtual Key',
          assignee_type: k.assignee_type,
          assignee_id: k.assignee_id || null
        }))
      };

      const res = await fetch('/api/integrations/batch-generate-keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate virtual developer keys.');
      }

      setResultData(data);
      resetForm(); // Reset form to blank state on success
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const copyToClipboard = (text, type, index = null) => {
    navigator.clipboard.writeText(text);
    if (type === 'key') {
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex(null), 2000);
    } else if (type === 'env') {
      setCopiedEnv(true);
      setTimeout(() => setCopiedEnv(false), 2000);
    }
  };

  const currentProviderObj = PROVIDER_OPTIONS.find(p => p.id === selectedProvider) || PROVIDER_OPTIONS[0];

  return (
    <div className="max-w-4xl mx-auto space-y-8">

      {/* Form Container */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-6">
        <div className="border-b border-border/60 pb-4">
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-primary" />
            <span>Virtual Developer Key Generator</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Provision N virtual developer proxy keys from one upstream AI provider key in a single atomic transaction.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">

          {/* STEP 1: Provider & Upstream Key */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

              {/* Provider Selector Dropdown */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center justify-between">
                  <span>1. Select AI Provider</span>
                  <span className="text-[10px] text-muted-foreground font-normal lowercase">Universal Gateway</span>
                </label>
                <ProviderDropdown
                  selectedProvider={selectedProvider}
                  onSelectProvider={setSelectedProvider}
                />
              </div>

              {/* Real Provider API Key (Non-Bedrock) */}
              {!selectedProvider.toLowerCase().includes('bedrock') && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground uppercase tracking-wider">
                    2. Upstream Provider API Key
                  </label>
                  <input
                    type="password"
                    placeholder={currentProviderObj.placeholder}
                    value={providerApiKey}
                    onChange={(e) => setProviderApiKey(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-mono focus:outline-none focus:border-primary"
                  />
                </div>
              )}
            </div>

            {/* Modal.com Specific Endpoint URL Field */}
            {selectedProvider.toLowerCase().includes('modal') && (
              <div className="p-4 rounded-lg bg-secondary/30 border border-border space-y-2 animate-slide-in-up">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-primary" />
                    <span>Modal Endpoint Base URL</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setModalBaseUrl('https://example@gmail.com--ep-kimi-k3-server.us-west.modal.direct')}
                    className="text-[10px] font-mono text-primary hover:underline cursor-pointer"
                  >
                    Fill Shared Kimi-K3 Default
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="https://example@gmail.com--ep-kimi-k3-server.us-west.modal.direct"
                  value={modalBaseUrl}
                  onChange={(e) => setModalBaseUrl(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-mono focus:outline-none focus:border-primary"
                />
                <p className="text-[11px] text-muted-foreground">
                  Enter your custom Modal container endpoint URL, or click above to use the shared Kimi-K3 deployment.
                </p>
              </div>
            )}

            {/* AWS Bedrock Specific Fields */}
            {selectedProvider.toLowerCase().includes('bedrock') && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-lg bg-secondary/20 border border-border/50 animate-slide-in-up">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground uppercase tracking-wider">
                    2a. AWS Bedrock Bearer Token
                  </label>
                  <input
                    type="password"
                    placeholder="ABSK... (paste bearer token)"
                    value={bedrockBearerToken}
                    onChange={(e) => setBedrockBearerToken(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-mono focus:outline-none focus:border-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground uppercase tracking-wider">
                    2b. AWS Region
                  </label>
                  <input
                    type="text"
                    placeholder="us-east-1"
                    value={bedrockRegion}
                    onChange={(e) => setBedrockRegion(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-mono focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
            )}
          </div>

          {/* STEP 2: Number of Virtual Keys (N) */}
          <div className="space-y-2 pt-2 border-t border-border/50">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-foreground uppercase tracking-wider">
                3. Number of Virtual Keys to Generate (N)
              </label>
              <span className="text-xs font-mono text-primary font-bold">
                Generating {numKeys} Virtual Key(s)
              </span>
            </div>
            <input
              type="number"
              min="1"
              max="20"
              value={numKeys}
              onChange={(e) => handleNumKeysChange(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-mono font-bold focus:outline-none focus:border-primary max-w-xs"
            />
          </div>

          {/* STEP 3: Key Names & Assignees */}
          <div className="space-y-3 pt-2">
            <label className="text-xs font-bold text-foreground uppercase tracking-wider block">
              4. Key Names & Assignment Pickers
            </label>

            <div className="space-y-3">
              {keyEntries.map((entry, idx) => (
                <div key={idx} className="p-3.5 rounded-lg bg-secondary/30 border border-border/70 flex flex-col md:flex-row items-center gap-3">
                  <span className="text-xs font-mono font-bold text-muted-foreground w-8">#{idx + 1}</span>

                  {/* Virtual Key Name */}
                  <input
                    type="text"
                    placeholder={`Virtual Key Name ${idx + 1}`}
                    value={entry.name}
                    onChange={(e) => handleEntryChange(idx, 'name', e.target.value)}
                    className="flex-1 h-9 px-3 rounded-lg bg-background border border-border text-xs font-medium focus:outline-none focus:border-primary"
                  />

                  {/* Grouped Assignee Picker */}
                  <select
                    value={entry.assignee_value || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        handleEntryChange(idx, 'assignee_value', '');
                        handleEntryChange(idx, 'assignee_type', 'user');
                        handleEntryChange(idx, 'assignee_id', '');
                      } else {
                        const [type, id] = val.split(':');
                        handleEntryChange(idx, 'assignee_value', val);
                        handleEntryChange(idx, 'assignee_type', type);
                        handleEntryChange(idx, 'assignee_id', id);
                      }
                    }}
                    className="h-9 px-3 rounded-lg bg-background border border-border text-xs font-semibold focus:outline-none focus:border-primary min-w-[220px]"
                  >
                    <option value="">Unassigned (Defaults to Admin)</option>
                    {assignmentOptions.people && assignmentOptions.people.length > 0 && (
                      <optgroup label="People">
                        {assignmentOptions.people.map(p => (
                          <option key={`user:${p.id}`} value={`user:${p.id}`}>
                            {p.name} ({p.email})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {assignmentOptions.teams && assignmentOptions.teams.length > 0 && (
                      <optgroup label="Teams">
                        {assignmentOptions.teams.map(t => (
                          <option key={`team:${t.id}`} value={`team:${t.id}`}>
                            {t.name} (Team)
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Submit Action */}
          <div className="pt-4 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-6 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-extrabold flex items-center gap-2 shadow-lg shadow-primary/20 transition-all disabled:opacity-50 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{submitting ? 'Generating Virtual Keys...' : `Generate ${numKeys} Virtual Key(s)`}</span>
            </button>
          </div>

        </form>
      </div>

      {/* SUCCESS MODAL / RESULT BANNER */}
      {resultData && (
        <div className="bg-card border-2 border-emerald-500/40 rounded-xl p-6 shadow-2xl space-y-6 animate-slide-in-up">
          <div className="flex items-center justify-between border-b border-border/60 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Successfully Generated Virtual Keys!</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Created {resultData.generated_keys.length} virtual keys linked to <span className="font-mono text-primary font-bold">{selectedProvider}</span> route <code className="text-primary font-mono">{resultData.proxy_base_url}</code>
                </p>
              </div>
            </div>

            <button
              onClick={() => setResultData(null)}
              className="text-xs text-muted-foreground hover:text-foreground px-3 py-1 rounded bg-secondary border border-border"
            >
              Close
            </button>
          </div>

          {/* Generated Keys List */}
          <div className="space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Generated Virtual API Keys:</span>
            {resultData.generated_keys.map((k, idx) => (
              <div key={k.id} className="p-4 rounded-lg bg-secondary/40 border border-border space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">{k.name}</span>
                  <span className="text-muted-foreground font-mono">Assigned to: {k.assigned_to}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-background border border-border rounded-lg px-3 py-2 font-mono text-xs text-emerald-600 dark:text-emerald-400 font-bold overflow-x-auto">
                    {k.virtual_key}
                  </div>
                  <button
                    onClick={() => copyToClipboard(k.virtual_key, 'key', idx)}
                    className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all cursor-pointer"
                  >
                    {copiedIndex === idx ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedIndex === idx ? 'Copied' : 'Copy Key'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Copy-Paste Setup Instructions */}
          <div className="p-4 rounded-lg bg-background border border-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                <Terminal className="w-4 h-4" />
                <span>Copy-Paste Setup Instructions</span>
              </span>
              <button
                onClick={() => copyToClipboard(resultData.setup_instructions.env_var, 'env')}
                className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer"
              >
                {copiedEnv ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedEnv ? 'Env Copied' : 'Copy Env Var'}</span>
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-card border border-border font-mono text-xs text-foreground overflow-x-auto whitespace-pre-wrap">
              {resultData.setup_instructions.env_var}
              {'\n'}
              # Header: {resultData.setup_instructions.header}
            </pre>
          </div>

        </div>
      )}

    </div>
  );
}
