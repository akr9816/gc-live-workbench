[CmdletBinding()]
param(
    [string]$Remote = "origin"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Path $PSScriptRoot -Parent

Push-Location $RepoRoot
try {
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
