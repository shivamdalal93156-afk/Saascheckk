j#!/usr/bin/env bash
# SaaSCheck one-line installer for Claude Code and OpenCode
# Usage: curl -s https://saascheck.software/install.sh | bash
#    or: curl -s https://saascheck.software/install.sh | bash -s sk-sc-dev-xxxxxxxx

set -e

SAASCHECK_URL="https://api.saascheck.software"

echo ""
echo "==> SaaSCheck setup"
echo ""

# Get dev key (arg if passed, otherwise prompt)
if [ -n "$1" ]; then
  DEV_KEY="$1"
else
  read -rp "Paste your SaaSCheck dev key (sk-sc-dev-...): " DEV_KEY < /dev/tty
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

FOUND_ANY=0

if command -v claude >/dev/null 2>&1; then
  configure_claude_code
  FOUND_ANY=1
fi

if command -v opencode >/dev/null 2>&1; then
  configure_opencode
  FOUND_ANY=1
fi

if [ "$FOUND_ANY" -eq 0 ]; then
  echo "Didn't detect 'claude' or 'opencode' on this machine."
  echo "Install one of them first, then re-run this script."
  exit 1
fi

echo ""
echo "==> Done. Restart your terminal (or open a new tab) before using claude/opencode."
echo "==> If you were logged into a personal Claude subscription before, run /logout inside claude first."
echo ""
