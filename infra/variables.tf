variable "project_id" {
  description = "GCP project ID"
  type        = string
  default     = "gen-lang-client-0217982473"
}

variable "region" {
  description = "GCP region for all resources"
  type        = string
  default     = "us-central1"
}

variable "environment" {
  description = "Environment name (beta, prod)"
  type        = string
  default     = "beta"
}

variable "gcs_bucket_name" {
  description = "GCS bucket for invoice PDFs"
  type        = string
  default     = "invoices_beta"
}

variable "pubsub_topic_name" {
  description = "Pub/Sub topic for invoice processing"
  type        = string
  default     = "invoice-processing-beta"
}

variable "github_repo" {
  description = "GitHub repository (owner/repo) for Workload Identity Federation"
  type        = string
  default     = ""
}

# Secrets — passed via tfvars or CLI, never committed
variable "supabase_url" {
  description = "Supabase project URL"
  type        = string
  sensitive   = true
}

variable "supabase_service_role_key" {
  description = "Supabase service role key"
  type        = string
  sensitive   = true
}

variable "gemini_api_key" {
  description = "Google Gemini API key"
  type        = string
  sensitive   = true
}

variable "email_user" {
  description = "Email address for IMAP intake"
  type        = string
  sensitive   = true
}

variable "email_pass" {
  description = "Email password / app password"
  type        = string
  sensitive   = true
}

variable "email_intake_org_id" {
  description = "Organization UUID for email intake"
  type        = string
  default     = "00000000-0000-0000-0000-000000000001"
}

# --- Frontend (Clerk + Supabase anon) ---

variable "clerk_secret_key" {
  description = "Clerk secret key for Next.js auth"
  type        = string
  sensitive   = true
}

variable "clerk_webhook_secret_prod" {
  description = "Clerk webhook signing secret (production Clerk instance)"
  type        = string
  sensitive   = true
}

variable "clerk_webhook_secret_dev" {
  description = "Clerk webhook signing secret (development Clerk instance)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "clerk_publishable_key" {
  description = "Clerk publishable key (NEXT_PUBLIC, not sensitive — embedded in client JS)"
  type        = string
}

variable "clerk_domain" {
  description = "Clerk production domain (e.g. clerk.openoaisis.com)"
  type        = string
  default     = ""
}

variable "supabase_anon_key" {
  description = "Supabase anon key (used by frontend server + client)"
  type        = string
}

# --- Stripe (billing + webhooks) ---

variable "stripe_secret_key" {
  description = "Stripe secret key"
  type        = string
  sensitive   = true
  default     = ""
}

variable "stripe_webhook_secret" {
  description = "Stripe webhook signing secret"
  type        = string
  sensitive   = true
  default     = ""
}

# --- Telegram (alerting) ---

variable "telegram_bot_token" {
  description = "Telegram bot token for ops alerting"
  type        = string
  sensitive   = true
  default     = ""
}

variable "telegram_chat_id" {
  description = "Telegram chat ID for ops alert channel"
  type        = string
  sensitive   = true
  default     = ""
}
