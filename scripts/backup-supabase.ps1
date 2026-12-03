<#
.SYNOPSIS
  Creates a compressed PostgreSQL backup (.dump) of your Supabase database and prunes old backups.

.EXAMPLE
  $env:SUPABASE_DB_URL = "postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres"
  .\scripts\backup-supabase.ps1 -RetentionDays 30
#>
param(
  [string]$OutputDir = (Join-Path $PSScriptRoot "..\backups"),
  [int]$RetentionDays = 30
)

$ErrorActionPreference = "Stop"

if (-not $env:SUPABASE_DB_URL) {
  throw "SUPABASE_DB_URL environment variable is not set."
}

if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
  throw "pg_dump not found in PATH. Install PostgreSQL client tools and retry."
}

New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null

$stamp = (Get-Date).ToString("yyyy-MM-dd_HHmm")
$backupFile = Join-Path $OutputDir "popt-db-$stamp.dump"

Write-Host "Creating compressed backup: $backupFile"
& pg_dump $env:SUPABASE_DB_URL --format=custom --compress=9 --no-owner --no-acl -f $backupFile
if ($LASTEXITCODE -ne 0) {
  throw "pg_dump failed with exit code $LASTEXITCODE"
}

$sizeMB = [math]::Round((Get-Item $backupFile).Length / 1MB, 2)
Write-Host "Backup complete ($sizeMB MB)."

# Prune backups older than RetentionDays
$cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -Path $OutputDir -Filter "popt-db-*.dump" | Where-Object { $_.LastWriteTime -lt $cutoff } | ForEach-Object {
  Write-Host "Removing expired backup: $($_.Name)"
  Remove-Item $_.FullName -Force
}
