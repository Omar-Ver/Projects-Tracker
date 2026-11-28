# Builds the whole application into ONE runnable jar:
#   1. React UI  -> backend/src/main/resources/static
#   2. Spring Boot backend (+ tests) -> backend/target/po-management-system-1.0.0.jar
# Usage:  .\build.ps1            (with tests)
#         .\build.ps1 -SkipTests
param([switch]$SkipTests)
# 'Continue': Maven/npm print warnings on stderr; success is judged by their exit codes below.
$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot

Push-Location "$root\frontend"
try {
    if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
} finally { Pop-Location }

Push-Location "$root\backend"
try {
    $mvnArgs = @('-B', 'package')
    if ($SkipTests) { $mvnArgs += '-DskipTests' }
    & .\mvnw.cmd @mvnArgs
    if ($LASTEXITCODE -ne 0) { throw 'Backend build failed' }
} finally { Pop-Location }

Write-Host ''
Write-Host 'Build complete. Run it with:' -ForegroundColor Green
Write-Host '  java -jar backend\target\po-management-system-1.0.0.jar'
Write-Host 'Then open http://localhost:8080'
