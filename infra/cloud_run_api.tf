# Backend API — Cloud Run Service (Bun + Hono)
# Org-level config, normalization, recommendations, notifications, admin panel.
# Called by dashboard and admin frontends.

locals {
  api_image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.workers.repository_id}/backend-api:${local.image_tag}"

  # CORS / Clerk runtime config — environment-aware. TF is the source of truth
  # so backend-api boots correctly on first apply without depending on the
  # deploy workflow's --update-env-vars (which previously was the only path).
  backend_api_cors_origins  = var.environment == "production" ? "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com" : "https://invoice-stg.openoaisis.com,https://invoice-frontend-staging-adcjfbpuca-uc.a.run.app,http://localhost:3000"
  backend_api_clerk_parties = var.environment == "production" ? "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com" : "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com,https://invoice-stg.openoaisis.com,https://invoice-frontend-staging-adcjfbpuca-uc.a.run.app,http://localhost:3000"
  backend_api_clerk_domains = var.environment == "production" ? "clerk.openoaisis.com" : "clerk.openoaisis.com,national-man-42.clerk.accounts.dev"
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

    # 300s — matches what's running. Some org-config aggregation routes can
    # take >60s under load.
    timeout = "300s"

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

      # PORT is reserved by Cloud Run — auto-set from container's `ports` block.
      env {
        name  = "TZ"
        value = "UTC"
      }
      env {
        name  = "LOG_LEVEL"
        value = "INFO"
      }
      env {
        name  = "CORS_ORIGINS"
        value = local.backend_api_cors_origins
      }
      env {
        name  = "CLERK_DOMAIN"
        value = local.backend_api_clerk_domains
      }
      env {
        name  = "CLERK_AUTHORIZED_PARTIES"
        value = local.backend_api_clerk_parties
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
      # Env name is ADMIN_JWT_SECRET (not ADMIN_AUTH_SECRET) — that's what the
      # admin middleware reads at packages/shared/src/auth/admin-middleware.ts:35,79.
      # The Secret Manager secret itself is named admin-auth-secret.
      env {
        name = "ADMIN_JWT_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["${local.secret_prefix}admin-auth-secret"].secret_id
            version = "latest"
          }
        }
      }
    }
  }

  # Image is managed by CI (deploy-backend-api.yml) — TF should not fight it.
  lifecycle {
    ignore_changes = [template[0].containers[0].image]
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
