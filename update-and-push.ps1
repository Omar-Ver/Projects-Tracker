# Commit local changes, push them to GitHub, then back up the database and rebuild/restart the Docker site
# (PostgreSQL + app, http://localhost:8090) through docker-run.ps1.
# Usage:  .\update-and-push.ps1 -Message "what changed"
#         .\update-and-push.ps1 -Message "..." -NoDocker     (git only)
#         .\update-and-push.ps1 -Pull                        (pull latest from GitHub first)
param([string]$Message, [switch]$Pull, [switch]$NoDocker)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if ($Pull) { git pull --rebase; if ($LASTEXITCODE -ne 0) { throw 'git pull failed' } }

git status --short
if (git status --porcelain) {
    if (-not $Message) { throw 'There are changes to commit: pass -Message "..."' }
    git add -A          # .gitignore keeps data/, backups/, .env, target/ out
    git commit -m $Message
    if ($LASTEXITCODE -ne 0) { throw 'git commit failed' }
}
git push
if ($LASTEXITCODE -ne 0) { throw 'git push failed (run .\update-and-push.ps1 -Pull first?)' }

if (-not $NoDocker) { & "$PSScriptRoot\docker-run.ps1" }
