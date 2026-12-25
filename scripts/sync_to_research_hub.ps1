[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$TargetDir
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Path $PSScriptRoot -Parent

New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

# Mirror static runtime files without .git so cloud drives never corrupt Git metadata
$items = @("src", "scripts", "docs", "README.md", "start_pwa_server.bat")
foreach ($item in $items) {
    $srcPath = Join-Path $RepoRoot $item
    $dstPath = Join-Path $TargetDir $item
    if (Test-Path $srcPath) {
        if (Test-Path $srcPath -PathType Container) {
            if (Test-Path $dstPath) { Remove-Item -Path $dstPath -Recurse -Force }
            Copy-Item -Path $srcPath -Destination $dstPath -Recurse -Force
        } else {
            Copy-Item -Path $srcPath -Destination $dstPath -Force
        }
    }
}

Write-Host "Synced static PWA copy (without .git) to: $TargetDir" -ForegroundColor Green
