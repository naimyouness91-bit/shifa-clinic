# Stop the Clinique backend listening on the given port (default 3000).
# Safety: only stops the process if it is node.exe running src/index.js
# (the backend entry point) — never kills unrelated node processes.
# Usage: npm run stop [-- <port>]
param([int]$Port = 3000)

$ErrorActionPreference = 'Stop'

$conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $conn) {
    Write-Host "Aucun serveur sur le port $Port : rien à arrêter."
    exit 0
}

$proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)"
if ($proc.Name -ne 'node.exe' -or $proc.CommandLine -notmatch 'src[/\\]index\.js') {
    Write-Warning "Le port $Port est utilisé par PID $($conn.OwningProcess) ($($proc.Name)) : ce n'est pas le backend Clinique, arrêt refusé."
    exit 1
}

Write-Host "Arrêt du backend Clinique (PID $($conn.OwningProcess), port $Port)..."
Stop-Process -Id $conn.OwningProcess -Force

for ($i = 0; $i -lt 10; $i++) {
    Start-Sleep -Milliseconds 500
    $still = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if (-not $still) {
        Write-Host "Backend arrêté. Le port $Port est libre : relancez avec npm start."
        exit 0
    }
}
Write-Warning "Le port $Port semble encore utilisé après l'arrêt."
    exit 1
