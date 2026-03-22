# Email Intake — Cloud Run Job
# Runs on cron schedule, polls IMAP for invoice emails

locals {
  intake_image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.workers.repository_id}/email-intake:${local.image_tag}"
}

resource "google_cloud_run_v2_job" "email_intake" {
  name     = "email-intake${local.name_suffix}"
  location = var.region

  template {
    template {
      service_account = google_service_account.worker.email
      timeout         = "300s"

      containers {
        image = local.intake_image

        resources {
          limits = {
            cpu    = "1"
            memory = "1Gi"
          }
        }

        # Non-secret env vars
        env {
          name  = "GCP_PROJECT_ID"
          value = var.project_id
        }
        env {
          name  = "GCS_BUCKET_NAME"
          value = var.gcs_bucket_name
        }
        env {
          name  = "PUBSUB_TOPIC"
          value = var.pubsub_topic_name
        }
        env {
          name  = "EMAIL_INTAKE_ORG_ID"
          value = var.email_intake_org_id
        }
        env {
          name  = "EMAIL_SUBJECT_FILTER"
          value = "Invoice Upload"
        }
        env {
          name  = "EMAIL_LOOKBACK_DAYS"
          value = "3"
        }
        env {
          name  = "LOG_LEVEL"
          value = "INFO"
        }

        # Secrets from Secret Manager
        env {
          name = "SUPABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["${local.secret_prefix}supabase-url"].secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "SUPABASE_SERVICE_ROLE_KEY"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["${local.secret_prefix}supabase-service-role-key"].secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "GEMINI_API_KEY"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["${local.secret_prefix}gemini-api-key"].secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "EMAIL_USER"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["${local.secret_prefix}email-user"].secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "EMAIL_PASS"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["${local.secret_prefix}email-pass"].secret_id
              version = "latest"
            }
          }
        }

        # Email OAuth — secrets for DB-driven multi-account intake
        env {
          name = "GOOGLE_OAUTH_CLIENT_ID"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["${local.secret_prefix}google-oauth-client-id"].secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "GOOGLE_OAUTH_CLIENT_SECRET"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["${local.secret_prefix}google-oauth-client-secret"].secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "EMAIL_TOKEN_ENCRYPTION_KEY"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["${local.secret_prefix}email-token-encryption-key"].secret_id
              version = "latest"
            }
          }
        }
      }
    }
  }

  depends_on = [
    google_project_service.apis,
    google_secret_manager_secret_version.secrets,
  ]
}
