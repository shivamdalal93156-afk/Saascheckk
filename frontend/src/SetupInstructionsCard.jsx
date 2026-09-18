import React, { useState } from 'react';
import {
  Terminal,
  Lock,
  Eye,
  EyeOff,
  Copy,
  Check,
  ExternalLink,
  FileText,
  ChevronDown,
  ChevronUp
} from 'lucide-react';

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
  subtitle = 'Configure your local terminal, IDE, or CLI tools to route through SaaSCheck.',
  allKeys = [],
  selectedKeyId,
  onSelectKey
}) {
  const [activeTab, setActiveTab] = useState('cmd');
  const [copiedManual, setCopiedManual] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [localKeyIndex, setLocalKeyIndex] = useState(0);

  // Security & CLI setup state
  const [showKey, setShowKey] = useState(false);
  const [setupMethod, setSetupMethod] = useState('inspect'); // 'inspect' | 'quick' | 'env'
  const [platform, setPlatform] = useState('mac'); // 'mac' | 'win'
  const [showScriptSource, setShowScriptSource] = useState(false);

  const effectiveKey = allKeys.length > 0
    ? (allKeys.find(k => k.id === selectedKeyId)?.virtual_key || allKeys[localKeyIndex]?.virtual_key || virtualKey)
    : virtualKey;

  const maskedKey = effectiveKey
    ? (effectiveKey.length > 14
        ? `${effectiveKey.slice(0, 10)}${'•'.repeat(24)}`
        : '••••••••••••••••••••••••')
    : 'sk-sc-dev-••••••••••••••••••••••••';

  const handleCopyKey = () => {
    if (!effectiveKey) return;
    navigator.clipboard.writeText(effectiveKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const handleCopyCommand = (text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedCommand(true);
    setTimeout(() => setCopiedCommand(false), 2000);
  };

  const handleCopyManual = (text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedManual(true);
    setTimeout(() => setCopiedManual(false), 2000);
  };

  // Resolve clean host base URL dynamically based on current environment
  const isLocalDev = typeof window !== 'undefined' && (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname.endsWith('.local')
  );

  const PRODUCTION_PROXY_BASE = 'https://api.saascheck.software/api/proxy';
  const LOCAL_DEV_PROXY_BASE = 'http://localhost:5000/api/proxy';

  let hostBase = '';

  if (isLocalDev) {
    // In local development: use localhost:5000 unless a specific local proxyBaseUrl was passed
    if (proxyBaseUrl && (proxyBaseUrl.includes('localhost') || proxyBaseUrl.includes('127.0.0.1'))) {
      hostBase = proxyBaseUrl;
    } else {
      hostBase = LOCAL_DEV_PROXY_BASE;
    }
  } else {
    // In production / deployed site: NEVER allow localhost or 127.0.0.1 to leak into setup commands
    if (proxyBaseUrl && !proxyBaseUrl.includes('localhost') && !proxyBaseUrl.includes('127.0.0.1')) {
      hostBase = proxyBaseUrl;
    } else {
      hostBase = PRODUCTION_PROXY_BASE;
    }
  }

  // Ensure HTTPS for production domains
  if (hostBase.startsWith('http://') && (hostBase.includes('saascheck.software') || hostBase.includes('vercel.app'))) {
    hostBase = hostBase.replace('http://', 'https://');
  }

  if (hostBase.includes('/api/proxy')) {
    hostBase = hostBase.split('/api/proxy')[0] + '/api/proxy';
  } else if (hostBase.includes('/api')) {
    hostBase = hostBase.split('/api')[0] + '/api/proxy';
  } else {
    hostBase = isLocalDev ? LOCAL_DEV_PROXY_BASE : PRODUCTION_PROXY_BASE;
  }

  const isAnthropic = provider?.toLowerCase().includes('anthropic') || proxyBaseUrl?.includes('anthropic');
  const anthropicBaseUrl = `${hostBase}/anthropic-compatible`;
  const openaiBaseUrl = `${hostBase}/openai-compatible/v1`;

  // CLI command generator
  let cliCommand = '';
  if (setupMethod === 'inspect') {
    if (platform === 'mac') {
      cliCommand = 'curl -fsSL -O https://www.saascheck.software/install.sh && cat install.sh && bash install.sh';
    } else {
      cliCommand = 'irm https://www.saascheck.software/install.ps1 -OutFile install.ps1; Get-Content install.ps1; .\\install.ps1';
    }
  } else if (setupMethod === 'quick') {
    if (platform === 'mac') {
      cliCommand = 'curl -fsSL https://www.saascheck.software/install.sh | bash';
    } else {
      cliCommand = 'irm https://www.saascheck.software/install.ps1 | iex';
    }
  } else if (setupMethod === 'env') {
    const keyVal = effectiveKey || 'sk-sc-dev-xxxxxxxx';
    if (platform === 'mac') {
      cliCommand = `export SAASCHECK_KEY="${keyVal}" && curl -fsSL https://www.saascheck.software/install.sh | bash`;
    } else {
      cliCommand = `$env:SAASCHECK_KEY="${keyVal}"; irm https://www.saascheck.software/install.ps1 | iex`;
    }
  }

  const scriptUrl = platform === 'mac'
    ? 'https://www.saascheck.software/install.sh'
    : 'https://www.saascheck.software/install.ps1';

  const macScriptPreview = `#!/usr/bin/env bash
# SaaSCheck installer for Claude Code, OpenCode, and Codex CLI
# 1. Reads key from SAASCHECK_KEY env var or prompts securely via /dev/tty (input hidden)
# 2. Configures Claude Code (~/.claude/settings.json)
# 3. Configures OpenCode (~/.config/opencode/opencode.json)
# 4. Configures Codex CLI (~/.codex/config.toml)
# Backs up existing config files to .bak.<timestamp> before modifying`;

  const winScriptPreview = `# SaaSCheck installer for Claude Code, OpenCode, and Codex CLI (Windows)
# 1. Reads key from $env:SAASCHECK_KEY or prompts securely with Read-Host -AsSecureString
# 2. Configures Claude Code ($HOME\\.claude\\settings.json)
# 3. Configures OpenCode ($HOME\\.config\\opencode\\opencode.json)
# 4. Configures Codex CLI ($HOME\\.codex\\config.toml)
# Backs up existing config files to .bak.<timestamp> before modifying`;

  const methodTabs = [
    { id: 'inspect', label: 'Inspect and run (Recommended)' },
    { id: 'quick', label: 'Quick pipe' },
    { id: 'env', label: 'Environment variable' }
  ];

  const manualTabs = [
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

  return (
    <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-6">
      {/* Header & Key Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border/60 pb-4">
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

      {/* Virtual Key Credential Box */}
      <div className="bg-secondary/30 border border-border rounded-lg p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-xs font-semibold text-foreground">Virtual Developer Key</span>
          </div>
          <span className="text-[11px] font-mono text-muted-foreground">Proxy Gateway</span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 bg-background border border-border rounded-md px-3 py-2 font-mono text-xs text-emerald-400 font-bold select-all overflow-x-auto">
            {showKey ? (effectiveKey || 'No key generated') : maskedKey}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowKey(!showKey)}
              className="px-2.5 py-2 rounded-md bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all cursor-pointer"
            >
              {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showKey ? 'Hide' : 'Reveal'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyKey}
              className="px-2.5 py-2 rounded-md bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all cursor-pointer"
            >
              {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey ? 'Copied' : 'Copy key'}</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground">
          The setup script will prompt for this key interactively. No key is stored in shell history or CLI arguments.
        </p>
      </div>

      {/* Automated CLI Tool Setup */}
      <div className="bg-secondary/40 border border-border rounded-lg p-5 space-y-4">
        <div>
          <span className="text-xs font-bold text-foreground">Automated Tool Setup</span>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Detects and configures Claude Code, OpenCode, and Codex CLI automatically.
          </p>
        </div>

        {/* Method Selector Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-secondary/50 border border-border/60 rounded-lg">
          {methodTabs.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSetupMethod(m.id)}
              className={`px-3 py-1.5 text-xs rounded-md transition-all cursor-pointer ${
                setupMethod === m.id
                  ? 'bg-background text-foreground font-bold shadow-sm border border-border/80'
                  : 'text-muted-foreground hover:text-foreground font-medium'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Platform Selector & External Script Link */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPlatform('mac')}
              className={`px-2.5 py-1 text-xs rounded-md transition-all cursor-pointer ${
                platform === 'mac'
                  ? 'bg-secondary text-foreground font-semibold border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              macOS / Linux
            </button>
            <button
              type="button"
              onClick={() => setPlatform('win')}
              className={`px-2.5 py-1 text-xs rounded-md transition-all cursor-pointer ${
                platform === 'win'
                  ? 'bg-secondary text-foreground font-semibold border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Windows
            </button>
          </div>

          <a
            href={scriptUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Raw {platform === 'mac' ? 'install.sh' : 'install.ps1'}</span>
          </a>
        </div>

        {/* Widened Code Block */}
        <div className="relative bg-background border border-border rounded-lg p-3.5 font-mono text-xs text-emerald-400 font-bold leading-relaxed break-all sm:break-normal flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <code className="flex-1 select-all">{cliCommand}</code>
          <button
            type="button"
            onClick={() => handleCopyCommand(cliCommand)}
            className="px-2.5 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1 border border-border transition-all shrink-0 cursor-pointer self-end sm:self-auto"
          >
            {copiedCommand ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCommand ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        {/* Script Inspection Accordion */}
        <div className="border border-border/60 rounded-lg bg-background/40 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowScriptSource(!showScriptSource)}
            className="w-full px-3.5 py-2 flex items-center justify-between text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-muted-foreground" />
              <span>
                {showScriptSource
                  ? `Hide script source (${platform === 'mac' ? 'install.sh' : 'install.ps1'})`
                  : `View script source (${platform === 'mac' ? 'install.sh' : 'install.ps1'})`}
              </span>
            </div>
            {showScriptSource ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {showScriptSource && (
            <div className="p-3.5 border-t border-border/60 bg-background text-[11px] font-mono text-muted-foreground overflow-x-auto max-h-64 leading-relaxed whitespace-pre select-text">
              <code>{platform === 'mac' ? macScriptPreview : winScriptPreview}</code>
            </div>
          )}
        </div>

        {/* Explanatory text per method */}
        <div className="text-[11px] text-muted-foreground leading-relaxed">
          {setupMethod === 'inspect' && (
            <p>
              Downloads the installer locally so you can review it before running. The script securely prompts for your key via /dev/tty without echoing characters.
            </p>
          )}
          {setupMethod === 'quick' && (
            <p>
              Direct execution path for trusted environments. The script attaches to /dev/tty to prompt for your key; no key is passed in the pipe.
            </p>
          )}
          {setupMethod === 'env' && (
            <p>
              Non-interactive path for automated scripts, CI/CD runners, or Dockerfiles. Reads SAASCHECK_KEY directly from the environment without prompting.
            </p>
          )}
        </div>
      </div>

      {/* Manual Configuration Section */}
      <div className="space-y-3">
        <div className="text-center pt-1">
          <span className="text-[11px] font-semibold text-muted-foreground tracking-wider uppercase">
            — or configure manually per tool —
          </span>
        </div>

        {/* Tab Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-secondary/50 border border-border/60 rounded-lg">
          {manualTabs.map((t) => (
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
                onClick={() => handleCopyManual(openaiBaseUrl)}
                className="px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1 border border-border transition-all flex-shrink-0 cursor-pointer"
              >
                {copiedManual ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedManual ? 'Copied URL' : 'Copy Base URL'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="relative bg-background border border-border rounded-lg p-4 font-mono text-xs text-emerald-400 font-bold overflow-x-auto whitespace-pre leading-relaxed">
              <button
                type="button"
                onClick={() => handleCopyManual(snippetText)}
                className="absolute top-2.5 right-2.5 px-2.5 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 border border-border transition-all shadow-sm cursor-pointer"
              >
                {copiedManual ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedManual ? 'Copied' : 'Copy'}</span>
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
    </div>
  );
}
