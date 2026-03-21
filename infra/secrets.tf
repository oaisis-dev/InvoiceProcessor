# Secret Manager secrets for Cloud Run env vars

locals {
  secrets = {
    "supabase-url"              = var.supabase_url
    "supabase-service-role-key" = var.supabase_service_role_key
    "gemini-api-key"            = var.gemini_api_key
    "email-user"                = var.email_user
    "email-pass"                = var.email_pass
    "clerk-secret-key"          = var.clerk_secret_key
    "clerk-webhook-secret-prod"  = var.clerk_webhook_secret_prod
    "supabase-anon-key"         = var.supabase_anon_key
    # Email OAuth
    "google-oauth-client-id"     = var.google_oauth_client_id
    "google-oauth-client-secret" = var.google_oauth_client_secret
    "email-token-encryption-key" = var.email_token_encryption_key
    # Admin Dashboard
    "admin-auth-secret"      = var.admin_auth_secret
    # Backend API — Clerk JWT verification (PEM public key)
    "clerk-jwt-secret"       = var.clerk_jwt_secret
    # Billing / Stripe
    "stripe-secret-key"      = var.stripe_secret_key
    "stripe-webhook-secret"  = var.stripe_webhook_secret
    # Notification Dispatcher / Brevo
    "brevo-api-key"          = var.brevo_api_key
    "brevo-sender-email"     = var.brevo_sender_email
    "brevo-sender-name"      = var.brevo_sender_name
  }
}

resource "google_secret_manager_secret" "secrets" {
  for_each  = local.secrets
  secret_id = each.key

  replication {
    auto {}
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "secrets" {
  for_each    = local.secrets
  secret      = google_secret_manager_secret.secrets[each.key].id
  secret_data = each.value
}
