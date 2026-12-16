$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Affiliate Video Studio (Electron + AI + Remotion + FFmpeg)" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$pythonExe = Join-Path $PSScriptRoot "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    Write-Host "[1/3] Creating Python virtual environment..." -ForegroundColor Yellow
    Set-Location "$PSScriptRoot\backend"
    python -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    Set-Location $PSScriptRoot
}

Write-Host "[1/2] Starting Python FastAPI Backend on http://127.0.0.1:8765 ..." -ForegroundColor Green
$backendProc = Start-Process -FilePath $pythonExe -ArgumentList "-m uvicorn app.main:app --host 127.0.0.1 --port 8765 --reload" -WorkingDirectory "$PSScriptRoot\backend" -PassThru

try {
    Start-Sleep -Seconds 2
    Write-Host "[2/2] Starting Vite + Electron Desktop Studio ..." -ForegroundColor Green
    Set-Location "$PSScriptRoot\desktop"
    npm run dev
} finally {
    if ($backendProc -and -not $backendProc.HasExited) {
        Write-Host "Stopping Python Backend..." -ForegroundColor Yellow
        Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
