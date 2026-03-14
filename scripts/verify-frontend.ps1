[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Set-FrontendBuildEnv {
  if (-not $env:NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    $env:NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = "pk_test_Y2xlcmsuZXhhbXBsZS5jb20k"
  }

  if (-not $env:NEXT_PUBLIC_SUPABASE_URL) {
    $env:NEXT_PUBLIC_SUPABASE_URL = "https://placeholder.supabase.co"
  }

  if (-not $env:NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    $env:NEXT_PUBLIC_SUPABASE_ANON_KEY = "placeholder"
  }
}

Push-Location (Join-Path $PSScriptRoot "..\frontend")
try {
  npm run lint
  npx tsc --noEmit
  npm test
  Set-FrontendBuildEnv
  npm run build
  npm run perf:budget
}
finally {
  Pop-Location
}
