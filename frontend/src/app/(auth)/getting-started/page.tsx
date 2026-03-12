"use client";

import { useClerk } from "@clerk/nextjs";
import { Loader2, AlertCircle, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

const POLL_INTERVAL_MS = 1500;
const JIT_FALLBACK_MS = 5000;
const HARD_TIMEOUT_MS = 30000;

type Status = "polling" | "provisioning" | "ready" | "error";

export default function GettingStartedPage() {
  const router = useRouter();
  const { session } = useClerk();
  const [status, setStatus] = useState<Status>("polling");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const startedAt = useRef(Date.now());
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const checkStatus = useCallback(
    async (triggerProvision: boolean) => {
      try {
        const url = triggerProvision
          ? "/api/auth/status?provision=true"
          : "/api/auth/status";

        const res = await fetch(url);
        const body = await res.json();

        if (body.provisioned) {
          setStatus("ready");
          // Reload the Clerk session so the JWT picks up the new org_id
          await session?.reload();
          router.push("/invoices");
          return;
        }

        // Hard timeout check
        if (Date.now() - startedAt.current > HARD_TIMEOUT_MS) {
          setStatus("error");
          setErrorMessage(
            "Account setup is taking longer than expected. Please try again or contact support."
          );
          return;
        }

        // Schedule next poll — switch to JIT fallback after threshold
        const elapsed = Date.now() - startedAt.current;
        const useJit = elapsed >= JIT_FALLBACK_MS;

        if (useJit && status !== "provisioning") {
          setStatus("provisioning");
        }

        timerRef.current = setTimeout(
          () => checkStatus(useJit),
          POLL_INTERVAL_MS
        );
      } catch {
        setStatus("error");
        setErrorMessage(
          "Something went wrong while setting up your account. Please try again."
        );
      }
    },
    [router, session, status]
  );

  useEffect(() => {
    checkStatus(false);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // Run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRetry = () => {
    startedAt.current = Date.now();
    setStatus("polling");
    setErrorMessage(null);
    checkStatus(false);
  };

  if (status === "error") {
    return (
      <div className="flex w-[400px] flex-col items-center gap-4 rounded-xl border border-[var(--border-input)] bg-white p-8 text-center shadow-sm">
        <AlertCircle className="size-10 text-red-500" />
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          Setup Issue
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">{errorMessage}</p>
        <button
          onClick={handleRetry}
          className="inline-flex items-center gap-2 rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--primary)]/90"
        >
          <RotateCcw className="size-4" />
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="flex w-[400px] flex-col items-center gap-4 rounded-xl border border-[var(--border-input)] bg-white p-8 text-center shadow-sm">
      <Loader2 className="size-10 animate-spin text-[var(--primary)]" />
      <h2 className="text-lg font-semibold text-[var(--text-primary)]">
        Setting up your account
      </h2>
      <p className="text-sm text-[var(--text-secondary)]">
        {status === "provisioning"
          ? "Finishing setup..."
          : "This will only take a moment..."}
      </p>
    </div>
  );
}
