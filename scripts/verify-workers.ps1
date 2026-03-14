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
    Invoke-CheckedCommand -Description "ruff check" -Command {
      & $ruffPath check src/ tests/
    }
  } else {
    Invoke-CheckedCommand -Description "ruff check" -Command {
      ruff check src/ tests/
    }
  }

  Invoke-CheckedCommand -Description "mypy" -Command {
    python -m mypy src/
  }
  Invoke-CheckedCommand -Description "pytest" -Command {
    python -m pytest tests/ -v --tb=short
  }
}
finally {
  Pop-Location
}
