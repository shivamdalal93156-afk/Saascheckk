import React, { useState, useEffect } from 'react';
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
  Search
} from 'lucide-react';

const MODEL_GROUPS = [
  {
    provider: 'OpenAI',
    models: [
      { id: 'gpt-4o', label: 'GPT-4o (Flagship Multimodal)' },
      { id: 'gpt-4o-mini', label: 'GPT-4o-mini (Fast & Cost-Efficient)' },
      { id: 'gpt-4.1', label: 'GPT-4.1 (Advanced Reasoning)' },
      { id: 'o3', label: 'o3 (High-Reasoning Benchmark)' }
    ]
  },
  {
    provider: 'Anthropic',
    models: [
      { id: 'claude-3-5-sonnet', label: 'Claude 3.5 Sonnet (Coding & Intelligence)' },
      { id: 'claude-3-opus', label: 'Claude 3 Opus (Complex Analysis)' },
      { id: 'claude-3-5-haiku', label: 'Claude 3.5 Haiku (Ultra-Fast)' },
      { id: 'claude-sonnet-4.5', label: 'Claude Sonnet 4.5 (Next-Gen)' }
    ]
  },
  {
    provider: 'DeepSeek',
    models: [
      { id: 'deepseek-v3', label: 'DeepSeek-V3 (Open MoE Model)' },
      { id: 'deepseek-r1', label: 'DeepSeek-R1 (Reasoning Open-Source)' }
    ]
  },
  {
    provider: 'Google Gemini',
    models: [
      { id: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro (2M Context Window)' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Low-Latency)' }
    ]
  },
  {
    provider: 'OpenRouter',
    models: [
      { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
      { id: 'deepseek/deepseek-r1', label: 'DeepSeek R1' },
      { id: 'openai/gpt-4o', label: 'GPT-4o' }
    ]
  },
  {
    provider: 'Amazon Bedrock',
    models: [
      { id: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0', label: 'Claude 4.5 Sonnet (Bedrock Cross-Region)' },
      { id: 'anthropic.claude-sonnet-4-5-20250929-v1:0', label: 'Claude 4.5 Sonnet (Bedrock On-Demand)' },
      { id: 'us.anthropic.claude-haiku-4-5-20251001-v1:0', label: 'Claude 4.5 Haiku (Bedrock Cross-Region)' },
      { id: 'anthropic.claude-haiku-4-5-20251001-v1:0', label: 'Claude 4.5 Haiku (Bedrock On-Demand)' }
    ]
  }
];

export default function IntegrationsTab({ token }) {
  // Form State & Live Model Catalog State
  const [modelCatalog, setModelCatalog] = useState(MODEL_GROUPS);
  const [modelSearchQuery, setModelSearchQuery] = useState('');
  const [selectedProvider, setSelectedProvider] = useState('OpenAI');
  const [selectedModel, setSelectedModel] = useState('gpt-4o');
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

  // Compute filtered model groups based on user search input across provider names, model labels, and model IDs
  const filteredCatalog = modelCatalog.map(group => {
    if (!modelSearchQuery.trim()) return group;
    const q = modelSearchQuery.toLowerCase().trim();
    const matchingModels = group.models.filter(m => 
      m.id.toLowerCase().includes(q) || 
      (m.label || '').toLowerCase().includes(q) ||
      group.provider.toLowerCase().includes(q)
    );
    return { ...group, models: matchingModels };
  }).filter(group => group.models.length > 0);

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
    setSelectedModel('gpt-4o');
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

              {/* Model Selector grouped by provider with real-time search */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center justify-between">
                  <span>1. Select AI Model</span>
                  <span className="text-[10px] text-muted-foreground font-normal lowercase">Live Catalog</span>
                </label>
                <div className="relative mb-1.5">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-3 text-muted-foreground" />
                  <input
                    type="text"
                    value={modelSearchQuery}
                    onChange={(e) => setModelSearchQuery(e.target.value)}
                    placeholder="Search model (e.g. gpt-4o, claude, r1, kimi, bedrock)..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg bg-background border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
                  />
                </div>
                <select
                  value={selectedModel}
                  onChange={(e) => {
                    const mId = e.target.value;
                    setSelectedModel(mId);
                    const group = modelCatalog.find(g => g.models.some(m => m.id === mId));
                    if (group) setSelectedProvider(group.provider);
                  }}
                  className="w-full h-10 px-3 rounded-lg bg-background border border-border text-xs text-foreground font-semibold focus:outline-none focus:border-primary"
                >
                  {filteredCatalog.map((group) => (
                    <optgroup key={group.provider} label={group.provider}>
                      {group.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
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
