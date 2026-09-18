# SaaSCheck installer for Claude Code, OpenCode, and Codex CLI (Windows)
# Usage (Inspect & Run):
#   irm https://www.saascheck.software/install.ps1 -OutFile install.ps1; Get-Content install.ps1; .\install.ps1
# Usage (Quick Pipe):
#   irm https://www.saascheck.software/install.ps1 | iex
# Usage (Environment Variable):
#   $env:SAASCHECK_KEY="sk-sc-dev-..."; irm https://www.saascheck.software/install.ps1 | iex

param(
    [Parameter(Position = 0, Mandatory = $false, HelpMessage = "SaaSCheck developer API key (sk-sc-dev-...)")]
    [string]$DevKey
)

$SaascheckUrl = "https://api.saascheck.software"

Write-Host ""
Write-Host "==> SaaSCheck setup" -ForegroundColor Cyan
Write-Host ""

# Check environment variable first
if ([string]::IsNullOrWhiteSpace($DevKey) -and -not [string]::IsNullOrWhiteSpace($env:SAASCHECK_KEY)) {
    $DevKey = $env:SAASCHECK_KEY
}

# If not provided as env var or named param, check positional $args
if ([string]::IsNullOrWhiteSpace($DevKey) -and $args.Count -gt 0) {
    $DevKey = $args[0]
}

# If still not provided, prompt interactively with masked input
if ([string]::IsNullOrWhiteSpace($DevKey)) {
    $secKey = Read-Host "Paste your SaaSCheck dev key (input masked)" -AsSecureString
    if ($secKey) {
        $BSTR = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secKey)
        $DevKey = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($BSTR)
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($BSTR)
    }
}

if ([string]::IsNullOrWhiteSpace($DevKey)) {
    Write-Host "No key provided. Get one from your SaaSCheck Developer Portal and re-run." -ForegroundColor Red
    exit 1
}

function Backup-File($path) {
    if (Test-Path $path) {
        $stamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        Copy-Item $path "$path.bak.$stamp"
    }
}

function Configure-ClaudeCode {
    $dir = "$env:USERPROFILE\.claude"
    $path = "$dir\settings.json"
    New-Item -ItemType Directory -Force -Path $dir | Out-Null

    if (Test-Path $path) {
        Backup-File $path
        $config = Get-Content $path -Raw | ConvertFrom-Json
    } else {
        $config = [PSCustomObject]@{}
    }

    if (-not ($config.PSObject.Properties.Name -contains "env")) {
        $config | Add-Member -NotePropertyName env -NotePropertyValue ([PSCustomObject]@{})
    }
    $config.env | Add-Member -NotePropertyName ANTHROPIC_BASE_URL -NotePropertyValue $SaascheckUrl -Force
    $config.env | Add-Member -NotePropertyName ANTHROPIC_AUTH_TOKEN -NotePropertyValue $DevKey -Force

    $config | ConvertTo-Json -Depth 10 | Set-Content $path
    Write-Host "  - Claude Code configured ($path)"
}

function Configure-OpenCode {
    $cfgDir = "$env:USERPROFILE\.config\opencode"
    $authDir = "$env:USERPROFILE\.local\share\opencode"
    $cfgPath = "$cfgDir\opencode.json"
    $authPath = "$authDir\auth.json"
    New-Item -ItemType Directory -Force -Path $cfgDir | Out-Null
    New-Item -ItemType Directory -Force -Path $authDir | Out-Null

    if (Test-Path $cfgPath) {
        Backup-File $cfgPath
        $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
    } else {
        $cfg = [PSCustomObject]@{ '$schema' = "https://opencode.ai/config.json" }
    }

    if (-not ($cfg.PSObject.Properties.Name -contains "provider")) {
        $cfg | Add-Member -NotePropertyName provider -NotePropertyValue ([PSCustomObject]@{})
    }
    if (-not ($cfg.provider.PSObject.Properties.Name -contains "anthropic")) {
        $cfg.provider | Add-Member -NotePropertyName anthropic -NotePropertyValue ([PSCustomObject]@{ options = [PSCustomObject]@{} })
    }
    $cfg.provider.anthropic.options | Add-Member -NotePropertyName baseURL -NotePropertyValue $SaascheckUrl -Force
    $cfg | ConvertTo-Json -Depth 10 | Set-Content $cfgPath

    if (Test-Path $authPath) {
        Backup-File $authPath
        $auth = Get-Content $authPath -Raw | ConvertFrom-Json
    } else {
        $auth = [PSCustomObject]@{}
    }
    $auth | Add-Member -NotePropertyName anthropic -NotePropertyValue ([PSCustomObject]@{ type = "api"; key = $DevKey }) -Force
    $auth | ConvertTo-Json -Depth 10 | Set-Content $authPath

    Write-Host "  - OpenCode configured ($cfgPath)"
}

function Configure-Codex {
    $codexDir = "$env:USERPROFILE\.codex"
    $cfgPath = "$codexDir\config.toml"
    $authPath = "$codexDir\auth.json"
    New-Item -ItemType Directory -Force -Path $codexDir | Out-Null

    if (Test-Path $authPath) {
        Backup-File $authPath
        $auth = Get-Content $authPath -Raw | ConvertFrom-Json
    } else {
        $auth = [PSCustomObject]@{}
    }
    $auth | Add-Member -NotePropertyName OPENAI_API_KEY -NotePropertyValue $DevKey -Force
    $auth | ConvertTo-Json -Depth 10 | Set-Content $authPath

    $codexBaseUrl = "$SaascheckUrl/api/proxy/openai-compatible/v1"
    $tableBlock = @"
[model_providers.saascheck]
name = "saascheck"
base_url = "$codexBaseUrl"
wire_api = "responses"
requires_openai_auth = true
"@

    if (Test-Path $cfgPath) {
        Backup-File $cfgPath
        $raw = Get-Content $cfgPath -Raw
        # Strip existing [model_providers.saascheck] block
        $raw = $raw -replace '(?ms)\[model_providers\.saascheck\].*?(?=(\r?\n\[|\z))', ''

        # Replace or insert model_provider = "saascheck" at root
        if ($raw -match '(?m)^\s*model_provider\s*=.*$') {
            $raw = $raw -replace '(?m)^\s*model_provider\s*=.*$', 'model_provider = "saascheck"'
        } else {
            $raw = "model_provider = `"saascheck`"`r`n" + $raw.TrimStart()
        }

        $newContent = $raw.Trim() + "`r`n`r`n" + $tableBlock + "`r`n"
    } else {
        $newContent = "model_provider = `"saascheck`"`r`n`r`n" + $tableBlock + "`r`n"
    }
    Set-Content -Path $cfgPath -Value $newContent
    Write-Host "  - Codex CLI configured ($cfgPath)"
}

$foundAny = $false

if (Get-Command claude -ErrorAction SilentlyContinue) {
    Configure-ClaudeCode
    $foundAny = $true
}

if (Get-Command opencode -ErrorAction SilentlyContinue) {
    Configure-OpenCode
    $foundAny = $true
}

if (Get-Command codex -ErrorAction SilentlyContinue) {
    Configure-Codex
    $foundAny = $true
}

if (-not $foundAny) {
    Write-Host "Didn't detect 'claude', 'opencode', or 'codex' on this machine." -ForegroundColor Yellow
    Write-Host "Install one of them first, then re-run this script."
    exit 1
}

Write-Host ""
Write-Host "==> Done. Restart your terminal before using claude/opencode/codex." -ForegroundColor Green
Write-Host "==> If you were logged into a personal Claude subscription before, run /logout inside claude first."
Write-Host ""
