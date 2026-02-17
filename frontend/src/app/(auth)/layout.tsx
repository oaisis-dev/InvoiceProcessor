"use client";

import { PageTransition } from "@/components/ui/page-transition";
import { LucideTableProperties } from "lucide-react";
import { useEffect } from "react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  useEffect(() => {
    document.title = "Invoice Intelligence";
  }, []);

  return (
    <main
      id="main-content"
      data-testid="auth-layout"
      className="relative flex min-h-svh items-center justify-center overflow-hidden bg-[var(--bg-page)]"
    >
      {/* Top-left atmosphere circle */}
      <div
        data-testid="atmosphere-top-left"
        aria-hidden="true"
        className="absolute left-[51px] top-[51px] size-[345px] rounded-full bg-[var(--primary-05)] opacity-49 blur-[64px]"
      />
      {/* Bottom-right atmosphere circle */}
      <div
        data-testid="atmosphere-bottom-right"
        aria-hidden="true"
        className="absolute bottom-[56px] right-[56px] size-[432px] rounded-full bg-[var(--primary-05)] opacity-46 blur-[64px]"
      />
      {/* Centered content */}
      <div className="relative z-10 flex flex-col items-center gap-6">
        {/* App Logo/Branding */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary)] shadow-lg shadow-[var(--primary)]/20">
            <LucideTableProperties className="h-5 w-5 text-white" />
          </div>
          <span className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Invoice{" "}
            <span className="text-[var(--primary)]">Intelligence</span>
          </span>
        </div>

        <PageTransition>{children}</PageTransition>
      </div>
    </main>
  );
}
