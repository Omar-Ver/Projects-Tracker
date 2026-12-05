# Runs the site in Docker on this PC: PostgreSQL + the app (docker-compose.yml + docker-compose.local.yml),
# reachable from colleagues' PCs on the same network. Backs up the database, builds the app image and (re)starts
# both containers. Data stays in the Docker volume "poms_pgdata".
#
# Usage:  .\docker-run.ps1                 back up, build, (re)start  ->  http://localhost:8090
#         .\docker-run.ps1 -FromSource     build everything inside Docker (only Docker needed on this PC; chosen
#                                          automatically when Java or Node is missing; needs Docker to reach npm/Maven)
#         .\docker-run.ps1 -SkipBuild      back up and (re)start with the jar already in docker-local\
#         .\docker-run.ps1 -OpenFirewall   also allow the port in Windows Firewall (asks for administrator rights)
#         .\docker-run.ps1 -NoBackup       skip the database backup
#         .\docker-run.ps1 -Stop           stop both containers (data is kept)
#         .\docker-run.ps1 -BackupOnly     only write a database backup to backups\
# On first run it creates .env next to docker-compose.yml (random DB_PASSWORD, TZ=Africa/Cairo, APP_PORT=8090).
# Optional in .env: BACKUP_COPY_DIR=<folder> also keeps every backup there (e.g. a OneDrive folder, off this PC).
param([switch]$Stop, [switch]$SkipBuild, [switch]$FromSource, [switch]$OpenFirewall, [switch]$NoBackup, [switch]$BackupOnly)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$compose = @('-f', 'docker-compose.yml', '-f', 'docker-compose.local.yml')
$firewallRule = 'PO Workforce Manager (Docker)'

docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker is not running. Start Docker Desktop, wait until it says "Engine running", then run this again.' }

# ---- settings (.env): created once with a random database password
if (-not (Test-Path .env)) {
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $dbPassword = ([Convert]::ToBase64String($bytes) -replace '[^A-Za-z0-9]', '')
    @(
        '# Docker settings for docker-run.ps1. PRIVATE: holds the database password. Not in git.'
        "DB_PASSWORD=$dbPassword"
        'TZ=Africa/Cairo'
        '# Port other PCs use: http://<this PC>:APP_PORT'
        'APP_PORT=8090'
    ) | Set-Content -Path .env -Encoding ascii
    Write-Host 'Created .env with a random database password (keep this file; the database needs it).' -ForegroundColor Green
}
$settings = @{}
foreach ($line in Get-Content .env) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') { $settings[$Matches[1]] = $Matches[2].Trim() }
}
if (-not $settings['DB_PASSWORD']) { throw '.env has no DB_PASSWORD: the database needs it.' }
$port = if ($settings['APP_PORT']) { [int]$settings['APP_PORT'] } else { 8090 }
$url = "http://localhost:$port"

if ($Stop) {
    docker compose @compose stop
    if ($LASTEXITCODE -ne 0) { throw 'docker compose stop failed' }
    Write-Host 'Stopped. The database volume poms_pgdata is kept.' -ForegroundColor Green
    return
}

# ---- database backup (pg_dump custom format), when the database container is running
function Backup-Database {
    if (-not (docker ps -q --filter 'name=^poms-db-1$')) { Write-Host 'Database container not running: no backup taken.'; return }
    $file = "poms-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
    New-Item -ItemType Directory -Force backups | Out-Null
    docker exec poms-db-1 pg_dump -U poms -Fc -f "/tmp/$file" poms
    if ($LASTEXITCODE -ne 0) { throw 'Database backup (pg_dump) failed: nothing was changed.' }
    docker cp "poms-db-1:/tmp/$file" "backups\$file"
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy the database backup out of the container: nothing was changed.' }
    docker exec poms-db-1 rm -f "/tmp/$file"
    Write-Host "Database backed up to backups\$file" -ForegroundColor Green
    # second copy somewhere that survives this PC (e.g. a OneDrive folder): BACKUP_COPY_DIR in .env
    if ($settings['BACKUP_COPY_DIR']) {
        try {
            New-Item -ItemType Directory -Force $settings['BACKUP_COPY_DIR'] | Out-Null
            Copy-Item "backups\$file" $settings['BACKUP_COPY_DIR'] -Force
            Write-Host "  copy saved to $($settings['BACKUP_COPY_DIR'])" -ForegroundColor Green
        } catch { Write-Warning "Could not copy the backup to $($settings['BACKUP_COPY_DIR']): $($_.Exception.Message)" }
    }
}

if ($BackupOnly) { Backup-Database; return }
if (-not $NoBackup) { Backup-Database }

# ---- Windows Firewall: let other PCs on the office network (Domain/Private, not Public) reach the port
function Test-FirewallRule { [bool](Get-NetFirewallRule -DisplayName $firewallRule -ErrorAction SilentlyContinue | Where-Object Enabled -eq 'True') }
if ($OpenFirewall -and -not (Test-FirewallRule)) {
    Write-Host "Adding Windows Firewall rule for TCP $port (Domain/Private networks); approve the administrator prompt."
    $cmd = "New-NetFirewallRule -DisplayName '$firewallRule' -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Domain,Private | Out-Null"
    Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile', '-Command', $cmd
    if (Test-FirewallRule) { Write-Host 'Firewall rule added.' -ForegroundColor Green }
    else { Write-Warning 'The firewall rule was not added (prompt declined?). Other PCs may not reach the site.' }
}

# ---- build: the jar here (default) or everything inside Docker (-FromSource)
$haveLocalTools = (Get-Command java -ErrorAction SilentlyContinue) -and (Get-Command npm -ErrorAction SilentlyContinue)
if (-not $FromSource -and -not $SkipBuild -and -not $haveLocalTools) {
    Write-Host 'Java or Node is not installed here: building everything inside Docker instead (-FromSource).' -ForegroundColor Yellow
    $FromSource = $true
}
if ($FromSource) {
    $env:APP_DOCKERFILE = 'Dockerfile'
} else {
    $env:APP_DOCKERFILE = 'Dockerfile.local'
    if (-not $SkipBuild) {
        # the company proxy re-signs HTTPS: let Maven trust the Windows certificate store
        if (-not $env:MAVEN_OPTS) { $env:MAVEN_OPTS = '-Djavax.net.ssl.trustStoreType=Windows-ROOT' }
        & "$PSScriptRoot\build.ps1" -SkipTests
        New-Item -ItemType Directory -Force docker-local | Out-Null
        Copy-Item backend\target\po-management-system-1.0.0.jar docker-local\app.jar -Force
    }
    if (-not (Test-Path docker-local\app.jar)) { throw 'docker-local\app.jar not found: run without -SkipBuild, or use -FromSource.' }
}

# ---- (re)start PostgreSQL + the app
docker compose @compose up -d --build
if ($LASTEXITCODE -ne 0) {
    if ($FromSource) { throw 'docker compose up failed. If npm/Maven downloads failed, Docker cannot get past the company proxy: install Java 21 + Node 20 and run without -FromSource.' }
    throw 'docker compose up failed'
}

Write-Host "Waiting for $url ..."
$healthy = $false
for ($i = 0; $i -lt 90 -and -not $healthy; $i++) {
    try {
        # Windows PowerShell returns this JSON reply as bytes, so decode it before looking for "UP"
        $body = (Invoke-WebRequest -UseBasicParsing "$url/actuator/health" -TimeoutSec 3).Content
        if ($body -is [byte[]]) { $body = [Text.Encoding]::UTF8.GetString($body) }
        $healthy = $body -match '"UP"'
    } catch {}
    if (-not $healthy) { Start-Sleep -Seconds 2 }
}
if (-not $healthy) { throw "The app did not report healthy within 3 minutes. Check: docker compose $($compose -join ' ') logs app" }

Write-Host ''
Write-Host "Running. On this PC: $url" -ForegroundColor Green
$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.PrefixOrigin -in 'Dhcp', 'Manual' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback|VirtualBox|VMware' } |
    Select-Object -ExpandProperty IPAddress
Write-Host 'Colleagues on the same network open:' -ForegroundColor Green
Write-Host "  http://$($env:COMPUTERNAME):$port"
foreach ($ip in $ips) { Write-Host "  http://${ip}:$port" }
if (-not (Test-FirewallRule)) {
    Write-Warning "Windows Firewall may block port $port for other PCs. Run once:  .\docker-run.ps1 -SkipBuild -NoBackup -OpenFirewall"
}

# first start only: the app creates the administrator with a random password and prints it once in its log
$firstStart = docker compose @compose logs --no-log-prefix app | Select-String -Pattern 'First start: administrator account created' -Context 0, 3
if ($firstStart) {
    Write-Host ''
    Write-Host 'First start: administrator account created (you will choose a new password at sign-in):' -ForegroundColor Yellow
    $firstStart.Context.PostContext | ForEach-Object { Write-Host "  $($_.Trim())" }
}
