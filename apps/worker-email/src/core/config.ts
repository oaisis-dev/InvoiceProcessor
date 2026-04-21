/**
 * Configuration loaded from environment variables.
 * All email-intake worker settings are centralized here.
 */

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optionalEnv(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  /** How often to poll for new emails (ms) */
  pollIntervalMs: Number(optionalEnv("POLL_INTERVAL_MS", "60000")),

  /** GCS bucket for uploaded PDF attachments */
  gcsBucket: process.env.GCS_BUCKET ?? requireEnv("GCS_BUCKET_NAME"),

  /** GCS key prefix for uploaded files */
  gcsPrefix: optionalEnv("GCS_PREFIX", "email-intake/"),

  /** Pub/Sub topic to publish new-invoice messages to */
  pubsubTopic: requireEnv("PUBSUB_TOPIC"),

  /** GCP project ID (needed by Pub/Sub and GCS clients) */
  gcpProjectId: requireEnv("GCP_PROJECT_ID"),

  /** Gmail OAuth2 credentials */
  gmail: {
    clientId: optionalEnv("GMAIL_CLIENT_ID", ""),
    clientSecret: optionalEnv("GMAIL_CLIENT_SECRET", ""),
    redirectUri: optionalEnv("GMAIL_REDIRECT_URI", ""),
  },

  /** Outlook / Microsoft Graph credentials */
  outlook: {
    clientId: optionalEnv("OUTLOOK_CLIENT_ID", ""),
    clientSecret: optionalEnv("OUTLOOK_CLIENT_SECRET", ""),
    redirectUri: optionalEnv("OUTLOOK_REDIRECT_URI", ""),
    tokenEndpoint: optionalEnv(
      "OUTLOOK_TOKEN_ENDPOINT",
      "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    ),
  },

  /** IMAP fallback settings */
  imap: {
    host: optionalEnv("IMAP_HOST", ""),
    port: Number(optionalEnv("IMAP_PORT", "993")),
    tls: optionalEnv("IMAP_TLS", "true") === "true",
  },

  /** Maximum emails to fetch per poll cycle */
  maxEmailsPerPoll: Number(optionalEnv("MAX_EMAILS_PER_POLL", "50")),

  /** Maximum attachments to process per email */
  maxAttachmentsPerEmail: Number(
    optionalEnv("MAX_ATTACHMENTS_PER_EMAIL", "5"),
  ),

  /** Supabase connection */
  supabaseUrl: requireEnv("SUPABASE_URL"),
  supabaseSecretKey: requireEnv("SUPABASE_SECRET_KEY"),

  /** Encryption key for OAuth tokens (64 hex chars = 32 bytes) */
  emailTokenEncryptionKey: requireEnv("EMAIL_TOKEN_ENCRYPTION_KEY"),
} as const;
