[CmdletBinding()]
param(
  [switch]$FrontendOnly,
  [switch]$WorkersOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if (-not $WorkersOnly) {
  & (Join-Path $PSScriptRoot "verify-frontend.ps1")
}

if (-not $FrontendOnly) {
  & (Join-Path $PSScriptRoot "verify-workers.ps1")
}
