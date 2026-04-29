# OCR Service — Cloud Run Service (Python/FastAPI)
# Called by the invoice worker at POST /parse-and-extract
# Downloads PDFs from Supabase, parses with Unstructured/LlamaParse,
# extracts with Gemini multi-pass engine.

locals {
  ocr_image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.workers.repository_id}/ocr-service:${local.image_tag}"
}

resource "google_service_account" "ocr_service" {
  account_id   = "ocr-service${local.sa_suffix}"
  display_name = "OCR Service"
  description  = "Service account for OCR extraction service on Cloud Run"
}

resource "google_project_iam_member" "ocr_service_secrets" {
  project = var.project_id
  role    = "roles/secretmanager.secretAccessor"
  member  = "serviceAccount:${google_service_account.ocr_service.email}"
}

resource "google_cloud_run_v2_service" "ocr_service" {
  name     = "ocr-service${local.name_suffix}"
  location = var.region

  template {
    service_account = google_service_account.ocr_service.email

    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instances_worker
    }

    timeout = "900s"

    containers {
      image = local.ocr_image

      ports {
        container_port = 8080
      }

      # OCR needs more resources — Unstructured + Tesseract + PDF parsing
      resources {
        limits = {
          cpu    = "2"
          memory = "4Gi"
        }
      }

      # Non-secret env vars
      env {
        name  = "OCR_ENVIRONMENT"
        value = var.environment
      }
      env {
        name  = "OCR_REGION"
        value = var.region
      }
      # Required by apps/ocr-service/src/main.py:99-100 — Gemini Vertex client setup.
      env {
        name  = "OCR_GCP_PROJECT"
        value = var.project_id
      }
      env {
        name  = "OCR_GCP_LOCATION"
        value = var.region
      }
      env {
        name  = "OCR_LOG_LEVEL"
        value = "INFO"
      }
      env {
        name  = "OCR_MAX_PASSES"
        value = "4"
      }
      env {
        name  = "OCR_QUALITY_THRESHOLD"
        value = "70"
      }

      # Secrets from Secret Manager
      env {
        name = "OCR_SUPABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}supabase-url"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "OCR_SUPABASE_SERVICE_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}supabase-secret-key"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "OCR_SUPABASE_BUCKET_NAME"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}ocr-supabase-bucket-name"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "OCR_GEMINI_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}gemini-api-key"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "OCR_LLAMA_CLOUD_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}llama-cloud-api-key"].secret_id
            version = "latest"
          }
        }
      }
    }
  }

  # Image is managed by CI (deploy-ocr-service.yml). On first apply prod doesn't
  # have an :prod-<sha> image yet — TF will create with :staging-latest and the
  # next CI promotion replaces it.
  lifecycle {
    ignore_changes = [template[0].containers[0].image]
  }

  depends_on = [
    google_project_service.apis,
    google_secret_manager_secret_version.secrets,
  ]
}

# Allow the invoice worker SA to call the OCR service
resource "google_cloud_run_v2_service_iam_member" "worker_invokes_ocr" {
  name     = google_cloud_run_v2_service.ocr_service.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.worker.email}"
}

# TEMPORARY — see docs/tech-debt.md ("OCR service: worker-invoice client
# doesn't send Cloud Run ID tokens").
#
# Allow unauthenticated invocation while OcrServiceClient is patched to
# fetch + send Cloud Run ID tokens. Once the auth-aware client is deployed
# to prod, delete this resource and `terraform apply` to revert.
resource "google_cloud_run_v2_service_iam_member" "ocr_public_temporary" {
  name     = google_cloud_run_v2_service.ocr_service.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# Allow deployer to act as OCR service SA
resource "google_service_account_iam_member" "deployer_act_as_ocr" {
  count              = local.is_prod_ci ? 1 : 0
  service_account_id = google_service_account.ocr_service.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.github_deployer[0].email}"
}

resource "google_service_account_iam_member" "prod_deployer_act_as_ocr" {
  count              = local.is_stg_ci ? 1 : 0
  service_account_id = google_service_account.ocr_service.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${var.prod_deployer_email}"
}
