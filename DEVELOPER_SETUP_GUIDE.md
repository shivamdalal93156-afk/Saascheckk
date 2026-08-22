# SaaSCheck Proxy — Developer Setup Guide

Base requirement for all tools below: a SaaSCheck virtual key (`sk-live-...`) from the dashboard (**Settings → Developer Keys**).

---

## 1. Endpoints Reference

| Protocol | Base URL | Auth Header / Format |
|---|---|---|
| **Anthropic-compatible** | `https://api.saascheck.software/api/proxy/anthropic-compatible` | `x-api-key: sk-live-...` |
| **OpenAI-compatible** | `https://api.saascheck.software/api/proxy/openai-compatible/v1` | `Authorization: Bearer sk-live-...` |
| **Gemini-compatible** | `https://api.saascheck.software/api/proxy/gemini-compatible` | `x-api-key: sk-live-...` or `?key=sk-live-...` |

---

## 2. PowerShell (Windows)

### Temporary (current session only)
```powershell
$env:ANTHROPIC_BASE_URL = "https://api.saascheck.software/api/proxy/anthropic-compatible"
$env:ANTHROPIC_API_KEY = "sk-live-xxxxxxxx"

$env:OPENAI_BASE_URL = "https://api.saascheck.software/api/proxy/openai-compatible/v1"
$env:OPENAI_API_KEY = "sk-live-xxxxxxxx"
```

### Permanent (persists across reboots)
```powershell
[System.Environment]::SetEnvironmentVariable("ANTHROPIC_BASE_URL", "https://api.saascheck.software/api/proxy/anthropic-compatible", "User")
[System.Environment]::SetEnvironmentVariable("ANTHROPIC_API_KEY", "sk-live-xxxxxxxx", "User")

[System.Environment]::SetEnvironmentVariable("OPENAI_BASE_URL", "https://api.saascheck.software/api/proxy/openai-compatible/v1", "User")
[System.Environment]::SetEnvironmentVariable("OPENAI_API_KEY", "sk-live-xxxxxxxx", "User")
```
*Note: Restart your terminal after running the permanent commands.*

---

## 3. Linux / macOS (bash / zsh)

### Temporary (current session only)
```bash
export ANTHROPIC_BASE_URL="https://api.saascheck.software/api/proxy/anthropic-compatible"
export ANTHROPIC_API_KEY="sk-live-xxxxxxxx"

export OPENAI_BASE_URL="https://api.saascheck.software/api/proxy/openai-compatible/v1"
export OPENAI_API_KEY="sk-live-xxxxxxxx"
```

### Permanent (add to shell profile)
```bash
cat >> ~/.bashrc << 'EOF'
export ANTHROPIC_BASE_URL="https://api.saascheck.software/api/proxy/anthropic-compatible"
export ANTHROPIC_API_KEY="sk-live-xxxxxxxx"
export OPENAI_BASE_URL="https://api.saascheck.software/api/proxy/openai-compatible/v1"
export OPENAI_API_KEY="sk-live-xxxxxxxx"
EOF
source ~/.bashrc
```
*(Use `~/.zshrc` instead of `~/.bashrc` if you are on zsh / macOS default).*

---

## 4. Claude Code (CLI)

Claude Code automatically reads `ANTHROPIC_BASE_URL` and `ANTHROPIC_API_KEY`. Once set, launch directly:

**Linux / macOS:**
```bash
export ANTHROPIC_BASE_URL="https://api.saascheck.software/api/proxy/anthropic-compatible"
export ANTHROPIC_API_KEY="sk-live-xxxxxxxx"
claude
```

**PowerShell:**
```powershell
$env:ANTHROPIC_BASE_URL = "https://api.saascheck.software/api/proxy/anthropic-compatible"
$env:ANTHROPIC_API_KEY = "sk-live-xxxxxxxx"
claude
```

---

## 5. OpenCode

OpenCode reads provider configuration from `~/.config/opencode/config.json` (or `opencode.json` in the project root):

```bash
mkdir -p ~/.config/opencode
cat > ~/.config/opencode/config.json << 'EOF'
{
  "provider": {
    "anthropic": {
      "options": {
        "baseURL": "https://api.saascheck.software/api/proxy/anthropic-compatible",
        "apiKey": "sk-live-xxxxxxxx"
      }
    }
  }
}
EOF
```
*On Windows, place the JSON file at `%USERPROFILE%\.config\opencode\config.json`.*

---

## 6. Cursor

1. Open **Settings → Cursor Settings → Models**.
2. Toggle **OpenAI API Key** ON, and click **Override OpenAI Base URL**.
3. Configure:
   - **Base URL**: `https://api.saascheck.software/api/proxy/openai-compatible/v1`
   - **API Key**: `sk-live-xxxxxxxx`
4. Click **Verify** to confirm the connection.
5. Select and enable the models you want routed through SaaSCheck.

---

## 7. VS Code (Continue & Cline Extensions)

### Continue Extension
Edit `~/.continue/config.json`:
```json
{
  "models": [
    {
      "title": "SaaSCheck - Claude Sonnet 5",
      "provider": "anthropic",
      "model": "claude-sonnet-5",
      "apiBase": "https://api.saascheck.software/api/proxy/anthropic-compatible",
      "apiKey": "sk-live-xxxxxxxx"
    }
  ]
}
```

### Cline Extension
1. Open Cline sidebar → **Settings** (gear icon).
2. **API Provider**: Select `Anthropic`.
3. **Anthropic Base URL**: `https://api.saascheck.software/api/proxy/anthropic-compatible`
4. **API Key**: `sk-live-xxxxxxxx`
5. Click **Save**.

---

## Best Practices & Security

- **Virtual Key Isolation**: Always use your unique `sk-live-xxxxxxxx` key generated in the SaaSCheck Dashboard.
- **Never Commit Secrets**: Use environment variables or `.gitignore` entries for local config files.
- **Live Verification**: Every proxied call instantly appears in the **Live Logs** and **Dashboard** tabs of the SaaSCheck UI.
