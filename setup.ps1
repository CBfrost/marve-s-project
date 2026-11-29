<#
.SYNOPSIS
    One-step installer / updater for FarmRoutes + the farmroutes-safe-edit AI skill on Windows.
.USAGE
    Local folder:   powershell -ExecutionPolicy Bypass -File .\setup.ps1
    Custom GitHub:  .\setup.ps1 -Repo "your-username/your-repo"
    Remote / share: irm https://raw.githubusercontent.com/<owner>/<repo>/main/setup.ps1 | iex
#>
param(
    [string]$Repo = "CBfrost/marve-s-project",
    [string]$Branch = "main",
    [string]$InstallDir = (Join-Path $env:USERPROFILE "Desktop\FarmRoutes"),
    [switch]$Launch
)

$ErrorActionPreference = "Stop"

Write-Host "=== FarmRoutes Setup & AI Skill Installer ===" -ForegroundColor Green

# 1. Check Python
$pyCmd = Get-Command python -ErrorAction SilentlyContinue
if (-not $pyCmd) {
    Write-Host "[ERROR] Python is required. Install Python 3.12+ (with Add to PATH checked) or run: winget install Python.Python.3.12" -ForegroundColor Red
    exit 1
}
Write-Host "[OK] Found Python: $(& python --version 2>&1)" -ForegroundColor Cyan

# 2. Detect if already running inside an existing project folder, else download latest ZIP cleanly
$repoRoot = $null
if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "farmroutes\app.py"))) {
    $repoRoot = $PSScriptRoot
    Write-Host "[OK] Using local project folder: $repoRoot" -ForegroundColor Cyan
} elseif (Test-Path (Join-Path (Get-Location) "farmroutes\app.py")) {
    $repoRoot = (Get-Location).Path
    Write-Host "[OK] Using current project folder: $repoRoot" -ForegroundColor Cyan
} else {
    $zipUrl = "https://github.com/$Repo/archive/refs/heads/$Branch.zip"
    $tmpZip = Join-Path $env:TEMP "farmroutes-$Branch.zip"
    $tmpExtract = Join-Path $env:TEMP "farmroutes-extract"
    Write-Host "Downloading FarmRoutes ($Repo@$Branch) from GitHub..." -ForegroundColor Yellow
    Invoke-WebRequest -Uri $zipUrl -OutFile $tmpZip -UseBasicParsing
    if (Test-Path $tmpExtract) { Remove-Item $tmpExtract -Recurse -Force }
    Expand-Archive -Path $tmpZip -DestinationPath $tmpExtract -Force
    $extractedFolder = (Get-ChildItem -Path $tmpExtract -Directory | Select-Object -First 1).FullName
    if (-not $extractedFolder) {
        Write-Host "[ERROR] Downloaded archive was empty or malformed." -ForegroundColor Red
        exit 1
    }
    if (Test-Path $InstallDir) {
        $backupMsg = "Updating existing folder at $InstallDir"
        Write-Host $backupMsg -ForegroundColor Yellow
        Copy-Item (Join-Path $extractedFolder "*") $InstallDir -Recurse -Force
    } else {
        New-Item -ItemType Directory -Path (Split-Path $InstallDir) -Force | Out-Null
        Move-Item $extractedFolder $InstallDir
    }
    Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
    Remove-Item $tmpExtract -Recurse -Force -ErrorAction SilentlyContinue
    $repoRoot = $InstallDir
    Write-Host "[OK] Installed FarmRoutes to: $repoRoot" -ForegroundColor Green
}

# 3. Install Python dependencies
$farmDir = Join-Path $repoRoot "farmroutes"
Write-Host "Checking Python dependencies (flask, numpy, scipy)..." -ForegroundColor Yellow
& python -m pip install -q -r (Join-Path $farmDir "requirements.txt")
Write-Host "[OK] Python dependencies ready." -ForegroundColor Green

# 4. Install farmroutes-safe-edit workflow skill globally into ~/.agents/skills
$skillSrc = Join-Path $repoRoot ".agents\skills\farmroutes-safe-edit"
if (Test-Path $skillSrc) {
    $skillDst = Join-Path $env:USERPROFILE ".agents\skills\farmroutes-safe-edit"
    if (Test-Path $skillDst) { Remove-Item $skillDst -Recurse -Force }
    New-Item -ItemType Directory -Path $skillDst -Force | Out-Null
    Copy-Item (Join-Path $skillSrc "*") $skillDst -Recurse -Force
    Write-Host "[OK] Installed AI skill to: $skillDst" -ForegroundColor Green
}

# 5. Run built-in safety verification
$verifier = Join-Path $repoRoot ".agents\skills\farmroutes-safe-edit\scripts\verify_farmroutes.py"
if (Test-Path $verifier) {
    Write-Host "Running safety verification suite..." -ForegroundColor Yellow
    Push-Location $farmDir
    try {
        & python $verifier --quick
    } finally {
        Pop-Location
    }
}

Write-Host ""
Write-Host "Setup complete!" -ForegroundColor Green
Write-Host "  Run anytime by double-clicking: $(Join-Path $repoRoot '2-Start-Server.bat')" -ForegroundColor White
Write-Host "  Open in browser: http://localhost:5000/demo" -ForegroundColor White

if ($Launch) {
    Start-Process "http://localhost:5000/demo"
    Set-Location $farmDir
    & python app.py
}
