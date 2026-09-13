import React, { useState } from 'react';
import { Terminal, Copy, Check, ExternalLink } from 'lucide-react';

/**
 * SetupInstructionsCard component.
 * Renders cross-platform setup instructions for virtual developer proxy keys.
 *
 * @param {Object} props
 * @param {string} props.virtualKey - The virtual API key string (sk-sc-dev-...)
 * @param {string} [props.provider] - 'anthropic', 'openai', 'bedrock', 'gemini'
 * @param {string} [props.proxyBaseUrl] - Optional proxy base URL override
 * @param {string} [props.title] - Custom card title (default: "Setup Instructions")
 * @param {string} [props.subtitle] - Custom subtitle
 * @param {Array} [props.allKeys] - Optional array of all generated keys [{ id, name, assigned_to, virtual_key }] to allow key switching
 * @param {string} [props.selectedKeyId] - Controlled selected key ID if allKeys provided
 * @param {Function} [props.onSelectKey] - Callback when key is changed
 */
export default function SetupInstructionsCard({
  virtualKey = '',
  provider = 'anthropic',
  proxyBaseUrl = '',
  title = 'Setup Instructions',
  subtitle = 'Quickly configure your local environment, terminal, or IDE to route requests through SaaSCheck.',
  allKeys = [],
  selectedKeyId,
  onSelectKey
}) {
  const [activeTab, setActiveTab] = useState('cmd');
  const [copied, setCopied] = useState(false);
  const [copiedQuick, setCopiedQuick] = useState(null);
  const [localKeyIndex, setLocalKeyIndex] = useState(0);

  const handleCopyCommand = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedQuick(id);
    setTimeout(() => setCopiedQuick(null), 2000);
  };

  const effectiveKey = allKeys.length > 0
    ? (allKeys.find(k => k.id === selectedKeyId)?.virtual_key || allKeys[localKeyIndex]?.virtual_key || virtualKey)
    : virtualKey;

  // Resolve clean host base URL
  let hostBase = proxyBaseUrl || 'https://api.saascheck.software/api/proxy';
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

  const isAnthropic = provider?.toLowerCase().includes('anthropic') || proxyBaseUrl?.includes('anthropic');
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

  if (activeTab === 'cmd') {
    if (isAnthropic) {
      snippetText = `set ANTHROPIC_BASE_URL=${anthropicBaseUrl}\nset ANTHROPIC_API_KEY=${effectiveKey}`;
    } else {
      snippetText = `set OPENAI_BASE_URL=${openaiBaseUrl}\nset OPENAI_API_KEY=${effectiveKey}`;
    }
  } else if (activeTab === 'powershell') {
    if (isAnthropic) {
      snippetText = `$env:ANTHROPIC_BASE_URL = "${anthropicBaseUrl}"\n$env:ANTHROPIC_API_KEY = "${effectiveKey}"`;
    } else {
      snippetText = `$env:OPENAI_BASE_URL = "${openaiBaseUrl}"\n$env:OPENAI_API_KEY = "${effectiveKey}"`;
    }
  } else if (activeTab === 'linux') {
    if (isAnthropic) {
      snippetText = `export ANTHROPIC_BASE_URL="${anthropicBaseUrl}"\nexport ANTHROPIC_API_KEY="${effectiveKey}"`;
    } else {
      snippetText = `export OPENAI_BASE_URL="${openaiBaseUrl}"\nexport OPENAI_API_KEY="${effectiveKey}"`;
    }
  } else if (activeTab === 'opencode') {
    if (isAnthropic) {
      snippetText = `mkdir -p ~/.config/opencode && cat > ~/.config/opencode/config.json << 'EOF'
{
  "provider": {
    "anthropic": {
      "options": {
        "baseURL": "${anthropicBaseUrl}",
        "apiKey": "${effectiveKey}"
      }
    }
  }
}
EOF`;
      noteText = 'Creates ~/.config/opencode/config.json (On Windows: save the JSON at %USERPROFILE%\\.config\\opencode\\config.json).';
    } else {
      snippetText = `mkdir -p ~/.config/opencode && cat > ~/.config/opencode/config.json << 'EOF'
{
  "provider": {
    "openai": {
      "options": {
        "baseURL": "${openaiBaseUrl}",
        "apiKey": "${effectiveKey}"
      }
    }
  }
}
EOF`;
      noteText = 'Creates ~/.config/opencode/config.json (On Windows: save the JSON at %USERPROFILE%\\.config\\opencode\\config.json).';
    }
  } else if (activeTab === 'claude code') {
    snippetText = `export ANTHROPIC_BASE_URL="${anthropicBaseUrl}"\nexport ANTHROPIC_API_KEY="${effectiveKey}"`;
    noteText = 'Run `claude` after exporting — Claude Code reads these env vars automatically.';
  } else if (activeTab === 'cursor') {
    isCursor = true;
    snippetText = `Base URL: ${openaiBaseUrl}\nAPI Key:  ${effectiveKey}`;
  }

  const handleCopy = (text) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-bold text-foreground">{title}</h2>
          </div>
          {subtitle && (
            <p className="text-xs text-muted-foreground mt-0.5">
              {subtitle}
            </p>
          )}
        </div>

        {/* If multiple keys exist, allow switching active key */}
        {allKeys.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">For Key:</span>
            <select
              value={selectedKeyId || allKeys[localKeyIndex]?.id}
              onChange={(e) => {
                if (onSelectKey) {
                  onSelectKey(e.target.value);
                } else {
                  const idx = allKeys.findIndex(k => k.id === e.target.value);
                  if (idx !== -1) setLocalKeyIndex(idx);
                }
              }}
              className="bg-secondary/60 border border-border rounded-md px-2.5 py-1 text-xs text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {allKeys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name || k.key_label || 'Key'} ({k.assigned_to || 'Unassigned'})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Set up in one command block */}
      <div className="bg-secondary/40 border border-border rounded-lg p-4 space-y-3">
        <p className="text-xs font-semibold text-foreground">
          {effectiveKey
            ? "Set up in one command — runs unattended with your active key pre-configured:"
            : "Set up in one command — run in your terminal to automatically configure your tools:"}
        </p>

        <div className="space-y-2">
          {/* Mac/Linux */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-background border border-border rounded-lg px-3 py-2">
            <div className="flex items-center gap-2 overflow-x-auto">
              <span className="text-muted-foreground font-semibold text-xs shrink-0">Mac/Linux:</span>
              <code className="text-emerald-400 font-mono text-xs font-bold whitespace-nowrap">
                {effectiveKey ? `curl -s https://www.saascheck.software/install.sh | bash -s ${effectiveKey}` : 'curl -s https://www.saascheck.software/install.sh | bash'}
              </code>
            </div>
            <button
              type="button"
              onClick={() => handleCopyCommand(
                effectiveKey ? `curl -s https://www.saascheck.software/install.sh | bash -s ${effectiveKey}` : 'curl -s https://www.saascheck.software/install.sh | bash',
                'quick-mac'
              )}
              className="px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1 border border-border transition-all self-end sm:self-auto shrink-0 cursor-pointer"
            >
              {copiedQuick === 'quick-mac' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedQuick === 'quick-mac' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {/* Windows */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-background border border-border rounded-lg px-3 py-2">
            <div className="flex items-center gap-2 overflow-x-auto">
              <span className="text-muted-foreground font-semibold text-xs shrink-0">Windows:</span>
              <code className="text-emerald-400 font-mono text-xs font-bold whitespace-nowrap">
                {effectiveKey ? `& ([scriptblock]::Create((irm https://www.saascheck.software/install.ps1))) ${effectiveKey}` : 'irm https://www.saascheck.software/install.ps1 | iex'}
              </code>
            </div>
            <button
              type="button"
              onClick={() => handleCopyCommand(
                effectiveKey ? `& ([scriptblock]::Create((irm https://www.saascheck.software/install.ps1))) ${effectiveKey}` : 'irm https://www.saascheck.software/install.ps1 | iex',
                'quick-win'
              )}
              className="px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1 border border-border transition-all self-end sm:self-auto shrink-0 cursor-pointer"
            >
              {copiedQuick === 'quick-win' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedQuick === 'quick-win' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        <div className="text-center pt-1">
          <span className="text-[11px] font-semibold text-muted-foreground tracking-wider uppercase">
            — or set up manually below —
          </span>
        </div>
      </div>

      {/* Tab Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-secondary/50 border border-border/60 rounded-lg">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3 py-1.5 text-xs rounded-md transition-all cursor-pointer ${
              activeTab === t.id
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
                Paste <span className="font-mono text-emerald-400 font-bold">{effectiveKey}</span> as the <span className="font-semibold text-foreground">API Key</span>.
              </li>
              <li>
                Click <span className="font-semibold text-foreground">Verify</span> to test the connection and show a checkmark.
              </li>
            </ol>
          </div>
          <div className="flex items-center justify-between bg-secondary/40 border border-border/50 rounded-lg px-3 py-2 text-xs">
            <span className="text-muted-foreground font-mono text-[11px] truncate max-w-[70%]">{openaiBaseUrl}</span>
            <button
              type="button"
              onClick={() => handleCopy(openaiBaseUrl)}
              className="px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1 border border-border transition-all flex-shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied URL' : 'Copy Base URL'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="relative bg-background border border-border rounded-lg p-4 font-mono text-xs text-emerald-400 font-bold overflow-x-auto whitespace-pre leading-relaxed">
            <button
              type="button"
              onClick={() => handleCopy(snippetText)}
              className="absolute top-2.5 right-2.5 px-2.5 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all shadow-sm cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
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
}
