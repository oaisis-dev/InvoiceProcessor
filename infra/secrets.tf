# Secret Manager secrets for Cloud Run env vars

locals {
  secrets = {
    "supabase-url"              = var.supabase_url
    "supabase-service-role-key" = var.supabase_service_role_key
    "gemini-api-key"            = var.gemini_api_key
    "email-user"                = var.email_user
    "email-pass"                = var.email_pass
    "clerk-secret-key"          = var.clerk_secret_key
    "clerk-webhook-secret-prod" = var.clerk_webhook_secret_prod
    "clerk-webhook-secret-dev"  = var.clerk_webhook_secret_dev
    "supabase-anon-key"         = var.supabase_anon_key
    "stripe-secret-key"         = var.stripe_secret_key
    "stripe-webhook-secret"     = var.stripe_webhook_secret
    "telegram-bot-token"        = var.telegram_bot_token
    "telegram-chat-id"          = var.telegram_chat_id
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
