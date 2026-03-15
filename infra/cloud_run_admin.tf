# Admin Dashboard — Cloud Run Service
# Internal platform admin UI. IAM-restricted (no public access).

locals {
  admin_image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.workers.repository_id}/invoice-admin:latest"
}

resource "google_cloud_run_v2_service" "admin" {
  name     = "invoice-admin"
  location = var.region

  template {
    service_account = google_service_account.admin.email

    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }

    timeout = "60s"

    containers {
      image = local.admin_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }

      # Non-secret env vars
      env {
        name  = "NODE_ENV"
        value = "production"
      }
      env {
        name  = "HOSTNAME"
        value = "0.0.0.0"
      }
      env {
        name  = "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"
        value = var.clerk_publishable_key
      }
      env {
        name  = "NEXT_PUBLIC_CLERK_DOMAIN"
        value = var.clerk_domain
      }

      # Secrets from Secret Manager
      env {
        name = "CLERK_SECRET_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["clerk-secret-key"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "SUPABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["supabase-url"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "SUPABASE_SERVICE_ROLE_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["supabase-service-role-key"].secret_id
            version = "latest"
          }
        }
      }
    }
  }

  depends_on = [
    google_project_service.apis,
    google_secret_manager_secret_version.secrets,
    google_project_iam_member.admin_secrets,
  ]
}

# IAM-restricted access — only specified members can invoke
resource "google_cloud_run_v2_service_iam_member" "admin_invoker" {
  name     = google_cloud_run_v2_service.admin.name
  location = var.region
  role     = "roles/run.invoker"
  member   = var.admin_invoker_member
}
