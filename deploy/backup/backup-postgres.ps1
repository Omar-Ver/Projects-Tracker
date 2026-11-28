# Daily PostgreSQL backup for Windows. Keeps the last 30 days.
# Schedule it: Task Scheduler > Create Task > Daily 01:00 >
#   Program: powershell.exe
#   Arguments: -NoProfile -ExecutionPolicy Bypass -File "C:\Apps\poms\backup-postgres.ps1"
# The password is read from %APPDATA%\postgresql\pgpass.conf of the account running the task
# (one line:  localhost:5432:poms:poms:THE-DB-PASSWORD), so it is not stored in this script.
param(
    [string]$BackupDir = 'D:\Backups\poms',
    [int]$KeepDays = 30,
    [string]$PgBin = 'C:\Program Files\PostgreSQL\16\bin'
)
$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$file = Join-Path $BackupDir ("poms-{0}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmm'))

& (Join-Path $PgBin 'pg_dump.exe') --host localhost --username poms --format custom --file $file poms
if ($LASTEXITCODE -ne 0) { Write-Error "Backup FAILED (exit code $LASTEXITCODE)"; exit 1 }

Get-ChildItem $BackupDir -Filter 'poms-*.dump' |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
    Remove-Item -Force
Write-Output "Backup written: $file"
