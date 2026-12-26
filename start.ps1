<#
.SYNOPSIS
  Launch AEGIS-SOC (FastAPI backend + React/Vite frontend) with a single command.

.EXAMPLE
  .\start.ps1
  .\start.ps1 -Provider ollama
  .\start.ps1 -Provider demo -SkipInstall
#>
param(
    [ValidateSet('demo', 'ollama', 'gemini', 'openai')]
    [string]$Provider = '',
    [switch]$SkipInstall,
    [int]$BackendPort = 8000,
    [int]$FrontendPort = 5173
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RepoRoot 'backend'
$FrontendDir = Join-Path $RepoRoot 'frontend'
$EnvFile = Join-Path $RepoRoot '.env'
$EnvExample = Join-Path $RepoRoot '.env.example'

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    Write-Error 'uv is required but was not found on PATH. Install it from https://docs.astral.sh/uv/'
    exit 1
}
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    Write-Error 'Node.js / npm is required but was not found on PATH. Install Node.js LTS from https://nodejs.org/'
    exit 1
}

if (-not (Test-Path $EnvFile) -and (Test-Path $EnvExample)) {
    Copy-Item $EnvExample $EnvFile
    Write-Host '[AEGIS-SOC] Created .env from .env.example' -ForegroundColor Cyan
}

if (-not $SkipInstall) {
    if (-not (Test-Path (Join-Path $BackendDir '.venv'))) {
        Write-Host '[AEGIS-SOC] Installing backend dependencies (uv sync)...' -ForegroundColor Cyan
        Push-Location $BackendDir
        try {
            uv sync
            if ($LASTEXITCODE -ne 0) { throw 'uv sync failed' }
        } finally {
            Pop-Location
        }
    }
    if (-not (Test-Path (Join-Path $FrontendDir 'node_modules'))) {
        Write-Host '[AEGIS-SOC] Installing frontend dependencies (npm install)...' -ForegroundColor Cyan
        Push-Location $FrontendDir
        try {
            npm.cmd install
            if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
        } finally {
            Pop-Location
        }
    }
}

if ($Provider -ne '') {
    $env:LLM_PROVIDER = $Provider
    Write-Host "[AEGIS-SOC] Provider override: LLM_PROVIDER=$Provider" -ForegroundColor Cyan
    if ($Provider -eq 'ollama') {
        try {
            Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2 | Out-Null
            Write-Host '[AEGIS-SOC] Ollama detected at http://127.0.0.1:11434' -ForegroundColor Green
        } catch {
            Write-Warning 'Ollama is not reachable at http://127.0.0.1:11434. Start Ollama or the simulator will safely fall back to Demo heuristics.'
        }
    }
}

$backendProc = $null
$frontendProc = $null

function Stop-ProcessTree {
    param([System.Diagnostics.Process]$Process)
    if ($null -eq $Process) { return }
    try {
        if (-not $Process.HasExited) {
            & taskkill.exe /PID $Process.Id /T /F 2>&1 | Out-Null
        }
    } catch {
        # Best effort cleanup
    }
}

try {
    Write-Host "[AEGIS-SOC] Starting FastAPI backend on http://127.0.0.1:$BackendPort ..." -ForegroundColor Cyan
    $backendProc = Start-Process `
        -FilePath 'uv' `
        -ArgumentList @('run', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', "$BackendPort") `
        -WorkingDirectory $BackendDir `
        -PassThru `
        -NoNewWindow

    Write-Host "[AEGIS-SOC] Starting Vite frontend on http://127.0.0.1:$FrontendPort ..." -ForegroundColor Cyan
    $frontendProc = Start-Process `
        -FilePath 'npm.cmd' `
        -ArgumentList @('run', 'dev', '--', '--host', '127.0.0.1', '--port', "$FrontendPort") `
        -WorkingDirectory $FrontendDir `
        -PassThru `
        -NoNewWindow

    Write-Host ''
    Write-Host '========================================================' -ForegroundColor DarkCyan
    Write-Host "  AEGIS-SOC ready at http://127.0.0.1:$FrontendPort" -ForegroundColor Green
    Write-Host "  API health check:  http://127.0.0.1:$BackendPort/api/health" -ForegroundColor Gray
    Write-Host '  Press Ctrl+C to stop both servers.' -ForegroundColor Gray
    Write-Host '========================================================' -ForegroundColor DarkCyan
    Write-Host ''

    while (-not $backendProc.HasExited -and -not $frontendProc.HasExited) {
        Start-Sleep -Milliseconds 400
    }
} finally {
    Write-Host '[AEGIS-SOC] Stopping servers...' -ForegroundColor Yellow
    Stop-ProcessTree -Process $frontendProc
    Stop-ProcessTree -Process $backendProc
}
