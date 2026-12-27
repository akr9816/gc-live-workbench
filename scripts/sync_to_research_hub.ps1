[CmdletBinding()]
param(
    [string]$TargetDir = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Path $PSScriptRoot -Parent

if ([string]::IsNullOrWhiteSpace($TargetDir)) {
    if (-not [string]::IsNullOrWhiteSpace($env:GC_LIVE_SYNC_TARGET)) {
        $TargetDir = $env:GC_LIVE_SYNC_TARGET.Trim()
    } else {
        $localCfg = Join-Path $PSScriptRoot "sync_target.local.txt"
        if (Test-Path $localCfg) {
            $TargetDir = (Get-Content -Path $localCfg -Encoding UTF8 | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | Select-Object -First 1).Trim()
        }
    }
}

if ([string]::IsNullOrWhiteSpace($TargetDir)) {
    throw "TargetDir is required. Pass -TargetDir <path>, set GC_LIVE_SYNC_TARGET, or configure scripts/sync_target.local.txt."
}

New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

# Mirror static runtime files without .git (and without public AGENTS.md) so cloud drives stay clean
$items = @("src", "scripts", "docs", "README.md", "CHANGELOG.md", "start_pwa_server.bat")
foreach ($item in $items) {
    $srcPath = Join-Path $RepoRoot $item
    $dstPath = Join-Path $TargetDir $item
    if (Test-Path $srcPath) {
        if (Test-Path $srcPath -PathType Container) {
            if (Test-Path $dstPath) { Remove-Item -Path $dstPath -Recurse -Force }
            Copy-Item -Path $srcPath -Destination $dstPath -Recurse -Force
            Get-ChildItem -Path $dstPath -Filter "*.local.txt" -Recurse -ErrorAction SilentlyContinue | Remove-Item -Force
        } else {
            Copy-Item -Path $srcPath -Destination $dstPath -Force
        }
    }
}

Write-Host "Synced static PWA copy (without .git) to: $TargetDir" -ForegroundColor Green
