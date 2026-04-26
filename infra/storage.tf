# GCS bucket for invoice PDFs (uploads from frontend, attachments from email-intake,
# downloads by the worker for OCR). Bucket name is environment-aware via var.gcs_bucket_name.
#
# IAM is granted at the project level via google_project_iam_member.{worker,frontend}_storage
# in iam.tf — no per-bucket bindings needed.
#
# IMPORTANT for staging: gs://invoice-intel-staging already exists outside Terraform.
# Before the next staging apply, import it once:
#   terraform import google_storage_bucket.invoices invoice-intel-staging
# Production starts fresh — TF creates gs://invoice-intel-prod from scratch.

resource "google_storage_bucket" "invoices" {
  name                        = var.gcs_bucket_name
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true

  # Block public reads — all access goes through service account credentials.
  public_access_prevention = "enforced"

  # Versioning off — invoice PDFs are write-once, no need for object history.
  versioning {
    enabled = false
  }

  depends_on = [google_project_service.apis]
}
