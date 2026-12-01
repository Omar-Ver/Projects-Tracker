# Runs the site in Docker on this PC: PostgreSQL + the app (docker-compose.yml + docker-compose.local.yml).
# Backs up the database, builds the jar here (Docker can't reach npm/Maven behind the company proxy), rebuilds the
# app image and (re)starts both containers. Data stays in the Docker volume "poms_pgdata".
#
# Usage:  .\docker-run.ps1                 back up, build, (re)start  ->  http://localhost:8090
#         .\docker-run.ps1 -SkipBuild      back up and (re)start with the jar already in docker-local\
#         .\docker-run.ps1 -NoBackup       skip the database backup
#         .\docker-run.ps1 -Stop           stop both containers (data is kept)
#         .\docker-run.ps1 -BackupOnly     only write a database backup to backups\
# Needs .env next to docker-compose.yml with DB_PASSWORD=... (and TZ=Africa/Cairo).
param([switch]$Stop, [switch]$SkipBuild, [switch]$NoBackup, [switch]$BackupOnly)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$compose = @('-f', 'docker-compose.yml', '-f', 'docker-compose.local.yml')
$url = 'http://localhost:8090'

if (-not (Test-Path .env)) { throw '.env not found next to docker-compose.yml: it holds DB_PASSWORD for the database.' }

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
}

if ($BackupOnly) { Backup-Database; return }
if (-not $NoBackup) { Backup-Database }

# ---- build the jar here and hand it to the image
if (-not $SkipBuild) {
    # the company proxy re-signs HTTPS: let Maven trust the Windows certificate store
    if (-not $env:MAVEN_OPTS) { $env:MAVEN_OPTS = '-Djavax.net.ssl.trustStoreType=Windows-ROOT' }
    & "$PSScriptRoot\build.ps1" -SkipTests
    New-Item -ItemType Directory -Force docker-local | Out-Null
    Copy-Item backend\target\po-management-system-1.0.0.jar docker-local\app.jar -Force
}
if (-not (Test-Path docker-local\app.jar)) { throw 'docker-local\app.jar not found: run without -SkipBuild.' }

# ---- (re)start PostgreSQL + the app
docker compose @compose up -d --build
if ($LASTEXITCODE -ne 0) { throw 'docker compose up failed' }

Write-Host "Waiting for $url ..."
for ($i = 0; $i -lt 90; $i++) {
    try {
        # Windows PowerShell returns this JSON reply as bytes, so decode it before looking for "UP"
        $body = (Invoke-WebRequest -UseBasicParsing "$url/actuator/health" -TimeoutSec 3).Content
        if ($body -is [byte[]]) { $body = [Text.Encoding]::UTF8.GetString($body) }
        if ($body -match '"UP"') {
            Write-Host "Running. Open $url" -ForegroundColor Green
            return
        }
    } catch {}
    Start-Sleep -Seconds 2
}
throw "The app did not report healthy within 3 minutes. Check: docker compose $($compose -join ' ') logs app"
