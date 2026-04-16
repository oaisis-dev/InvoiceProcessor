# Backend API — Cloud Run Service (Bun + Hono)
# Org-level config, normalization, recommendations, notifications, admin panel.
# Called by dashboard and admin frontends.

locals {
  api_image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.workers.repository_id}/backend-api:${local.image_tag}"
}

resource "google_cloud_run_v2_service" "backend_api" {
  name     = "backend-api${local.name_suffix}"
  location = var.region

  template {
    service_account = google_service_account.backend_api.email

    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instances_default
    }

    timeout = "60s"

    containers {
      image = local.api_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }

      # Non-secret env vars (CORS_ORIGINS, CLERK_DOMAIN, CLERK_AUTHORIZED_PARTIES
      # are set at deploy time via gcloud --update-env-vars in deploy.sh)
      env {
        name  = "PORT"
        value = "8080"
      }
      env {
        name  = "TZ"
        value = "UTC"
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
        name = "SUPABASE_SECRET_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}supabase-secret-key"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "CLERK_JWT_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}clerk-jwt-secret"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "ADMIN_AUTH_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}admin-auth-secret"].secret_id
            version = "latest"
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

# Allow unauthenticated access (auth handled at app layer via Clerk/admin JWT)
resource "google_cloud_run_v2_service_iam_member" "backend_api_public" {
  name     = google_cloud_run_v2_service.backend_api.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}
