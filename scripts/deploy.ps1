<#
.SYNOPSIS
  Local deploy script for Invoice Intelligence — PowerShell version.

.DESCRIPTION
  Builds Docker images, pushes to Artifact Registry, and deploys to Cloud Run.
  Shows detailed step-by-step progress with timestamps (CI/CD style).

.PARAMETER Service
  Service to deploy: worker, email-intake, backend-api, dispatcher, frontend, admin, mcp, ocr-service, all

.PARAMETER Env
  Target environment: staging (default) or production

.PARAMETER PromoteSha
  For production: re-tag existing staging image instead of rebuilding

.EXAMPLE
  .\scripts\deploy.ps1 frontend
  .\scripts\deploy.ps1 all
  .\scripts\deploy.ps1 worker -Env production -PromoteSha abc123
#>

param(
    [Parameter(Position = 0, Mandatory = $true)]
    [ValidateSet("worker", "email-intake", "backend-api", "dispatcher", "frontend", "admin", "mcp", "ocr-service", "all")]
    [string]$Service,

    [ValidateSet("staging", "production")]
    [string]$Env = "staging",

    [string]$PromoteSha = ""
)

$ErrorActionPreference = "Stop"

# Guard: frontend + admin bake NEXT_PUBLIC_* (Stripe live key, etc.) into the
# JS bundle at build time, so promoting a staging-tagged image to prod would
# ship test-mode Stripe to real users. Force these through the CI workflow,
# which rebuilds at promotion time with PROD_NEXT_PUBLIC_* secrets.
if ($Env -eq "production" -and ($Service -eq "frontend" -or $Service -eq "admin" -or $Service -eq "all")) {
    if ($Service -eq "all") {
        Write-Host "ERROR: 'all' to production is not supported by this script — frontend and admin must rebuild with prod build args." -ForegroundColor Red
    } else {
        Write-Host "ERROR: Production deploys of '$Service' must go through the CI workflow." -ForegroundColor Red
    }
    Write-Host "Run: gh workflow run deploy-$Service.yml -f environment=production -f promote_sha=<sha>" -ForegroundColor Yellow
    Write-Host "Reason: Next.js inlines NEXT_PUBLIC_* into the bundle at build time, so the prod image must be rebuilt with prod values (Stripe live key, prod Supabase, etc.)." -ForegroundColor Yellow
    exit 1
}

# ── Constants ────────────────────────────────────────────────────────────────
$PROJECT_ID = "gen-lang-client-0217982473"
$REGION = "us-central1"
$REGISTRY = "$REGION-docker.pkg.dev/$PROJECT_ID/invoice-intelligence"
$SCRIPT_DIR = Split-Path -Parent $MyInvocation.MyCommand.Path
$REPO_ROOT = Split-Path -Parent $SCRIPT_DIR

# ── State ────────────────────────────────────────────────────────────────────
$script:IMAGE_REF = ""
$script:SA_SUFFIX = ""
$script:StepNum = 0
$script:DeployStart = Get-Date
$GIT_SHA = (git -C $REPO_ROOT rev-parse --short HEAD).Trim()

# ── Progress helpers ─────────────────────────────────────────────────────────

function Write-Elapsed {
    return ((Get-Date) - $script:DeployStart).ToString("mm\:ss")
}

function Write-Step([string]$Message) {
    $script:StepNum++
    $e = Write-Elapsed
    Write-Host ""
    Write-Host "[$e] " -NoNewline -ForegroundColor DarkGray
    Write-Host "Step $($script:StepNum): $Message" -ForegroundColor Cyan
    Write-Host ("─" * 70) -ForegroundColor DarkGray
}

function Write-Info([string]$Message) {
    $e = Write-Elapsed
    Write-Host "[$e]   → " -NoNewline -ForegroundColor DarkGray
    Write-Host $Message -ForegroundColor White
}

function Write-OK([string]$Message) {
    $e = Write-Elapsed
    Write-Host "[$e]   " -NoNewline -ForegroundColor DarkGray
    Write-Host "✓ $Message" -ForegroundColor Green
}

function Write-Fail([string]$Message) {
    $e = Write-Elapsed
    Write-Host "[$e]   " -NoNewline -ForegroundColor DarkGray
    Write-Host "✗ $Message" -ForegroundColor Red
}

function Write-Warn([string]$Message) {
    $e = Write-Elapsed
    Write-Host "[$e]   " -NoNewline -ForegroundColor DarkGray
    Write-Host "⚠ $Message" -ForegroundColor Yellow
}

function Invoke-Streaming {
    param(
        [string]$Label,
        [string]$Command,
        [string[]]$Arguments
    )
    Write-Info $Label
    $process = Start-Process -FilePath $Command -ArgumentList $Arguments `
        -NoNewWindow -PassThru -RedirectStandardOutput "$env:TEMP\deploy-stdout.log" -RedirectStandardError "$env:TEMP\deploy-stderr.log"

    # Stream output while process runs
    $outJob = Start-Job -ScriptBlock {
        param($f)
        Get-Content $f -Wait -ErrorAction SilentlyContinue
    } -ArgumentList "$env:TEMP\deploy-stdout.log"

    $errJob = Start-Job -ScriptBlock {
        param($f)
        Get-Content $f -Wait -ErrorAction SilentlyContinue
    } -ArgumentList "$env:TEMP\deploy-stderr.log"

    while (-not $process.HasExited) {
        # Read stdout
        Receive-Job $outJob -ErrorAction SilentlyContinue | ForEach-Object {
            $line = $_
            if ($line -match "ERROR|error:") {
                Write-Host "         $line" -ForegroundColor Red
            } elseif ($line -match "CACHED") {
                Write-Host "         $line" -ForegroundColor DarkYellow
            } elseif ($line -match "done|Done|DONE|deployed|Layer already exists") {
                Write-Host "         $line" -ForegroundColor Green
            } elseif ($line -match "^#\d+") {
                Write-Host "         $line" -ForegroundColor DarkGray
            } elseif ($line -match "Waiting") {
                # skip noisy docker push waiting lines
            } elseif ($line.Trim()) {
                Write-Host "         $line" -ForegroundColor Gray
            }
        }
        # Read stderr (gcloud/docker send progress here)
        Receive-Job $errJob -ErrorAction SilentlyContinue | ForEach-Object {
            $line = $_
            if ($line -match "ERROR|error:") {
                Write-Host "         $line" -ForegroundColor Red
            } elseif ($line -match "Waiting") {
                # skip
            } elseif ($line.Trim()) {
                Write-Host "         $line" -ForegroundColor Gray
            }
        }
        Start-Sleep -Milliseconds 500
    }

    # Final flush
    Start-Sleep -Milliseconds 500
    Receive-Job $outJob -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.Trim() -and $_ -notmatch "Waiting") { Write-Host "         $_" -ForegroundColor Gray }
    }
    Receive-Job $errJob -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.Trim() -and $_ -notmatch "Waiting") { Write-Host "         $_" -ForegroundColor Gray }
    }

    Stop-Job $outJob -ErrorAction SilentlyContinue
    Stop-Job $errJob -ErrorAction SilentlyContinue
    Remove-Job $outJob, $errJob -Force -ErrorAction SilentlyContinue
    Remove-Item "$env:TEMP\deploy-stdout.log", "$env:TEMP\deploy-stderr.log" -Force -ErrorAction SilentlyContinue

    if ($process.ExitCode -ne 0) {
        Write-Fail "$Label — failed (exit code $($process.ExitCode))"
        throw "$Label failed"
    }
    Write-OK $Label
}

# ── Core functions ───────────────────────────────────────────────────────────

function Configure-Docker {
    Write-Step "Configure Docker for Artifact Registry"
    Invoke-Streaming "Authenticate Docker with GCP" "gcloud" @("auth", "configure-docker", "$REGION-docker.pkg.dev", "--quiet")
}

function Resolve-Env([string]$ImageName) {
    if ($Env -eq "production") {
        if ($PromoteSha) {
            $script:IMAGE_REF = "$REGISTRY/${ImageName}:staging-$PromoteSha"
        } else {
            $script:IMAGE_REF = "$REGISTRY/${ImageName}:staging-latest"
            Write-Warn "No -PromoteSha given, using staging-latest for $ImageName"
        }
        $script:SA_SUFFIX = ""
    } else {
        $script:IMAGE_REF = "$REGISTRY/${ImageName}:staging-$GIT_SHA"
        $script:SA_SUFFIX = "-stg"
    }
}

function Build-AndPush([string]$ImageName, [string]$Dockerfile, [string]$BuildContext, [string[]]$ExtraArgs = @()) {
    if ($Env -eq "production") {
        Write-Info "Production deploy — skipping build (promoting existing image)"
        return
    }

    # Build
    Write-Step "Build Docker image: $ImageName"
    $buildArgs = @("build", "-f", $Dockerfile, "-t", "$REGISTRY/${ImageName}:staging-$GIT_SHA", "-t", "$REGISTRY/${ImageName}:staging-latest") + $ExtraArgs + @($BuildContext)
    Invoke-Streaming "docker build $ImageName" "docker" $buildArgs

    # Push
    Write-Step "Push image: $ImageName"
    Invoke-Streaming "docker push $ImageName" "docker" @("push", "$REGISTRY/$ImageName", "--all-tags")
}

function Deploy-CloudRunService([string]$SvcName, [string[]]$ExtraArgs = @()) {
    Write-Step "Deploy Cloud Run: $SvcName"
    Write-Info "Image: $($script:IMAGE_REF)"
    $deployArgs = @("run", "deploy", $SvcName, "--image", $script:IMAGE_REF, "--region", $REGION, "--project", $PROJECT_ID) + $ExtraArgs
    Invoke-Streaming "gcloud run deploy $SvcName" "gcloud" $deployArgs

    # Always route 100% traffic to latest revision (prevents stale pins from rollbacks)
    Write-Info "Routing traffic to latest revision..."
    Invoke-Streaming "Route traffic → latest" "gcloud" @("run", "services", "update-traffic", $SvcName, "--to-latest", "--region", $REGION, "--project", $PROJECT_ID)
}

function Deploy-CloudRunJob([string]$JobName) {
    Write-Step "Update Cloud Run job: $JobName"
    Write-Info "Image: $($script:IMAGE_REF)"
    Invoke-Streaming "gcloud run jobs update $JobName" "gcloud" @("run", "jobs", "update", $JobName, "--image", $script:IMAGE_REF, "--region", $REGION, "--project", $PROJECT_ID)
}

function Load-EnvDeploy {
    $envFile = Join-Path $REPO_ROOT ".env.deploy"
    if (Test-Path $envFile) {
        Write-Info "Loading build args from .env.deploy"
        Get-Content $envFile | ForEach-Object {
            if ($_ -match '^\s*([^#=][^=]*)=(.*)$') {
                [System.Environment]::SetEnvironmentVariable($Matches[1].Trim(), $Matches[2].Trim())
            }
        }
        Write-OK "Build args loaded"
    } else {
        Write-Warn "No .env.deploy found — frontend builds may fail"
        Write-Warn "Create $envFile with NEXT_PUBLIC_* variables"
    }
}

# ── Service deploy functions ─────────────────────────────────────────────────

function Deploy-Worker {
    Resolve-Env "invoice-worker"
    $svcName = if ($Env -ne "production") { "invoice-worker-$Env" } else { "invoice-worker" }
    Build-AndPush "invoice-worker" "$REPO_ROOT\apps\worker-invoice\Dockerfile" $REPO_ROOT
    Deploy-CloudRunService $svcName @("--service-account=invoice-worker$($script:SA_SUFFIX)@$PROJECT_ID.iam.gserviceaccount.com")
}

function Deploy-EmailIntake {
    Resolve-Env "email-intake"
    $jobName = if ($Env -ne "production") { "email-intake-$Env" } else { "email-intake" }
    Build-AndPush "email-intake" "$REPO_ROOT\apps\worker-email\Dockerfile" $REPO_ROOT
    Deploy-CloudRunJob $jobName
}

function Deploy-BackendApi {
    Resolve-Env "backend-api"
    if ($Env -eq "production") {
        $svcName = "backend-api"
        $corsOrigins = "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com"
        $clerkParties = "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com"
        $clerkDomains = "clerk.openoaisis.com"
    } else {
        $svcName = "backend-api-$Env"
        $corsOrigins = "https://invoice-stg.openoaisis.com,https://invoice-frontend-staging-adcjfbpuca-uc.a.run.app,http://localhost:3000"
        $clerkParties = "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com,https://invoice-stg.openoaisis.com,https://invoice-frontend-staging-adcjfbpuca-uc.a.run.app,http://localhost:3000"
        $clerkDomains = "clerk.openoaisis.com,national-man-42.clerk.accounts.dev"
    }
    Build-AndPush "backend-api" "$REPO_ROOT\apps\api\Dockerfile" $REPO_ROOT
    Deploy-CloudRunService $svcName @(
        "--service-account=backend-api$($script:SA_SUFFIX)@$PROJECT_ID.iam.gserviceaccount.com",
        "--update-env-vars=^||^CORS_ORIGINS=$corsOrigins||CLERK_DOMAIN=$clerkDomains||CLERK_AUTHORIZED_PARTIES=$clerkParties"
    )
}

function Deploy-Dispatcher {
    Resolve-Env "notification-dispatcher"
    $svcName = if ($Env -ne "production") { "notification-dispatcher-$Env" } else { "notification-dispatcher" }
    Build-AndPush "notification-dispatcher" "$REPO_ROOT\apps\dispatcher\Dockerfile" $REPO_ROOT
    Deploy-CloudRunService $svcName @("--service-account=notification-dispatcher$($script:SA_SUFFIX)@$PROJECT_ID.iam.gserviceaccount.com")
}

function Deploy-Frontend {
    Load-EnvDeploy
    Resolve-Env "invoice-frontend"
    $svcName = if ($Env -ne "production") { "invoice-frontend-$Env" } else { "invoice-frontend" }
    $buildArgs = @(
        "--build-arg", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$($env:NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)",
        "--build-arg", "NEXT_PUBLIC_CLERK_DOMAIN=$($env:NEXT_PUBLIC_CLERK_DOMAIN)",
        "--build-arg", "NEXT_PUBLIC_SUPABASE_URL=$($env:NEXT_PUBLIC_SUPABASE_URL)",
        "--build-arg", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$($env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)",
        "--build-arg", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=$($env:NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)"
    )
    Build-AndPush "invoice-frontend" "$REPO_ROOT\apps\dashboard\Dockerfile" $REPO_ROOT $buildArgs
    Deploy-CloudRunService $svcName @("--service-account=invoice-frontend$($script:SA_SUFFIX)@$PROJECT_ID.iam.gserviceaccount.com")
}

function Deploy-Admin {
    Load-EnvDeploy
    Resolve-Env "invoice-admin"
    $svcName = if ($Env -ne "production") { "invoice-admin-$Env" } else { "invoice-admin" }
    $buildArgs = @(
        "--build-arg", "NEXT_PUBLIC_GOOGLE_CLIENT_ID=$($env:NEXT_PUBLIC_GOOGLE_CLIENT_ID)"
    )
    Build-AndPush "invoice-admin" "$REPO_ROOT\apps\admin\Dockerfile" $REPO_ROOT $buildArgs
    Deploy-CloudRunService $svcName @("--service-account=invoice-admin$($script:SA_SUFFIX)@$PROJECT_ID.iam.gserviceaccount.com")
}

function Deploy-Mcp {
    Resolve-Env "invoice-mcp"
    $svcName = if ($Env -ne "production") { "invoice-mcp-$Env" } else { "invoice-mcp" }
    Build-AndPush "invoice-mcp" "$REPO_ROOT\apps\mcp-server\Dockerfile" $REPO_ROOT
    Deploy-CloudRunService $svcName @("--service-account=invoice-mcp$($script:SA_SUFFIX)@$PROJECT_ID.iam.gserviceaccount.com")
}

function Deploy-OcrService {
    Resolve-Env "ocr-service"
    $svcName = if ($Env -ne "production") { "ocr-service-$Env" } else { "ocr-service" }
    Build-AndPush "ocr-service" "$REPO_ROOT\apps\ocr-service\Dockerfile" "$REPO_ROOT\apps\ocr-service"
    Deploy-CloudRunService $svcName @("--service-account=ocr-service$($script:SA_SUFFIX)@$PROJECT_ID.iam.gserviceaccount.com")
}

# ── Main ─────────────────────────────────────────────────────────────────────

Write-Host ""
Write-Host "╔══════════════════════════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║  Invoice Intelligence — Deploy to $($Env.ToUpper().PadRight(12))                   ║" -ForegroundColor Cyan
Write-Host "║  Service: $($Service.PadRight(54))║" -ForegroundColor Cyan
Write-Host "║  Git SHA: $($GIT_SHA.PadRight(54))║" -ForegroundColor Cyan
Write-Host "╚══════════════════════════════════════════════════════════════════╝" -ForegroundColor Cyan

Configure-Docker

$allServices = @(
    @{ Name = "worker";       Fn = { Deploy-Worker } },
    @{ Name = "email-intake"; Fn = { Deploy-EmailIntake } },
    @{ Name = "backend-api";  Fn = { Deploy-BackendApi } },
    @{ Name = "dispatcher";   Fn = { Deploy-Dispatcher } },
    @{ Name = "frontend";     Fn = { Deploy-Frontend } },
    @{ Name = "admin";        Fn = { Deploy-Admin } },
    @{ Name = "mcp";          Fn = { Deploy-Mcp } },
    @{ Name = "ocr-service";  Fn = { Deploy-OcrService } }
)

try {
    if ($Service -eq "all") {
        $total = $allServices.Count
        $current = 0
        foreach ($svc in $allServices) {
            $current++
            Write-Host ""
            Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Yellow
            Write-Host "  [$current/$total] Deploying: $($svc.Name)" -ForegroundColor Yellow
            Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Yellow
            & $svc.Fn
        }
    } else {
        $target = $allServices | Where-Object { $_.Name -eq $Service }
        if ($target) { & $target.Fn } else { Write-Fail "Unknown service: $Service"; exit 1 }
    }

    $totalTime = ((Get-Date) - $script:DeployStart).ToString("mm\:ss")
    Write-Host ""
    Write-Host "╔══════════════════════════════════════════════════════════════════╗" -ForegroundColor Green
    Write-Host "║  ✓ Deploy complete! Total time: $($totalTime.PadRight(33))║" -ForegroundColor Green
    Write-Host "╚══════════════════════════════════════════════════════════════════╝" -ForegroundColor Green
}
catch {
    $totalTime = ((Get-Date) - $script:DeployStart).ToString("mm\:ss")
    $errMsg = $_.Exception.Message
    if ($errMsg.Length -gt 56) { $errMsg = $errMsg.Substring(0, 53) + "..." }
    Write-Host ""
    Write-Host "╔══════════════════════════════════════════════════════════════════╗" -ForegroundColor Red
    Write-Host "║  ✗ Deploy FAILED after $($totalTime.PadRight(40))║" -ForegroundColor Red
    Write-Host "║  Error: $($errMsg.PadRight(56))║" -ForegroundColor Red
    Write-Host "╚══════════════════════════════════════════════════════════════════╝" -ForegroundColor Red
    exit 1
}
