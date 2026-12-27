[CmdletBinding()]
param(
    [string]$Remote = "origin",
    [switch]$SkipChecks
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Path $PSScriptRoot -Parent

Push-Location $RepoRoot
try {
    if (-not $SkipChecks) {
        $checkScript = Join-Path $PSScriptRoot "check_release.mjs"
        if (-not (Test-Path $checkScript)) {
            throw "Missing pre-release check script: $checkScript"
        }
        Write-Host "Running pre-release gate (scripts/check_release.mjs)..." -ForegroundColor Cyan
        node $checkScript
        if ($LASTEXITCODE -ne 0) {
            throw "Pre-release check failed. Deployment aborted (use -SkipChecks only in emergencies)."
        }
    } else {
        Write-Warning "Skipping pre-release checks (-SkipChecks)."
    }

    $ErrorActionPreference = "Continue"
    git show-ref --verify --quiet refs/heads/gh-pages
    if ($LASTEXITCODE -eq 0) {
        git branch -D gh-pages | Out-Null
    }
    git subtree split --prefix=src -b gh-pages
    if ($LASTEXITCODE -ne 0) { throw "git subtree split failed" }
    git push $Remote gh-pages:gh-pages --force
    if ($LASTEXITCODE -ne 0) { throw "git push gh-pages failed" }
    Write-Host "Deployed src/ to $Remote/gh-pages successfully." -ForegroundColor Green
} finally {
    Pop-Location
}
