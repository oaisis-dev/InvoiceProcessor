/**
 * Runtime configuration for values that differ per environment.
 *
 * NEXT_PUBLIC_* vars are baked into JS at build time, so they can't differ
 * between staging and production when using image promotion (same image).
 *
 * Instead, the root layout injects these values into window.__RUNTIME_CONFIG__
 * via a <Script> tag, reading from process.env at request time (Cloud Run
 * secrets). Client-side code reads from window; server-side reads process.env.
 */

declare global {
  interface Window {
    __RUNTIME_CONFIG__?: {
      SUPABASE_URL: string;
      SUPABASE_PUBLISHABLE_KEY: string;
    };
    __APP_ENV__?: string;
  }
}

export function getSupabaseUrl(): string {
  // Server: read from process.env (Cloud Run injects secrets at runtime)
  if (typeof window === "undefined") {
    return process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  }
  // Client: read from runtime config injected by root layout
  return window.__RUNTIME_CONFIG__?.SUPABASE_URL || "";
}

export function getSupabasePublishableKey(): string {
  if (typeof window === "undefined") {
    return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  }
  return window.__RUNTIME_CONFIG__?.SUPABASE_PUBLISHABLE_KEY || "";
}
