#!/usr/bin/env bash
# SaaSCheck installer for Claude Code, OpenCode, and Codex CLI
# Usage (Inspect & Run):
#   curl -fsSL -O https://www.saascheck.software/install.sh && cat install.sh && bash install.sh
# Usage (Quick Pipe):
#   curl -fsSL https://www.saascheck.software/install.sh | bash
# Usage (Environment Variable):
#   export SAASCHECK_KEY="sk-sc-dev-..." && curl -fsSL https://www.saascheck.software/install.sh | bash

set -e

SAASCHECK_URL="https://api.saascheck.software"

echo ""
echo "==> SaaSCheck setup"
echo ""

# Get dev key: check env var first, then argument, otherwise prompt interactively with masked input
if [ -n "$SAASCHECK_KEY" ]; then
  DEV_KEY="$SAASCHECK_KEY"
elif [ -n "$1" ]; then
  DEV_KEY="$1"
else
  printf "Paste your SaaSCheck dev key (input hidden): "
  read -rs DEV_KEY < /dev/tty
  echo ""
fi

if [ -z "$DEV_KEY" ]; then
  echo "No key provided. Get one from your SaaSCheck Developer Portal and re-run."
  exit 1
fi

# Pick a JSON tool that's actually installed
JSON_TOOL=""
if command -v jq >/dev/null 2>&1; then
  JSON_TOOL="jq"
elif command -v python3 >/dev/null 2>&1; then
  JSON_TOOL="python3"
else
  echo "Need jq or python3 installed to safely edit config files without wiping them."
  echo "Install one (e.g. 'brew install jq' or 'apt install python3') and re-run."
  exit 1
fi

backup_file() {
  local f="$1"
  if [ -f "$f" ]; then
    cp "$f" "$f.bak.$(date +%s)"
  fi
}

configure_claude_code() {
  local path="$HOME/.claude/settings.json"
  mkdir -p "$HOME/.claude"
  [ -f "$path" ] || echo '{}' > "$path"
  backup_file "$path"

  if [ "$JSON_TOOL" = "jq" ]; then
    jq --arg url "$SAASCHECK_URL" --arg key "$DEV_KEY" \
      '.env.ANTHROPIC_BASE_URL = $url | .env.ANTHROPIC_AUTH_TOKEN = $key' \
      "$path" > "$path.tmp" && mv "$path.tmp" "$path"
  else
    python3 - "$path" "$SAASCHECK_URL" "$DEV_KEY" << 'PYEOF'
import json, sys
path, url, key = sys.argv[1], sys.argv[2], sys.argv[3]
d = json.load(open(path))
d.setdefault('env', {})
d['env']['ANTHROPIC_BASE_URL'] = url
d['env']['ANTHROPIC_AUTH_TOKEN'] = key
json.dump(d, open(path, 'w'), indent=2)
PYEOF
  fi
  echo "  - Claude Code configured ($path)"
}

configure_opencode() {
  local cfg="$HOME/.config/opencode/opencode.json"
  local auth="$HOME/.local/share/opencode/auth.json"
  mkdir -p "$HOME/.config/opencode" "$HOME/.local/share/opencode"
  [ -f "$cfg" ] || echo '{"$schema":"https://opencode.ai/config.json"}' > "$cfg"
  [ -f "$auth" ] || echo '{}' > "$auth"
  backup_file "$cfg"
  backup_file "$auth"

  if [ "$JSON_TOOL" = "jq" ]; then
    jq --arg url "$SAASCHECK_URL" \
      '.provider.anthropic.options.baseURL = $url' \
      "$cfg" > "$cfg.tmp" && mv "$cfg.tmp" "$cfg"
    jq --arg key "$DEV_KEY" \
      '.anthropic = {"type":"api","key":$key}' \
      "$auth" > "$auth.tmp" && mv "$auth.tmp" "$auth"
  else
    python3 - "$cfg" "$SAASCHECK_URL" << 'PYEOF'
import json, sys
path, url = sys.argv[1], sys.argv[2]
d = json.load(open(path))
d.setdefault('provider', {}).setdefault('anthropic', {}).setdefault('options', {})['baseURL'] = url
json.dump(d, open(path, 'w'), indent=2)
PYEOF
    python3 - "$auth" "$DEV_KEY" << 'PYEOF'
import json, sys
path, key = sys.argv[1], sys.argv[2]
d = json.load(open(path))
d['anthropic'] = {'type': 'api', 'key': key}
json.dump(d, open(path, 'w'), indent=2)
PYEOF
  fi
  echo "  - OpenCode configured ($cfg)"
}

configure_codex() {
  local dir="$HOME/.codex"
  local cfg="$dir/config.toml"
  local auth="$dir/auth.json"
  mkdir -p "$dir"
  [ -f "$auth" ] || echo '{}' > "$auth"
  backup_file "$cfg"
  backup_file "$auth"

  local codex_base="$SAASCHECK_URL/api/proxy/openai-compatible/v1"

  # 1. Update auth.json setting .OPENAI_API_KEY
  if [ "$JSON_TOOL" = "jq" ]; then
    jq --arg key "$DEV_KEY" '.OPENAI_API_KEY = $key' "$auth" > "$auth.tmp" && mv "$auth.tmp" "$auth"
  else
    python3 - "$auth" "$DEV_KEY" << 'PYEOF'
import json, sys
path, key = sys.argv[1], sys.argv[2]
try:
  d = json.load(open(path))
except Exception:
  d = {}
d['OPENAI_API_KEY'] = key
json.dump(d, open(path, 'w'), indent=2)
PYEOF
  fi

  # 2. Non-destructively merge config.toml preserving existing tables & settings
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$cfg" "$codex_base" << 'PYEOF'
import sys, re, os

path, base_url = sys.argv[1], sys.argv[2]
content = ""
if os.path.exists(path):
  try:
    content = open(path, "r", encoding="utf-8").read()
  except Exception:
    content = ""

# Strip old saascheck table
content = re.sub(r'(?ms)\[model_providers\.saascheck\].*?(?=(\n\[|\Z))', '', content)

# Replace or insert model_provider = "saascheck" at root
if re.search(r'(?m)^\s*model_provider\s*=.*$', content):
  content = re.sub(r'(?m)^\s*model_provider\s*=.*$', 'model_provider = "saascheck"', content)
else:
  content = 'model_provider = "saascheck"\n' + content.lstrip()

table_block = f'''[model_providers.saascheck]
name = "saascheck"
base_url = "{base_url}"
wire_api = "responses"
requires_openai_auth = true'''

new_content = content.strip() + "\n\n" + table_block + "\n"
open(path, "w", encoding="utf-8").write(new_content)
PYEOF
  else
    local tmp="$cfg.tmp"
    grep -v '^[[:space:]]*model_provider[[:space:]]*=' "$cfg" 2>/dev/null | awk '
      BEGIN { skip = 0 }
      /^\[model_providers\.saascheck\]/ { skip = 1; next }
      /^\[/ && skip { skip = 0 }
      !skip { print }
    ' > "$tmp" 2>/dev/null || true
    echo 'model_provider = "saascheck"' > "$cfg"
    if [ -s "$tmp" ]; then
      cat "$tmp" >> "$cfg"
    fi
    cat << EOF >> "$cfg"

[model_providers.saascheck]
name = "saascheck"
base_url = "$codex_base"
wire_api = "responses"
requires_openai_auth = true
EOF
    rm -f "$tmp"
  fi
  echo "  - Codex CLI configured ($cfg)"
}

FOUND_ANY=0

if command -v claude >/dev/null 2>&1; then
  configure_claude_code
  FOUND_ANY=1
fi

if command -v opencode >/dev/null 2>&1; then
  configure_opencode
  FOUND_ANY=1
fi

if command -v codex >/dev/null 2>&1; then
  configure_codex
  FOUND_ANY=1
fi

if [ "$FOUND_ANY" -eq 0 ]; then
  echo "Didn't detect 'claude', 'opencode', or 'codex' on this machine."
  echo "Install one of them first, then re-run this script."
  exit 1
fi

echo ""
echo "==> Done. Restart your terminal (or open a new tab) before using claude/opencode/codex."
echo "==> If you were logged into a personal Claude subscription before, run /logout inside claude first."
echo ""
