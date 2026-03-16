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

# --- Email OAuth (Gmail API) ---

variable "google_oauth_client_id" {
  description = "Google OAuth client ID for email intake authentication"
  type        = string
  sensitive   = true
}

variable "google_oauth_client_secret" {
  description = "Google OAuth client secret for email intake authentication"
  type        = string
  sensitive   = true
}

variable "email_token_encryption_key" {
  description = "AES-256-GCM encryption key for OAuth tokens (64 hex chars)"
  type        = string
  sensitive   = true
}

variable "app_url" {
  description = "Public app URL for OAuth redirect URIs (e.g. https://openoaisis.com)"
  type        = string
  default     = "https://invoice.openoaisis.com"
}

# --- Billing / Stripe ---

variable "stripe_secret_key" {
  description = "Stripe secret key for server-side API calls"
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

variable "stripe_publishable_key" {
  description = "Stripe publishable key (NEXT_PUBLIC, embedded in client JS)"
  type        = string
  default     = ""
}

variable "payment_provider" {
  description = "Payment provider name (stripe, paddle, etc.)"
  type        = string
  default     = "stripe"
}

# --- Admin Dashboard ---

variable "google_oauth_admin_client_id" {
  description = "Google OAuth Client ID for admin dashboard login"
  type        = string
  default     = ""
}

variable "admin_auth_secret" {
  description = "JWT signing secret for admin dashboard sessions (base64, 256-bit)"
  type        = string
  sensitive   = true
  default     = ""
}

# --- Chat Agent ---

variable "chat_agent_url" {
  description = "URL of the Invoice Chat Agent Cloud Run service"
  type        = string
  default     = "https://invoice-chat-agent-beta-dxgb6mt2uq-uc.a.run.app"
}
