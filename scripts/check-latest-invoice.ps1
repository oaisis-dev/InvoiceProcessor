# Check Latest Invoice in Supabase Database
# This script connects to Supabase to check the most recent invoice processing status

$ErrorActionPreference = "Stop"

# Load environment variables
$envPath = Join-Path $PSScriptRoot ".." "workers" ".env"
if (Test-Path $envPath) {
    Get-Content $envPath | ForEach-Object {
        if ($_ -match '^\s*([^#][^=]*)\s*=\s*(.*)$') {
            $name = $matches[1].Trim()
            $value = $matches[2].Trim()
            [Environment]::SetEnvironmentVariable($name, $value, "Process")
        }
    }
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   Latest Invoice Status Check" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Run Python script to check invoice
$scriptPath = Join-Path $PSScriptRoot ".." "workers" "scripts" "check_latest_invoice.py"

if (Test-Path $scriptPath) {
    python $scriptPath
} else {
    Write-Host "Creating inline check script..." -ForegroundColor Yellow
    
    $pythonScript = @'
"""Quick check of the latest invoice in Supabase."""
import os
from datetime import datetime
import sys

# Add parent directory to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from dotenv import load_dotenv
load_dotenv()

from src.config import get_settings
from src.repositories.base import SupabaseClientManager

s = get_settings()
db = SupabaseClientManager(s.supabase_url, s.supabase_service_role_key)

# Get latest invoices
print("\n📧 Latest Email Ingestions (last 5):")
print("-" * 80)
result = db.client.table("email_ingestions").select(
    "id, received_at, subject, from_address, status, error_message"
).order("received_at", desc=True).limit(5).execute()

for row in result.data:
    print(f"  • {row['received_at'][:19]} | {row['status']:12} | From: {row['from_address']}")
    if row.get('subject'):
        print(f"    Subject: {row['subject']}")
    if row.get('error_message'):
        print(f"    ❌ Error: {row['error_message']}")

# Get latest invoices
print("\n📄 Latest Invoices (last 5):")
print("-" * 80)
result = db.client.table("invoices").select(
    "id, created_at, status, source, progress, original_filename, vendor_name, total_amount, error_message"
).order("created_at", desc=True).limit(5).execute()

for row in result.data:
    status_emoji = {
        "uploaded": "📤",
        "queued": "⏳",
        "processing": "⚙️",
        "ready_for_review": "✅",
        "failed": "❌",
        "cancelled": "🚫"
    }.get(row['status'], "•")
    
    print(f"  {status_emoji} {row['id'][:8]}... | {row['status']:16} | {row.get('progress', 0):3}% | {row['source']}")
    print(f"     Created: {row['created_at'][:19]} | File: {row.get('original_filename', 'N/A')}")
    if row.get('vendor_name'):
        print(f"     Vendor: {row['vendor_name']} | Total: ${row.get('total_amount', 0):.2f}")
    if row.get('error_message'):
        print(f"     ❌ Error: {row['error_message']}")

# Get latest processing jobs
print("\n⚙️ Latest Processing Jobs (last 10):")
print("-" * 80)
result = db.client.table("processing_jobs").select(
    "invoice_id, stage, status, started_at, completed_at, error_message"
).order("started_at", desc=True).limit(10).execute()

for row in result.data:
    inv_id = row['invoice_id'][:8] if row['invoice_id'] else 'N/A'
    stage = row['stage']
    status = row['status']
    
    status_emoji = {"pending": "⏳", "running": "⚙️", "completed": "✅", "failed": "❌"}.get(status, "•")
    
    print(f"  {status_emoji} Invoice: {inv_id}... | {stage:15} | {status:10}")
    if row.get('error_message'):
        print(f"     ❌ Error: {row['error_message']}")

print("\n" + "=" * 80)
print("✅ Database check complete!")
print("=" * 80)
'@
    
    $tempScript = Join-Path $env:TEMP "check_invoice_temp.py"
    $pythonScript | Out-File -FilePath $tempScript -Encoding UTF8
    
    Push-Location (Join-Path $PSScriptRoot ".." "workers")
    python $tempScript
    Pop-Location
    
    Remove-Item $tempScript -ErrorAction SilentlyContinue
}
