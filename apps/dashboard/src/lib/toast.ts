/**
 * App-scoped Sonner toast wrapper.
 *
 * Stamps toasterId: "app" on every call so toasts are routed only to the
 * app's <Toaster id="app"> in providers.tsx and are invisible to Univer's
 * internally-mounted Sonner Toasters.
 */
import type { ReactNode } from "react";
import { toast as _toast } from "sonner";
import type { ExternalToast } from "sonner";

const TOASTER_ID = "app" as const;

function withId(opts?: ExternalToast): ExternalToast {
  return { ...opts, toasterId: TOASTER_ID };
}

type Message = string | ReactNode;

export const toast = {
  success: (message: Message, opts?: ExternalToast) =>
    _toast.success(message, withId(opts)),
  error: (message: Message, opts?: ExternalToast) =>
    _toast.error(message, withId(opts)),
  info: (message: Message, opts?: ExternalToast) =>
    _toast.info(message, withId(opts)),
  warning: (message: Message, opts?: ExternalToast) =>
    _toast.warning(message, withId(opts)),
  loading: (message: Message, opts?: ExternalToast) =>
    _toast.loading(message, withId(opts)),
  message: (message: Message, opts?: ExternalToast) =>
    _toast.message(message, withId(opts)),
  // Lazy invocation (vs `.bind()` at module-load) so tests that mock `sonner`
  // with a partial shape don't crash on import — the bind would dereference
  // `dismiss`/`promise`/`custom` before the test's mock-only-wraps-success/error
  // shape is in place.
  dismiss: ((...args: Parameters<typeof _toast.dismiss>) =>
    _toast.dismiss(...args)) as typeof _toast.dismiss,
  promise: ((...args: Parameters<typeof _toast.promise>) =>
    _toast.promise(...args)) as typeof _toast.promise,
  custom: ((...args: Parameters<typeof _toast.custom>) =>
    _toast.custom(...args)) as typeof _toast.custom,
} as const;
