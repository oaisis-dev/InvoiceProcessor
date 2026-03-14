[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Add-UserPythonPaths {
  $userScripts = python -c "import sysconfig; print(sysconfig.get_path('scripts', scheme='nt_user'))"
  $userSite = python -c "import sysconfig; print(sysconfig.get_path('purelib', scheme='nt_user'))"

  if ($userScripts -and (Test-Path $userScripts)) {
    $env:PATH = "$userScripts;$env:PATH"
  }

  if ($userSite -and (Test-Path $userSite)) {
    if ($env:PYTHONPATH) {
      $env:PYTHONPATH = "$userSite;$env:PYTHONPATH"
    } else {
      $env:PYTHONPATH = $userSite
    }
  }

  return @{
    UserScripts = $userScripts
  }
}

$pythonPaths = Add-UserPythonPaths
$ruffPath = if ($pythonPaths.UserScripts) {
  Join-Path $pythonPaths.UserScripts "ruff.exe"
} else {
  $null
}

Push-Location (Join-Path $PSScriptRoot "..\workers")
try {
  if ($ruffPath -and (Test-Path $ruffPath)) {
    & $ruffPath check src/ tests/
  } else {
    ruff check src/ tests/
  }

  python -m mypy src/
  python -m pytest tests/ -v --tb=short
}
finally {
  Pop-Location
}
