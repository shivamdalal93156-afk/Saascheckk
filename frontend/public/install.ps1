# SaaSCheck one-line installer for Claude Code and OpenCode (Windows)
# Usage: irm https://saascheck.software/install.ps1 | iex

$SaascheckUrl = "https://api.saascheck.software"

Write-Host ""
Write-Host "==> SaaSCheck setup" -ForegroundColor Cyan
Write-Host ""

$DevKey = Read-Host "Paste your SaaSCheck dev key (sk-sc-dev-...)"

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

$foundAny = $false

if (Get-Command claude -ErrorAction SilentlyContinue) {
    Configure-ClaudeCode
    $foundAny = $true
}

if (Get-Command opencode -ErrorAction SilentlyContinue) {
    Configure-OpenCode
    $foundAny = $true
}

if (-not $foundAny) {
    Write-Host "Didn't detect 'claude' or 'opencode' on this machine." -ForegroundColor Yellow
    Write-Host "Install one of them first, then re-run this script."
    exit 1
}

Write-Host ""
Write-Host "==> Done. Restart your terminal before using claude/opencode." -ForegroundColor Green
Write-Host "==> If you were logged into a personal Claude subscription before, run /logout inside claude first."
Write-Host ""
