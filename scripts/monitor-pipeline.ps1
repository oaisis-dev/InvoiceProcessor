# Invoice Processing Pipeline Monitoring Script
# Run this to check the status of your email intake and processing workflow

param(
    [string]$ProjectId = "gen-lang-client-0217982473",
    [string]$Region = "us-central1"
)

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   Invoice Processing Pipeline Monitor" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# 1. Check Cloud Scheduler Status
Write-Host "[1/6] Checking Cloud Scheduler..." -ForegroundColor Yellow
gcloud scheduler jobs describe email-intake-trigger `
    --location=$Region `
    --project=$ProjectId `
    --format="table(state,schedule,lastAttemptTime,status.message)"

Write-Host ""

# 2. Check Email Intake Job Executions (last 10)
Write-Host "[2/6] Recent Email Intake Job Executions..." -ForegroundColor Yellow
gcloud run jobs executions list `
    --job=email-intake `
    --region=$Region `
    --project=$ProjectId `
    --limit=10 `
    --format="table(metadata.name,status.conditions[0].type,status.completionTime,status.startTime)"

Write-Host ""

# 3. Get latest Email Intake Job logs
Write-Host "[3/6] Latest Email Intake Logs (last 50 lines)..." -ForegroundColor Yellow
$latestExecution = gcloud run jobs executions list `
    --job=email-intake `
    --region=$Region `
    --project=$ProjectId `
    --limit=1 `
    --format="value(metadata.name)" 2>$null

if ($latestExecution) {
    Write-Host "Execution: $latestExecution" -ForegroundColor Gray
    gcloud logging read "resource.type=cloud_run_job AND resource.labels.job_name=email-intake AND resource.labels.location=$Region" `
        --project=$ProjectId `
        --limit=50 `
        --format="table(timestamp,severity,textPayload)" `
        --freshness=1h
} else {
    Write-Host "No executions found yet" -ForegroundColor Red
}

Write-Host ""

# 4. Check Pub/Sub Topic Messages
Write-Host "[4/6] Pub/Sub Topic Statistics..." -ForegroundColor Yellow
gcloud pubsub topics describe invoice-processing-beta `
    --project=$ProjectId `
    --format="table(name)"

# Check subscription backlog
gcloud pubsub subscriptions describe invoice-processing-beta-push `
    --project=$ProjectId `
    --format="yaml(numUndeliveredMessages,ackDeadlineSeconds,pushConfig.pushEndpoint)"

Write-Host ""

# 5. Check Processing Worker Service Status
Write-Host "[5/6] Processing Worker Service Status..." -ForegroundColor Yellow
gcloud run services describe invoice-worker `
    --region=$Region `
    --project=$ProjectId `
    --format="table(status.conditions[0].type,status.url,status.traffic[0].revisionName)"

Write-Host ""

# 6. Get Processing Worker Logs (last 50 lines)
Write-Host "[6/6] Latest Processing Worker Logs..." -ForegroundColor Yellow
gcloud logging read "resource.type=cloud_run_revision AND resource.labels.service_name=invoice-worker AND resource.labels.location=$Region" `
    --project=$ProjectId `
    --limit=50 `
    --format="table(timestamp,severity,textPayload,httpRequest.status)" `
    --freshness=1h

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   Monitoring Complete!" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "💡 TIP: To stream live logs, use:" -ForegroundColor Green
Write-Host "   gcloud logging tail 'resource.type=cloud_run_job AND resource.labels.job_name=email-intake' --format=json" -ForegroundColor Gray
Write-Host "   gcloud logging tail 'resource.type=cloud_run_revision AND resource.labels.service_name=invoice-worker' --format=json" -ForegroundColor Gray
