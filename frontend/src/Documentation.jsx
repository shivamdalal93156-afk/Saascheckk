import React, { useState } from 'react';
import { 
  Terminal, 
  Zap, 
  ShieldCheck, 
  Copy, 
  Check, 
  Layers, 
  Sliders, 
  Sparkles, 
  Server, 
  ArrowLeft, 
  CheckCircle2, 
  AlertCircle 
} from 'lucide-react';

export default function Documentation({ onBack, onEnterDashboard, isEmbedded = false }) {
  const [activeQuickstartTab, setActiveQuickstartTab] = useState('cursor');
  const [activeProviderTab, setActiveProviderTab] = useState('anthropic');
  const [copiedId, setCopiedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  const handleCopy = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const quickstartSnippets = {
    cursor: {
      title: 'Cursor IDE Setup',
      desc: 'Point Cursor to SaaSCheck to enable automatic prompt caching and token optimization across your team.',
      instructions: [
        'Open Cursor Settings > Models > OpenAI API Key & Anthropic API Key.',
        'Toggle "Override OpenAI Base URL" and enter: https://api.saascheck.software/proxy/openai-compatible/v1',
        'Enter your virtual developer key (e.g. sk-sc-dev-...) into the API Key field.',
        'For Anthropic Claude models, set Anthropic Base URL to: https://api.saascheck.software/proxy/anthropic-compatible'
      ],
      config: `{
  "openai.baseUrl": "https://api.saascheck.software/proxy/openai-compatible/v1",
  "openai.apiKey": "sk-sc-dev-your_virtual_key_here",
  "anthropic.baseUrl": "https://api.saascheck.software/proxy/anthropic-compatible",
  "anthropic.apiKey": "sk-sc-dev-your_virtual_key_here"
}`
    },
    claudeCode: {
      title: 'Claude Code CLI Setup',
      desc: 'Export environment variables to route Anthropic Claude Code commands through SaaSCheck with prompt caching.',
      instructions: [
        'Export ANTHROPIC_BASE_URL to point to SaaSCheck proxy.',
        'Set ANTHROPIC_API_KEY to your virtual developer key.',
        'Run claude code commands as normal.'
      ],
      config: `# Add to ~/.bashrc or ~/.zshrc
export ANTHROPIC_BASE_URL="https://api.saascheck.software/proxy/anthropic-compatible"
export ANTHROPIC_API_KEY="sk-sc-dev-your_virtual_key_here"

# Execute Claude Code
claude`
    },
    opencode: {
      title: 'OpenCode / Continue / Aider Setup',
      desc: 'Connect AI coding extensions using OpenAI or Anthropic compatible proxy URLs.',
      instructions: [
        'Open your config.json / .aider.conf.yml.',
        'Set api_base / baseURL to https://api.saascheck.software/proxy/openai-compatible/v1.',
        'Set your api_key to your sk-sc-dev-... key.'
      ],
      config: `# Continue / OpenCode config.json
{
  "models": [
    {
      "title": "SaaSCheck Proxy - Claude 3.5 Sonnet",
      "provider": "anthropic",
      "model": "claude-3-5-sonnet-20241022",
      "apiBase": "https://api.saascheck.software/proxy/anthropic-compatible",
      "apiKey": "sk-sc-dev-your_virtual_key_here"
    },
    {
      "title": "SaaSCheck Proxy - GPT-4o",
      "provider": "openai",
      "model": "gpt-4o",
      "apiBase": "https://api.saascheck.software/proxy/openai-compatible/v1",
      "apiKey": "sk-sc-dev-your_virtual_key_here"
    }
  ]
}`
    },
    python: {
      title: 'Python SDK Integration',
      desc: 'Drop-in replacement for the official openai or anthropic Python packages.',
      instructions: [
        'Import standard OpenAI or Anthropic client.',
        'Pass base_url and api_key pointing to SaaSCheck.'
      ],
      config: `# OpenAI SDK
from openai import OpenAI

client = OpenAI(
    base_url="https://api.saascheck.software/proxy/openai-compatible/v1",
    api_key="sk-sc-dev-your_virtual_key_here"
)

response = client.chat.completions.create(
    model="gpt-4o",
    messages=[{"role": "user", "content": "Refactor this function..."}]
)
print(response.choices[0].message.content)

# Anthropic SDK
import anthropic

client = anthropic.Anthropic(
    base_url="https://api.saascheck.software/proxy/anthropic-compatible",
    api_key="sk-sc-dev-your_virtual_key_here"
)

message = client.messages.create(
    model="claude-3-5-sonnet-20241022",
    max_tokens=1024,
    messages=[{"role": "user", "content": "Write unit tests"}]
)`
    },
    nodejs: {
      title: 'Node.js / TypeScript SDK Integration',
      desc: 'Use official npm packages with zero custom wrappers.',
      instructions: [
        'Instantiate OpenAI or Anthropic class with custom baseURL.',
        'Use standard streaming and completion methods.'
      ],
      config: `import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';

// OpenAI Client
const openai = new OpenAI({
  baseURL: 'https://api.saascheck.software/proxy/openai-compatible/v1',
  apiKey: 'sk-sc-dev-your_virtual_key_here'
});

const completion = await openai.chat.completions.create({
  model: 'gpt-4o',
  messages: [{ role: 'user', content: 'Generate schema migration' }],
  stream: true
});

// Anthropic Client
const anthropic = new Anthropic({
  baseURL: 'https://api.saascheck.software/proxy/anthropic-compatible',
  apiKey: 'sk-sc-dev-your_virtual_key_here'
});

const stream = await anthropic.messages.create({
  model: 'claude-3-5-sonnet-20241022',
  max_tokens: 1000,
  messages: [{ role: 'user', content: 'Audit security rules' }]
});`
    },
    curl: {
      title: 'cURL / Direct REST API',
      desc: 'Standard HTTP REST request with streaming Server-Sent Events (SSE).',
      instructions: [
        'Send POST request to proxy endpoint with your virtual developer key in the Authorization header.',
        'Add stream: true for live token streaming.'
      ],
      config: `# OpenAI-Compatible Route
curl https://api.saascheck.software/proxy/openai-compatible/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer sk-sc-dev-your_virtual_key_here" \\
  -d '{
    "model": "gpt-4o",
    "messages": [{"role": "user", "content": "Hello SaaSCheck"}],
    "stream": false
  }'

# Anthropic-Compatible Route
curl https://api.saascheck.software/proxy/anthropic-compatible/v1/messages \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: sk-sc-dev-your_virtual_key_here" \\
  -H "anthropic-version: 2023-06-01" \\
  -d '{
    "model": "claude-3-5-sonnet-20241022",
    "max_tokens": 1024,
    "messages": [{"role": "user", "content": "Explain async await"}]
  }'`
    }
  };

  const providerEndpoints = {
    anthropic: {
      name: 'Anthropic Claude',
      path: '/proxy/anthropic-compatible/v1/messages',
      headers: [
        { key: 'x-api-key', val: 'sk-sc-dev-...' },
        { key: 'anthropic-version', val: '2023-06-01' },
        { key: 'Content-Type', val: 'application/json' }
      ],
      modelNote: 'Any current or future model from Anthropic works — SaaSCheck does not restrict or validate model names, it forwards exactly what you send.',
      exampleModels: [
        'claude-3-7-sonnet-20250219',
        'claude-3-5-sonnet-20241022',
        'claude-3-5-haiku-20241022'
      ],
      features: 'Automatic 4-block cache breakpoint alignment, 90% discount on cached tokens, stream SSE.'
    },
    openai: {
      name: 'OpenAI',
      path: '/proxy/openai-compatible/v1/chat/completions',
      headers: [
        { key: 'Authorization', val: 'Bearer sk-sc-dev-...' },
        { key: 'Content-Type', val: 'application/json' }
      ],
      modelNote: 'Any model available on your OpenAI account (including fine-tuned models) works verbatim with zero allowlist restrictions.',
      exampleModels: [
        'gpt-4o',
        'gpt-4o-mini',
        'o3-mini',
        'o1'
      ],
      features: 'Full OpenAI schema compatibility, exact semantic caching, streaming chunks.'
    },
    gemini: {
      name: 'Google Gemini',
      path: '/proxy/gemini-compatible/v1beta/models/{model}:generateContent',
      headers: [
        { key: 'x-goog-api-key', val: 'sk-sc-dev-...' },
        { key: 'Content-Type', val: 'application/json' }
      ],
      modelNote: 'Any Google Gemini model string in the URL path or body is passed through directly to the Google Generative Language API.',
      exampleModels: [
        'gemini-3.6-flash',
        'gemini-3.1-pro-preview',
        'gemini-2.5-flash'
      ],
      features: 'Automatic context cache injection, Google REST & streaming API mirror.'
    },
    deepseek: {
      name: 'DeepSeek',
      path: '/proxy/openai-compatible/v1/chat/completions',
      headers: [
        { key: 'Authorization', val: 'Bearer sk-sc-dev-...' },
        { key: 'Content-Type', val: 'application/json' }
      ],
      modelNote: 'All DeepSeek chat and reasoning models pass directly through the OpenAI-compatible proxy with zero gating.',
      exampleModels: [
        'deepseek-chat',
        'deepseek-reasoner',
        'deepseek-v3'
      ],
      features: 'Reasoning token telemetry tracking, OpenAI API compatibility.'
    },
    moonshot: {
      name: 'Moonshot / Kimi',
      path: '/proxy/openai-compatible/v1/chat/completions',
      headers: [
        { key: 'Authorization', val: 'Bearer sk-sc-dev-...' },
        { key: 'Content-Type', val: 'application/json' }
      ],
      modelNote: 'All Moonshot AI and Kimi context window models pass through verbatim to the upstream endpoint.',
      exampleModels: [
        'moonshot-v1-8k',
        'moonshot-v1-32k',
        'moonshot-v1-128k'
      ],
      features: 'Long-context optimization, direct pass-through.'
    },
    bedrock: {
      name: 'AWS Bedrock',
      path: '/proxy/bedrock-compatible/model/{modelId}/invoke',
      headers: [
        { key: 'Authorization', val: 'Bearer sk-sc-dev-...' },
        { key: 'Content-Type', val: 'application/json' }
      ],
      modelNote: 'Any valid AWS Bedrock model ID works. As an optional convenience shortcut, common aliases (e.g. claude-3-5-sonnet-20241022) automatically resolve to full Bedrock model IDs, but you can also pass any Bedrock ARN directly.',
      exampleModels: [
        'anthropic.claude-3-5-sonnet-20241022-v2:0',
        'anthropic.claude-3-haiku-20240307-v1:0',
        'amazon.titan-text-express-v1',
        'meta.llama3-70b-instruct-v1:0'
      ],
      features: 'AWS IAM Bearer token mapping, 30s timeout protection, event-stream decoding.'
    }
  };

  return (
    <div className={`text-gray-100 ${isEmbedded ? '' : 'min-h-screen bg-[#0A0A0A] p-4 sm:p-8'}`}>
      <div className="max-w-6xl mx-auto space-y-10">
        
        {/* Top Header Bar */}
        {!isEmbedded && (
          <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-[#262626]">
            <div className="flex items-center gap-3">
              {onBack && (
                <button
                  onClick={onBack}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-colors cursor-pointer"
                  title="Back"
                >
                  <ArrowLeft size={18} />
                </button>
              )}
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-xl text-white tracking-tight">SaaSCheck</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                    DEVELOPER DOCS
                  </span>
                </div>
                <p className="text-xs text-gray-400">Production reverse proxy for AI tools & engineering teams</p>
              </div>
            </div>

            {onEnterDashboard && (
              <button
                onClick={onEnterDashboard}
                className="px-4 py-2 rounded-lg bg-white text-black font-semibold text-xs hover:bg-gray-200 transition-colors cursor-pointer shadow-sm ml-auto sm:ml-0"
              >
                Enter Dashboard
              </button>
            )}
          </header>
        )}

        {/* Hero Concept Section */}
        <section className="bg-gradient-to-br from-[#121212] to-[#181818] border border-[#262626] rounded-2xl p-6 sm:p-8 shadow-xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="relative z-10 space-y-4 max-w-3xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-gray-300">
              <Zap size={14} className="text-amber-400" />
              <span>Zero Markup • Pass-Through Pricing • 100% BYOK</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
              What is SaaSCheck?
            </h1>
            <p className="text-sm sm:text-base text-gray-300 leading-relaxed">
              SaaSCheck is an intelligent, low-latency reverse proxy for AI coding assistants (Cursor, Claude Code, OpenCode) and custom LLM applications. 
              Instead of paying marked-up token fees or building custom caching infrastructure, your team routes traffic through SaaSCheck with a single config line.
            </p>
            
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-black/40 border border-white/10">
                <ShieldCheck className="text-emerald-400 mb-2" size={20} />
                <h4 className="text-sm font-semibold text-white">Bring Your Own Key (BYOK)</h4>
                <p className="text-xs text-gray-400 mt-1">Upstream keys are encrypted at rest with AES-256 and only decrypted in-memory during requests.</p>
              </div>

              <div className="p-4 rounded-xl bg-black/40 border border-white/10">
                <Sparkles className="text-indigo-400 mb-2" size={20} />
                <h4 className="text-sm font-semibold text-white">20-25% Verifiable Savings</h4>
                <p className="text-xs text-gray-400 mt-1">Automatic prompt cache alignment and diff compaction slash token volume before reaching the LLM.</p>
              </div>

              <div className="p-4 rounded-xl bg-black/40 border border-white/10">
                <Layers className="text-sky-400 mb-2" size={20} />
                <h4 className="text-sm font-semibold text-white">Virtual Developer Keys</h4>
                <p className="text-xs text-gray-400 mt-1">Provision isolated <code className="text-sky-300">sk-sc-dev-...</code> keys per engineer with granular budget caps and loop alerts.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Quick Setup Section */}
        <section className="bg-gradient-to-br from-[#121212] to-[#161616] border border-[#262626] rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-400 font-semibold">
              <Zap size={14} className="text-indigo-400" />
              <span>Automated Setup</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Quick Setup
            </h2>
            <p className="text-sm text-gray-300">
              Run one command, paste your dev key when prompted, restart your terminal.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Mac/Linux */}
            <div className="bg-[#0e0e0e] border border-[#262626] rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-300">Mac/Linux:</span>
                <button
                  onClick={() => handleCopy('curl -s https://www.saascheck.software/install.sh | bash', 'quick-mac')}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs text-gray-300 hover:text-white transition-colors cursor-pointer border border-white/10"
                >
                  {copiedId === 'quick-mac' ? (
                    <>
                      <Check size={12} className="text-emerald-400" />
                      <span className="text-emerald-400 font-semibold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy size={12} />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="font-mono text-xs p-3 bg-black/60 border border-white/5 rounded-lg text-emerald-400 overflow-x-auto">
                <code>curl -s https://www.saascheck.software/install.sh | bash</code>
              </pre>
            </div>

            {/* Windows (PowerShell) */}
            <div className="bg-[#0e0e0e] border border-[#262626] rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-300">Windows (PowerShell):</span>
                <button
                  onClick={() => handleCopy('irm https://www.saascheck.software/install.ps1 | iex', 'quick-win')}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs text-gray-300 hover:text-white transition-colors cursor-pointer border border-white/10"
                >
                  {copiedId === 'quick-win' ? (
                    <>
                      <Check size={12} className="text-emerald-400" />
                      <span className="text-emerald-400 font-semibold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy size={12} />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="font-mono text-xs p-3 bg-black/60 border border-white/5 rounded-lg text-emerald-400 overflow-x-auto">
                <code>irm https://www.saascheck.software/install.ps1 | iex</code>
              </pre>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-2 text-xs text-gray-300 leading-relaxed">
            <p className="font-semibold text-white">
              Tip: Set the SAASCHECK_KEY environment variable to skip prompts in automated or CI workflows:
            </p>
            <div className="space-y-1.5 font-mono text-[11px] text-emerald-400/90 pl-1">
              <div><span className="text-gray-400 font-sans font-medium">Mac/Linux:</span> <code>export SAASCHECK_KEY="sk-sc-dev-xxxx" &amp;&amp; curl -fsSL https://www.saascheck.software/install.sh | bash</code></div>
              <div><span className="text-gray-400 font-sans font-medium">Windows:</span> <code>$env:SAASCHECK_KEY="sk-sc-dev-xxxx"; irm https://www.saascheck.software/install.ps1 | iex</code></div>
            </div>
            <p className="pt-1">
              This detects Claude Code, OpenCode, and Codex CLI if installed and configures them automatically — it only edits the SaaSCheck-related fields in your config, nothing else is touched or overwritten. If you were previously signed into a personal Claude subscription, run <code className="px-1.5 py-0.5 rounded bg-black/60 text-indigo-300 font-mono">/logout</code> inside claude once afterward.
            </p>
            <p className="text-gray-400 font-medium">
              Prefer to see exactly what's happening? Manual steps for each tool are below.
            </p>
          </div>
        </section>

        {/* Interactive Quickstart Section */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Terminal className="text-indigo-400" size={20} />
                Developer Quickstart
              </h2>
              <p className="text-xs text-gray-400">Select your tool or framework to view the 30-second setup guide</p>
            </div>
            
            {/* Quickstart Tabs */}
            <div className="flex flex-wrap gap-1 p-1 bg-[#121212] border border-[#262626] rounded-xl">
              {[
                { id: 'cursor', label: 'Cursor IDE' },
                { id: 'claudeCode', label: 'Claude Code CLI' },
                { id: 'opencode', label: 'OpenCode / Continue' },
                { id: 'python', label: 'Python SDK' },
                { id: 'nodejs', label: 'Node.js / TS' },
                { id: 'curl', label: 'cURL / REST' }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveQuickstartTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeQuickstartTab === tab.id
                      ? 'bg-white text-black shadow-sm'
                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-[#121212] border border-[#262626] rounded-2xl p-6 shadow-xl">
            {/* Instructions list */}
            <div className="lg:col-span-5 space-y-4">
              <h3 className="text-base font-bold text-white">
                {quickstartSnippets[activeQuickstartTab].title}
              </h3>
              <p className="text-xs text-gray-300 leading-relaxed">
                {quickstartSnippets[activeQuickstartTab].desc}
              </p>

              <div className="space-y-2.5 pt-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-gray-400 font-semibold">Steps to connect:</span>
                {quickstartSnippets[activeQuickstartTab].instructions.map((step, idx) => (
                  <div key={idx} className="flex items-start gap-2.5 text-xs text-gray-300">
                    <span className="flex-shrink-0 w-5 h-5 rounded-full bg-white/5 border border-white/10 text-[10px] font-mono font-bold flex items-center justify-center text-indigo-400">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </div>
                ))}
              </div>

              <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/20 text-xs text-amber-200/90 flex items-start gap-2">
                <AlertCircle size={16} className="text-amber-400 flex-shrink-0 mt-0.5" />
                <span>Need a virtual key? Generate one instantly from your SaaSCheck <strong>Developer Portal</strong>.</span>
              </div>
            </div>

            {/* Code snippet block */}
            <div className="lg:col-span-7 flex flex-col">
              <div className="flex items-center justify-between px-4 py-2.5 bg-[#181818] rounded-t-xl border border-b-0 border-[#262626]">
                <span className="text-xs font-mono text-gray-400 font-semibold">Configuration Snippet</span>
                <button
                  onClick={() => handleCopy(quickstartSnippets[activeQuickstartTab].config, 'quickstart')}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs text-gray-300 hover:text-white transition-colors cursor-pointer border border-white/10"
                >
                  {copiedId === 'quickstart' ? (
                    <>
                      <Check size={12} className="text-emerald-400" />
                      <span className="text-emerald-400 font-semibold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy size={12} />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="flex-1 font-mono text-xs p-4 bg-[#0e0e0e] border border-[#262626] rounded-b-xl overflow-x-auto text-emerald-400 leading-relaxed">
                <code>{quickstartSnippets[activeQuickstartTab].config}</code>
              </pre>
            </div>
          </div>
        </section>

        {/* Supported Upstream Providers & Routes */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Server className="text-indigo-400" size={20} />
              Supported Upstream Providers & Endpoints
            </h2>
            <p className="text-xs text-gray-400">Live reverse proxy endpoints verified against production routes in SaaSCheck</p>
          </div>

          {/* Provider selector */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
            {Object.entries(providerEndpoints).map(([key, provider]) => (
              <button
                key={key}
                onClick={() => setActiveProviderTab(key)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  activeProviderTab === key
                    ? 'bg-indigo-500/10 border-indigo-500/50 text-white shadow-lg'
                    : 'bg-[#121212] border-[#262626] text-gray-400 hover:text-white hover:border-[#404040]'
                }`}
              >
                <div className="text-xs font-bold text-white truncate">{provider.name}</div>
                <div className="text-[10px] text-gray-400 truncate mt-0.5">Pass-Through</div>
              </button>
            ))}
          </div>

          {/* Provider Route Details Card */}
          <div className="bg-[#121212] border border-[#262626] rounded-2xl p-6 space-y-6 shadow-xl">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#262626]">
              <div>
                <span className="text-xs font-mono text-indigo-400 font-semibold uppercase">Proxy Endpoint</span>
                <div className="flex items-center gap-2 mt-1">
                  <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    POST
                  </span>
                  <code className="text-sm font-mono text-white font-semibold">
                    https://api.saascheck.software{providerEndpoints[activeProviderTab].path}
                  </code>
                </div>
              </div>

              <button
                onClick={() => handleCopy(`https://api.saascheck.software${providerEndpoints[activeProviderTab].path}`, 'endpoint')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-gray-300 hover:text-white border border-white/10 transition-colors self-start md:self-auto cursor-pointer"
              >
                {copiedId === 'endpoint' ? (
                  <>
                    <Check size={14} className="text-emerald-400" />
                    <span className="text-emerald-400 font-semibold">Copied URL</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} />
                    <span>Copy Full URL</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Required Headers */}
              <div className="space-y-2">
                <span className="text-xs font-mono uppercase tracking-wider text-gray-400 font-semibold">Required Request Headers</span>
                <div className="space-y-1.5">
                  {providerEndpoints[activeProviderTab].headers.map((h, i) => (
                    <div key={i} className="flex items-center justify-between p-2.5 rounded-lg bg-black/40 border border-white/5 font-mono text-xs">
                      <span className="text-sky-300">{h.key}:</span>
                      <span className="text-gray-300">{h.val}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Model Pass-Through & Examples */}
              <div className="space-y-2">
                <span className="text-xs font-mono uppercase tracking-wider text-gray-400 font-semibold">Model Compatibility (Verbatim Pass-Through)</span>
                <div className="p-3.5 rounded-lg bg-black/40 border border-white/5 space-y-2.5">
                  <p className="text-xs text-gray-300 leading-relaxed">
                    {providerEndpoints[activeProviderTab].modelNote}
                  </p>
                  <div>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-gray-400 block mb-1.5 font-semibold">Labeled Examples:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {providerEndpoints[activeProviderTab].exampleModels.map((m, i) => (
                        <span key={i} className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-xs font-mono text-emerald-400">
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Feature Callout */}
            <div className="p-4 rounded-xl bg-indigo-500/5 border border-indigo-500/20 text-xs text-indigo-200 flex items-start gap-2.5">
              <Zap size={16} className="text-indigo-400 flex-shrink-0 mt-0.5" />
              <span><strong>Optimization Behavior:</strong> {providerEndpoints[activeProviderTab].features}</span>
            </div>
          </div>
        </section>

        {/* Automatic vs. Toggleable Optimizations Matrix */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Sliders className="text-indigo-400" size={20} />
              Optimization Engine: Automatic vs. Toggleable
            </h2>
            <p className="text-xs text-gray-400">Understand what SaaSCheck runs automatically on every request versus what you control</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Automatic Card */}
            <div className="bg-[#121212] border border-[#262626] rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#262626]">
                <span className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                  <CheckCircle2 size={18} />
                </span>
                <div>
                  <h3 className="text-base font-bold text-white">Automatic (Always Active)</h3>
                  <p className="text-[11px] text-gray-400">Zero configuration required. Runs on all virtual dev keys.</p>
                </div>
              </div>

              <div className="space-y-3 pt-2">
                <div className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>1. Exact & Semantic Response Cache</span>
                    <span className="text-[10px] font-mono text-emerald-400">100% Token Discount</span>
                  </div>
                  <p className="text-xs text-gray-400">Instant cache return for identical queries or semantically matched assistant responses, completely bypassing upstream latency.</p>
                </div>

                <div className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>2. Cache-Breakpoint Alignment</span>
                    <span className="text-[10px] font-mono text-emerald-400">90% Input Discount</span>
                  </div>
                  <p className="text-xs text-gray-400">Injects provider-native prompt caching headers (Anthropic 4-block cache points, Gemini context caching).</p>
                </div>

                <div className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>3. Diff-Based Context Compaction</span>
                    <span className="text-[10px] font-mono text-emerald-400">20-40% Token Cut</span>
                  </div>
                  <p className="text-xs text-gray-400">Automatically dedupes unchanged file buffers across multi-turn agent conversations.</p>
                </div>

                <div className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>4. Runaway Loop Detection</span>
                    <span className="text-[10px] font-mono text-emerald-400">Budget Guard</span>
                  </div>
                  <p className="text-xs text-gray-400">Detects and halts recursive tool-call death spirals in real time before burning monthly budget.</p>
                </div>
              </div>
            </div>

            {/* Toggleable Card */}
            <div className="bg-[#121212] border border-[#262626] rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#262626]">
                <span className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400">
                  <Sliders size={18} />
                </span>
                <div>
                  <h3 className="text-base font-bold text-white">Toggleable (Customer-Controlled)</h3>
                  <p className="text-[11px] text-gray-400">Configured via Developer Portal & Workspace Governance</p>
                </div>
              </div>

              <div className="space-y-3 pt-2">
                <div className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>1. Intelligent Model Auto-Routing</span>
                    <span className="text-[10px] font-mono text-indigo-400">Optional</span>
                  </div>
                  <p className="text-xs text-gray-400">Routes simple commodity tasks (formatting, boilerplate) to cheaper models while guaranteeing your quality floor.</p>
                </div>

                <div className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>2. Workspace Budget Thresholds & Traffic Blocking</span>
                    <span className="text-[10px] font-mono text-indigo-400">Configurable</span>
                  </div>
                  <p className="text-xs text-gray-400">Configure monthly organization spending caps with Alert-Only or Hard-Traffic-Block enforcement modes.</p>
                </div>

                <div className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>3. Team Route Mapping</span>
                    <span className="text-[10px] font-mono text-indigo-400">Configurable</span>
                  </div>
                  <p className="text-xs text-gray-400">Map multiple upstream provider keys to separate teams (Frontend, Backend, ML) with dedicated usage reports.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

      </div>
    </div>
  );
}
