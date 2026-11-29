# =====================================================================
# One-time setup: PO Workforce Manager on an office Windows PC with PostgreSQL,
# shared with colleagues on the same network.
#
# Run in an ADMINISTRATOR PowerShell, from the project folder:
#   powershell -ExecutionPolicy Bypass -File deploy\office\setup-office.ps1
#
# What it does (each step is skipped if already done):
#   1. Checks Java 21+ and PostgreSQL are installed
#   2. Creates the "poms" database and its login (you choose the password; it is never shown)
#   3. Writes the private settings file deploy\office\poms.env (readable only by you and admins)
#   4. Lets the nightly backup sign in to the database (pgpass.conf)
#   5. Copies all data from the current built-in database (data\poms.mv.db) into PostgreSQL
#   6. Opens port 8080 in Windows Firewall for the office network (Domain/Private, not Public)
# The current data\poms.mv.db is only read, never changed.
# =====================================================================
param(
    [string]$Jar = '',
    [string]$H2Path = '',
    [int]$Port = 8080,
    [switch]$SkipTransfer
)
$ErrorActionPreference = 'Continue'   # native tools write to stderr; failures are checked explicitly
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not $Jar) { $Jar = Join-Path $root 'backend\target\po-management-system-1.0.0.jar' }
if (-not $H2Path) { $H2Path = Join-Path $root 'data\poms' }
$envFile = Join-Path $PSScriptRoot 'poms.env'

function Write-Step($n, $text) { Write-Host ""; Write-Host "[$n/6] $text" -ForegroundColor Cyan }
function Read-Secret($prompt) {
    $s = Read-Host -AsSecureString $prompt
    [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}

# ---- 1. prerequisites ------------------------------------------------------------------------
Write-Step 1 'Checking Java and PostgreSQL'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Warning 'Not running as Administrator: the firewall step (6) will be skipped.' }
$javaVersion = [string](cmd /c "java -version 2>&1" | Select-Object -First 1)
if ($javaVersion -notmatch '"(\d+)') { throw 'Java not found. Install Java 21+ (https://adoptium.net), open a new PowerShell and run this again.' }
if ([int]$Matches[1] -lt 21) { throw "Java $($Matches[1]) found; version 21 or newer is needed (https://adoptium.net)." }
Write-Host "  Java: $javaVersion"
if (-not (Test-Path $Jar)) { throw "App file not found: $Jar  (build it with .\build.ps1, or pass -Jar <path>)" }
$psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $psql) {
    throw "PostgreSQL not found. Install it (choose and remember the 'postgres' administrator password), then run this again:`n  winget install -e --id PostgreSQL.PostgreSQL.16`n  or download it from https://www.postgresql.org/download/windows/"
}
$pgBin = Split-Path $psql.FullName
Write-Host "  PostgreSQL: $pgBin"

# ---- 2. database and login -------------------------------------------------------------------
Write-Step 2 'Database "poms" and login "poms"'
Write-Host "  You'll be asked for the PostgreSQL 'postgres' administrator password (chosen when PostgreSQL was installed)."
$env:PGPASSWORD = Read-Secret '  postgres administrator password'
$exists = (& $psql.FullName -h localhost -U postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='poms'") 2>$null
if ($LASTEXITCODE -ne 0) { Remove-Item Env:PGPASSWORD; throw 'Could not sign in to PostgreSQL as postgres. Check the password and that the PostgreSQL service is running.' }
if ($exists -match '1') {
    Write-Host '  Login "poms" already exists.'
    $dbPassword = Read-Secret '  Password of the existing "poms" login'
} else {
    do {
        $dbPassword = Read-Secret '  Choose a password for the "poms" database login (12+ characters)'
        $again = Read-Secret '  Type it again'
        if ($dbPassword -ne $again) { Write-Warning 'They did not match.' } elseif ($dbPassword.Length -lt 12) { Write-Warning 'Use at least 12 characters.' }
    } while ($dbPassword -ne $again -or $dbPassword.Length -lt 12)
    $sqlPw = $dbPassword.Replace("'", "''")
    & $psql.FullName -h localhost -U postgres -v ON_ERROR_STOP=1 -q -c "CREATE USER poms WITH PASSWORD '$sqlPw'" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Creating the login failed.' }
    Write-Host '  Login "poms" created.'
}
$dbExists = & $psql.FullName -h localhost -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='poms'"
if ($dbExists -notmatch '1') {
    & $psql.FullName -h localhost -U postgres -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE poms OWNER poms ENCODING 'UTF8' TEMPLATE template0" | Out-Null
    & $psql.FullName -h localhost -U postgres -d poms -v ON_ERROR_STOP=1 -q -c "GRANT ALL ON SCHEMA public TO poms" | Out-Null
    Write-Host '  Database "poms" created.'
} else { Write-Host '  Database "poms" already exists.' }
Remove-Item Env:PGPASSWORD

# ---- 3. private settings file ----------------------------------------------------------------
Write-Step 3 "Settings file $envFile"
@"
# PO Workforce Manager - office settings. PRIVATE: contains the database password. Not in git.
SPRING_PROFILES_ACTIVE=postgres
DB_URL=jdbc:postgresql://localhost:5432/poms
DB_USER=poms
DB_PASSWORD=$dbPassword
PORT=$Port
# Listen on the office network so colleagues can open http://$($env:COMPUTERNAME):$Port
SERVER_ADDRESS=0.0.0.0
# Plain http on the office network. Set to true only when an HTTPS proxy is in front (see DEPLOYMENT.md).
COOKIE_SECURE=false
SEED_DEMO_DATA=false
ALLOW_DATE_SIMULATION=false
DEMO_LOGINS=false
SESSION_TIMEOUT=8h
"@ | Set-Content -Path $envFile -Encoding ascii
# readable only by the current user, Administrators and SYSTEM
& icacls $envFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" "*S-1-5-32-544:(F)" "*S-1-5-18:(F)" | Out-Null
Write-Host '  Written (access limited to you and administrators).'

# ---- 4. password file for the nightly backup -------------------------------------------------
Write-Step 4 'Backup sign-in (pgpass.conf)'
$pgpassDir = Join-Path $env:APPDATA 'postgresql'
New-Item -ItemType Directory -Force -Path $pgpassDir | Out-Null
$pgpass = Join-Path $pgpassDir 'pgpass.conf'
$line = "localhost:5432:poms:poms:$($dbPassword.Replace('\','\\').Replace(':','\:'))"
$existing = if (Test-Path $pgpass) { Get-Content $pgpass | Where-Object { $_ -notmatch '^localhost:5432:poms:poms:' } } else { @() }
@($existing) + $line | Set-Content -Path $pgpass -Encoding ascii
Write-Host "  $pgpass updated. Schedule deploy\backup\backup-postgres.ps1 daily (instructions inside it)."

# ---- 5. copy the current data ----------------------------------------------------------------
Write-Step 5 'Copying the current data into PostgreSQL'
if ($SkipTransfer) { Write-Host '  Skipped (-SkipTransfer).' }
elseif (-not (Test-Path "$H2Path.mv.db")) { Write-Host "  No built-in database at $H2Path.mv.db - starting with an empty database." }
else {
    Write-Host '  The app must be stopped while copying.'
    $env:DB_URL = 'jdbc:postgresql://localhost:5432/poms'; $env:DB_USER = 'poms'; $env:DB_PASSWORD = $dbPassword
    & java -jar $Jar transfer-from-h2 "--from=$H2Path"
    $code = $LASTEXITCODE
    Remove-Item Env:DB_PASSWORD
    if ($code -eq 4) {
        $answer = Read-Host '  PostgreSQL already has data. Replace ALL of it with the built-in database? Type YES to replace'
        if ($answer -ceq 'YES') {
            $env:DB_PASSWORD = $dbPassword
            & java -jar $Jar transfer-from-h2 "--from=$H2Path" --replace
            $code = $LASTEXITCODE
            Remove-Item Env:DB_PASSWORD
        } else { Write-Host '  Kept the existing PostgreSQL data.'; $code = 0 }
    }
    if ($code -ne 0) { throw "Copy failed (exit code $code). Nothing was changed in data\poms.mv.db." }
}

# ---- 6. firewall -----------------------------------------------------------------------------
Write-Step 6 "Windows Firewall: allow port $Port on the office network"
if (-not $isAdmin) { Write-Warning '  Skipped: run as Administrator, or ask IT to allow inbound TCP 8080 (Domain/Private).' }
elseif (Get-NetFirewallRule -DisplayName 'PO Workforce Manager' -ErrorAction SilentlyContinue) { Write-Host '  Rule already exists.' }
else {
    New-NetFirewallRule -DisplayName 'PO Workforce Manager' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private | Out-Null
    Write-Host '  Rule added (Domain and Private networks only).'
}

Write-Host ""
Write-Host 'Setup complete.' -ForegroundColor Green
Write-Host 'First start (sets a temporary admin password you must change at sign-in):'
Write-Host '  powershell -ExecutionPolicy Bypass -File deploy\office\start-poms.ps1 -ResetAdmin'
Write-Host 'After that, start normally:'
Write-Host '  powershell -ExecutionPolicy Bypass -File deploy\office\start-poms.ps1'
Write-Host "Colleagues open: http://$($env:COMPUTERNAME):$Port"
