[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Invoke-CheckedCommand {
  param(
    [Parameter(Mandatory = $true)]
    [scriptblock]$Command,
    [Parameter(Mandatory = $true)]
    [string]$Description
  )

  & $Command
  if ($LASTEXITCODE -ne 0) {
    throw "$Description failed with exit code $LASTEXITCODE."
  }
}

function Set-FrontendBuildEnv {
  if (-not $env:NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    $env:NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = "pk_test_Y2xlcmsuZXhhbXBsZS5jb20k"
  }

  if (-not $env:NEXT_PUBLIC_SUPABASE_URL) {
    $env:NEXT_PUBLIC_SUPABASE_URL = "https://placeholder.supabase.co"
  }

  if (-not $env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    $env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "placeholder"
  }
}

Push-Location (Join-Path $PSScriptRoot "..\frontend")
try {
  Invoke-CheckedCommand -Description "frontend lint" -Command {
    bun run lint
  }
  Invoke-CheckedCommand -Description "frontend type-check" -Command {
    bunx tsc --noEmit
  }
  Invoke-CheckedCommand -Description "frontend tests" -Command {
    bun run test
  }
  Set-FrontendBuildEnv
  Invoke-CheckedCommand -Description "frontend build" -Command {
    bun run build
  }
  Invoke-CheckedCommand -Description "frontend performance budget" -Command {
    bun run perf:budget
  }
}
finally {
  Pop-Location
}
