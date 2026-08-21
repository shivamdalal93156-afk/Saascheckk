import React, { useState, useEffect, useRef } from 'react';
import {
  HardDrive,
  Key,
  Layers,
  PlusCircle,
  Trash2,
  Copy,
  Check,
  Loader2,
  Sparkles,
  CheckCircle2,
  Terminal,
  ShieldCheck,
  Users,
  User,
  ArrowRight,
  Search,
  ChevronDown
} from 'lucide-react';

const MODEL_GROUPS = [
  {
    provider: 'OpenAI',
    models: [
      { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol (Flagship Reasoning & Coding)' },
      { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra (High-Throughput Reasoning)' },
      { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna (Lightweight Fast Tier)' },
      { id: 'gpt-4o', label: 'GPT-4o (Legacy Multimodal)' },
      { id: 'gpt-4o-mini', label: 'GPT-4o-mini (Legacy Cost-Efficient)' },
      { id: 'o3', label: 'o3 (Legacy Reasoning Benchmark)' }
    ]
  },
  {
    provider: 'Anthropic',
    models: [
      { id: 'claude-opus-5', label: 'Claude Opus 5 (Heavyweight Reasoning & Analysis)' },
      { id: 'claude-sonnet-5', label: 'Claude Sonnet 5 (Coding & Agentic Intelligence)' },
      { id: 'claude-3-5-sonnet', label: 'Claude 3.5 Sonnet (Legacy Coding)' },
      { id: 'claude-3-5-haiku', label: 'Claude 3.5 Haiku (Legacy Fast)' },
      { id: 'claude-3-opus', label: 'Claude 3 Opus (Legacy Analysis)' }
    ]
  },
  {
    provider: 'Google Gemini',
    models: [
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview (Deep Reasoning)' },
      { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Fast Multimodal)' },
      { id: 'gemini-3.7-flash', label: 'Gemini 3.7 Flash (Low-Latency High-Efficiency)' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Legacy)' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Legacy)' }
    ]
  },
  {
    provider: 'DeepSeek',
    models: [
      { id: 'deepseek-v4-pro', label: 'DeepSeek-V4 Pro (High-Tier Reasoning)' },
      { id: 'deepseek-v4-flash', label: 'DeepSeek-V4 Flash (Ultra-Fast MoE)' },
      { id: 'deepseek-chat', label: 'DeepSeek-Chat (General MoE)' },
      { id: 'deepseek-reasoner', label: 'DeepSeek-Reasoner (R1 Reasoning)' }
    ]
  },
  {
    provider: 'GLM (Zhipu)',
    models: [
      { id: 'glm-5.2', label: 'GLM-5.2 (Flagship Bilingual & Coding)' },
      { id: 'glm-4.7-flash', label: 'GLM-4.7 Flash (Fast Bilingual)' }
    ]
  },
  {
    provider: 'Kimi (Moonshot)',
    models: [
      { id: 'kimi-k2.7-code', label: 'Kimi K2.7 Code (Coding Specialized)' },
      { id: 'kimi-k2.6', label: 'Kimi K2.6 (High-Context General)' },
      { id: 'moonshotai/Kimi-K3', label: 'Kimi K3 (Flagship Reasoning)' }
    ]
  },
  {
    provider: 'Amazon Bedrock',
    models: [
      { id: 'us.anthropic.claude-opus-5-20260723-v1:0', label: 'Claude Opus 5 (Bedrock Cross-Region)' },
      { id: 'anthropic.claude-opus-5-20260723-v1:0', label: 'Claude Opus 5 (Bedrock On-Demand)' },
      { id: 'us.anthropic.claude-sonnet-4-5-v1:0', label: 'Claude 4.5 Sonnet (Bedrock Cross-Region)' },
      { id: 'us.anthropic.claude-3-5-sonnet-20241022-v2:0', label: 'Claude 3.5 Sonnet v2 (Bedrock)' }
    ]
  },
  {
    provider: 'Modal.com',
    models: [
      { id: 'moonshotai/Kimi-K3', label: 'Kimi K3 (Modal Shared Endpoint)' }
    ]
  },
  {
    provider: 'OpenRouter',
    models: [
      { id: 'openai/gpt-5.6-sol', label: 'GPT-5.6 Sol' },
      { id: 'anthropic/claude-sonnet-5', label: 'Claude Sonnet 5' },
      { id: 'deepseek/deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
      { id: 'z-ai/glm-5.2', label: 'GLM-5.2' }
    ]
  }
];

function SearchableModelCombobox({ modelCatalog, selectedModel, onSelectModel }) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const comboboxRef = useRef(null);
  const searchInputRef = useRef(null);

  // Find currently selected model object & provider
  const allModels = modelCatalog.flatMap(g => g.models.map(m => ({ ...m, provider: g.provider })));
  const selectedObj = allModels.find(m => m.id === selectedModel) || { id: selectedModel, label: selectedModel, provider: 'AI' };

  // Handle click-outside to close panel
  useEffect(() => {
    function handleClickOutside(event) {
      if (comboboxRef.current && !comboboxRef.current.contains(event.target)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Handle Escape key to close
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && isOpen) {
        setIsOpen(false);
        setSearchQuery('');
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Auto-focus search input when panel opens
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isOpen]);

  // Filter catalog by searchQuery
  const filteredGroups = modelCatalog.map(group => {
    if (!searchQuery.trim()) return group;
    const q = searchQuery.toLowerCase().trim();
    const matching = group.models.filter(m =>
      m.id.toLowerCase().includes(q) ||
      (m.label || '').toLowerCase().includes(q) ||
      group.provider.toLowerCase().includes(q)
    );
    return { ...group, models: matching };
  }).filter(group => group.models.length > 0);

  return (
    <div className="relative w-full" ref={comboboxRef}>
      {/* Closed State Button (looks like a standard dropdown) */}
      <button
        type="button"
        onClick={() => {
          setIsOpen(!isOpen);
          if (!isOpen) setSearchQuery('');
        }}
        className="w-full h-10 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-semibold flex items-center justify-between focus:outline-none focus:border-primary shadow-sm hover:bg-accent/40 transition-colors"
      >
        <span className="truncate pr-2">
          <span className="text-muted-foreground mr-1.5 font-normal">[{selectedObj.provider}]</span>
          {selectedObj.label}
        </span>
        <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Opened Dropdown Panel */}
      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-1 rounded-xl bg-card border border-border shadow-xl overflow-hidden max-h-80 flex flex-col animate-in fade-in-50 zoom-in-95">
          {/* Search Input (First item inside opened panel) */}
          <div className="p-2 border-b border-border/80 bg-background/90 backdrop-blur-sm sticky top-0 z-10">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Type to filter models in real time..."
                className="w-full h-8 pl-8 pr-3 rounded-md bg-background border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Grouped Options List */}
          <div className="overflow-y-auto p-1.5 space-y-2 text-xs">
            {filteredGroups.length === 0 ? (
              <div className="p-4 text-center text-muted-foreground text-xs font-normal">
                No matching models found for "{searchQuery}".
              </div>
            ) : (
              filteredGroups.map(group => (
                <div key={group.provider} className="space-y-1">
                  <div className="px-2 py-1 text-[10px] font-bold text-muted-foreground uppercase tracking-wider bg-accent/30 rounded">
                    {group.provider}
                  </div>
                  <div className="space-y-0.5">
                    {group.models.map(m => {
                      const isSelected = m.id === selectedModel;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onSelectModel(m.id, group.provider);
                            setIsOpen(false);
                            setSearchQuery('');
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between transition-colors ${
                            isSelected
                              ? 'bg-primary/15 text-primary font-bold'
                              : 'hover:bg-accent/60 text-foreground font-medium'
                          }`}
                        >
                          <span className="truncate pr-2">{m.label}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function IntegrationsTab({ token }) {
  // Form State & Live Model Catalog State
  const [modelCatalog, setModelCatalog] = useState(MODEL_GROUPS);
  const [selectedProvider, setSelectedProvider] = useState('OpenAI');
  const [selectedModel, setSelectedModel] = useState('gpt-5.6-sol');
  const [providerApiKey, setProviderApiKey] = useState('');
  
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

  // Fetch live model catalog from backend API (/api/models/catalog)
  useEffect(() => {
    async function loadModelCatalog() {
      try {
        const res = await fetch('/api/models/catalog', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            setModelCatalog(data);
          }
        }
      } catch (err) {
        console.error('Error fetching live model catalog:', err);
      }
    }
    if (token) loadModelCatalog();
  }, [token]);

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

  // Handle changes to provider dropdown
  const handleProviderChange = (prov) => {
    setSelectedProvider(prov);
    const group = modelCatalog.find(g => g.provider === prov);
    if (group && group.models.length > 0) {
      setSelectedModel(group.models[0].id);
    }
  };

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
    setSelectedModel('gpt-5.6-sol');
    setProviderApiKey('');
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

    if (isBedrock) {
      if (!bedrockBearerToken.trim()) {
        setError('Please provide the AWS Bedrock Bearer Token.');
        return;
      }
      if (!bedrockRegion.trim()) {
        setError('Please provide the AWS Region.');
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
        model: selectedModel,
        upstream_api_key: isBedrock ? 'bedrock' : providerApiKey.trim(),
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

          {/* STEP 1 & 2: Provider, Model & Real API Key */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

              {/* Model Selector searchable combobox */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center justify-between">
                  <span>1. Select AI Model</span>
                  <span className="text-[10px] text-muted-foreground font-normal lowercase">Live Catalog</span>
                </label>
                <SearchableModelCombobox
                  modelCatalog={modelCatalog}
                  selectedModel={selectedModel}
                  onSelectModel={(mId, prov) => {
                    setSelectedModel(mId);
                    setSelectedProvider(prov);
                  }}
                />
              </div>

              {/* Real Provider API Key (only shown for non-Bedrock) */}
              {!selectedProvider.toLowerCase().includes('bedrock') && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground uppercase tracking-wider">
                    2. Real Upstream Provider API Key
                  </label>
                  <input
                    type="password"
                    placeholder="Paste real provider key (e.g. sk-proj-... or sk-ant-...)"
                    value={providerApiKey}
                    onChange={(e) => setProviderApiKey(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-mono focus:outline-none focus:border-primary"
                  />
                </div>
              )}
            </div>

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

          {/* STEP 3: Number of Virtual Keys (N) */}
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

          {/* STEP 4: Dynamic N Key Names & Assignees */}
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
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Successfully Generated Virtual Keys!</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Created {resultData.generated_keys.length} virtual keys linked to proxy route <code className="text-primary font-mono">{resultData.proxy_base_url}</code>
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
                  <div className="flex-1 bg-background border border-border rounded-lg px-3 py-2 font-mono text-xs text-emerald-400 font-bold overflow-x-auto">
                    {k.virtual_key}
                  </div>
                  <button
                    onClick={() => copyToClipboard(k.virtual_key, 'key', idx)}
                    className="px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all"
                  >
                    {copiedIndex === idx ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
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
                className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
              >
                {copiedEnv ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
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
