# Start PO Workforce Manager with the office settings (deploy\office\poms.env, made by setup-office.ps1).
#   powershell -ExecutionPolicy Bypass -File deploy\office\start-poms.ps1
#   ... -ResetAdmin   once, to set a temporary password for the "admin" account (changed at first sign-in)
# Stop it with Ctrl+C. To start it automatically with Windows, see "Run it as a service" in DEPLOYMENT.md.
param(
    [string]$Jar = '',
    [switch]$ResetAdmin
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not $Jar) { $Jar = Join-Path $root 'backend\target\po-management-system-1.0.0.jar' }
$envFile = Join-Path $PSScriptRoot 'poms.env'
if (-not (Test-Path $envFile)) { throw "Settings not found: $envFile. Run deploy\office\setup-office.ps1 first." }
if (-not (Test-Path $Jar)) { throw "App file not found: $Jar" }

foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
    $k, $v = $line -split '=', 2
    Set-Item -Path "Env:$($k.Trim())" -Value $v.Trim()
}
if ($ResetAdmin) {
    $s = Read-Host -AsSecureString 'Temporary password for "admin" (you will choose a new one at sign-in)'
    $env:ADMIN_USERNAME = 'admin'
    $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
    $env:ADMIN_RESET = 'true'
}
Write-Host "Starting on http://$($env:COMPUTERNAME):$($env:PORT)  (Ctrl+C to stop)"
& java -jar $Jar
