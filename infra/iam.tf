# Service account for Cloud Run workers
resource "google_service_account" "worker" {
  account_id   = "invoice-worker${local.sa_suffix}"
  display_name = "Invoice Processing Worker"
  description  = "Service account for Cloud Run processing worker and email intake"
}

# Worker SA permissions
resource "google_project_iam_member" "worker_storage" {
  project = var.project_id
  role    = "roles/storage.objectAdmin"
  member  = "serviceAccount:${google_service_account.worker.email}"
}

resource "google_project_iam_member" "worker_pubsub_publisher" {
  project = var.project_id
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${google_service_account.worker.email}"
}

resource "google_project_iam_member" "worker_secrets" {
  project = var.project_id
  role    = "roles/secretmanager.secretAccessor"
  member  = "serviceAccount:${google_service_account.worker.email}"
}

# Allow Pub/Sub to invoke Cloud Run (for push subscriptions)
resource "google_project_iam_member" "worker_run_invoker" {
  project = var.project_id
  role    = "roles/run.invoker"
  member  = "serviceAccount:${google_service_account.worker.email}"
}

# --- Notification Dispatcher service account ---

resource "google_service_account" "dispatcher" {
  account_id   = "notification-dispatcher${local.sa_suffix}"
  display_name = "Notification Dispatcher"
  description  = "Service account for notification dispatcher Cloud Run service"
}

resource "google_project_iam_member" "dispatcher_secrets" {
  project = var.project_id
  role    = "roles/secretmanager.secretAccessor"
  member  = "serviceAccount:${google_service_account.dispatcher.email}"
}

resource "google_service_account_iam_member" "deployer_act_as_dispatcher" {
  count              = var.github_repo != "" ? 1 : 0
  service_account_id = google_service_account.dispatcher.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.github_deployer[0].email}"
}

# --- GitHub Actions Workload Identity Federation ---

resource "google_service_account" "github_deployer" {
  count        = var.github_repo != "" ? 1 : 0
  account_id   = "github-deployer${local.sa_suffix}"
  display_name = "GitHub Actions Deployer"
  description  = "Used by GitHub Actions via Workload Identity Federation"
}

resource "google_project_iam_member" "deployer_run_admin" {
  count   = var.github_repo != "" ? 1 : 0
  project = var.project_id
  role    = "roles/run.admin"
  member  = "serviceAccount:${google_service_account.github_deployer[0].email}"
}

resource "google_project_iam_member" "deployer_ar_writer" {
  count   = var.github_repo != "" ? 1 : 0
  project = var.project_id
  role    = "roles/artifactregistry.writer"
  member  = "serviceAccount:${google_service_account.github_deployer[0].email}"
}

resource "google_service_account_iam_member" "deployer_act_as_worker" {
  count              = var.github_repo != "" ? 1 : 0
  service_account_id = google_service_account.worker.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.github_deployer[0].email}"
}

# --- Frontend service account ---

resource "google_service_account" "frontend" {
  account_id   = "invoice-frontend${local.sa_suffix}"
  display_name = "Invoice Frontend"
  description  = "Service account for Next.js frontend on Cloud Run"
}

resource "google_project_iam_member" "frontend_storage" {
  project = var.project_id
  role    = "roles/storage.objectAdmin"
  member  = "serviceAccount:${google_service_account.frontend.email}"
}

resource "google_project_iam_member" "frontend_pubsub" {
  project = var.project_id
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${google_service_account.frontend.email}"
}

resource "google_project_iam_member" "frontend_secrets" {
  project = var.project_id
  role    = "roles/secretmanager.secretAccessor"
  member  = "serviceAccount:${google_service_account.frontend.email}"
}

resource "google_service_account_iam_member" "deployer_act_as_frontend" {
  count              = var.github_repo != "" ? 1 : 0
  service_account_id = google_service_account.frontend.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.github_deployer[0].email}"
}

# --- Admin dashboard service account ---

resource "google_service_account" "admin" {
  account_id   = "invoice-admin${local.sa_suffix}"
  display_name = "Invoice Admin Dashboard"
  description  = "Service account for platform admin dashboard on Cloud Run"
}

resource "google_project_iam_member" "admin_secrets" {
  project = var.project_id
  role    = "roles/secretmanager.secretAccessor"
  member  = "serviceAccount:${google_service_account.admin.email}"
}

resource "google_service_account_iam_member" "deployer_act_as_admin" {
  count              = var.github_repo != "" ? 1 : 0
  service_account_id = google_service_account.admin.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.github_deployer[0].email}"
}

# --- Backend API service account ---

resource "google_service_account" "backend_api" {
  account_id   = "backend-api${local.sa_suffix}"
  display_name = "Backend API"
  description  = "Service account for backend API on Cloud Run"
}

resource "google_project_iam_member" "backend_api_secrets" {
  project = var.project_id
  role    = "roles/secretmanager.secretAccessor"
  member  = "serviceAccount:${google_service_account.backend_api.email}"
}

resource "google_service_account_iam_member" "deployer_act_as_backend_api" {
  count              = var.github_repo != "" ? 1 : 0
  service_account_id = google_service_account.backend_api.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.github_deployer[0].email}"
}

resource "google_iam_workload_identity_pool" "github" {
  count                     = var.github_repo != "" ? 1 : 0
  provider                  = google-beta
  workload_identity_pool_id = "github-actions${local.name_suffix}"
  display_name              = "GitHub Actions${local.name_suffix}"
  description               = "Workload Identity Pool for GitHub Actions CI/CD (${var.environment})"
}

resource "google_iam_workload_identity_pool_provider" "github" {
  count                              = var.github_repo != "" ? 1 : 0
  provider                           = google-beta
  workload_identity_pool_id          = google_iam_workload_identity_pool.github[0].workload_identity_pool_id
  workload_identity_pool_provider_id = "github${local.name_suffix}"
  display_name                       = "GitHub${local.name_suffix}"

  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.actor"      = "assertion.actor"
    "attribute.repository" = "assertion.repository"
  }

  attribute_condition = "assertion.repository == \"${var.github_repo}\""

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "github_wif" {
  count              = var.github_repo != "" ? 1 : 0
  service_account_id = google_service_account.github_deployer[0].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github[0].name}/attribute.repository/${var.github_repo}"
}

# --- Cross-environment deployer access ---
# GitHub Actions uses a single set of credentials (prod deployer SA).
# For staging, the prod deployer also needs actAs on staging SAs.

locals {
  prod_deployer_member = var.prod_deployer_email != "" ? "serviceAccount:${var.prod_deployer_email}" : ""
  needs_cross_env      = var.prod_deployer_email != "" && var.github_repo != ""
}

resource "google_service_account_iam_member" "prod_deployer_act_as_worker" {
  count              = local.needs_cross_env ? 1 : 0
  service_account_id = google_service_account.worker.name
  role               = "roles/iam.serviceAccountUser"
  member             = local.prod_deployer_member
}

resource "google_service_account_iam_member" "prod_deployer_act_as_frontend" {
  count              = local.needs_cross_env ? 1 : 0
  service_account_id = google_service_account.frontend.name
  role               = "roles/iam.serviceAccountUser"
  member             = local.prod_deployer_member
}

resource "google_service_account_iam_member" "prod_deployer_act_as_admin" {
  count              = local.needs_cross_env ? 1 : 0
  service_account_id = google_service_account.admin.name
  role               = "roles/iam.serviceAccountUser"
  member             = local.prod_deployer_member
}

resource "google_service_account_iam_member" "prod_deployer_act_as_dispatcher" {
  count              = local.needs_cross_env ? 1 : 0
  service_account_id = google_service_account.dispatcher.name
  role               = "roles/iam.serviceAccountUser"
  member             = local.prod_deployer_member
}

resource "google_service_account_iam_member" "prod_deployer_act_as_backend_api" {
  count              = local.needs_cross_env ? 1 : 0
  service_account_id = google_service_account.backend_api.name
  role               = "roles/iam.serviceAccountUser"
  member             = local.prod_deployer_member
}
