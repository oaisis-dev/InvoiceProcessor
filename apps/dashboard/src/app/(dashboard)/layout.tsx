import { Suspense } from "react";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { DashboardHeader } from "@/components/layout/dashboard-header";
import { SearchProvider } from "@/components/search/search-provider";
import { PageTransition } from "@/components/ui/page-transition";
import { createAdminClient } from "@/lib/supabase/admin";
import { DottedGrid } from "@/components/ui/dotted-grid";
import { SubscriptionProvider } from "@/components/subscription/subscription-provider";
import { UnreadCountProvider } from "@/components/notifications/unread-count-provider";
import { UploadModalProvider } from "@/components/upload/upload-modal-context";
import { LazyUploadModal } from "@/components/upload/lazy-upload-modal";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Fast auth check — only uses Clerk session (no external API call)
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }

  // Quick DB check — is user active? (single lightweight query)
  // Wrapped in try/catch so the dashboard still renders when Supabase is unreachable.
  try {
    const supabase = createAdminClient();
    const { data: appUser } = await supabase
      .from("users")
      .select("is_active")
      .or(
        `external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`
      )
      .maybeSingle();

    if (appUser && !appUser.is_active) {
      redirect("/getting-started");
    }
  } catch {
    // Supabase unreachable — allow through since Clerk auth passed
    console.warn("[dashboard-layout] Supabase check failed, allowing authenticated user through");
  }

  return (
    <SubscriptionProvider>
      <UnreadCountProvider>
        <SearchProvider>
          <UploadModalProvider>
            <Suspense fallback={null}>
              <AppSidebar />
            </Suspense>
            <main
              className="flex min-h-svh flex-col overflow-auto transition-[margin-left] duration-200 md:ml-[var(--sidebar-offset,70px)]"
              style={{ transitionTimingFunction: "cubic-bezier(0.4,0,0.2,1)" }}
            >
              <Suspense fallback={<div className="h-[70px]" />}>
                <DashboardHeader />
              </Suspense>
              <div
                id="main-content"
                tabIndex={-1}
                data-dashboard-shell
                className="dashboard-shell relative flex-1 overflow-hidden p-4 focus:outline-none sm:p-6 lg:p-8"
              >
                <DottedGrid />
                {/* Soft warm ambient washes */}
                <div className="glass-bg-orb left-[10%] top-[15%] h-[400px] w-[400px] bg-[var(--primary)]/10" style={{ animationDelay: "0s" }} aria-hidden="true" />
                <div className="glass-bg-orb right-[10%] top-[40%] h-[350px] w-[350px] bg-[#d4a574]/8" style={{ animationDelay: "-7s" }} aria-hidden="true" />
                <div className="glass-bg-orb left-[30%] bottom-[10%] h-[300px] w-[300px] bg-[#a89078]/6" style={{ animationDelay: "-14s" }} aria-hidden="true" />
                <div className="relative z-[1]">
                  <PageTransition>{children}</PageTransition>
                </div>
              </div>
            </main>
            <LazyUploadModal />
          </UploadModalProvider>
        </SearchProvider>
      </UnreadCountProvider>
    </SubscriptionProvider>
  );
}
