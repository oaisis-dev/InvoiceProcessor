import { auth, clerkClient } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { DashboardHeader } from "@/components/dashboard-header";
import { PageTransition } from "@/components/ui/page-transition";
import { createAdminClient } from "@/lib/supabase/admin";
import { ChatWidget } from "@/components/chat/chat-widget";
import { DottedGrid } from "@/components/ui/dotted-grid";
import { SubscriptionProvider } from "@/components/subscription/subscription-provider";
import { UnreadCountProvider } from "@/components/unread-count-provider";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { userId } = await auth();

  if (!userId) {
    redirect("/sign-in");
  }

  const supabase = createAdminClient();
  const { data: appUser, error } = await supabase
    .from("users")
    .select("id, org_id, is_active")
    .or(
      `external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`
    )
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load dashboard access state: ${error.message}`);
  }

  if (!appUser?.is_active) {
    redirect("/getting-started");
  }

  const clerk = await clerkClient();
  const clerkUser = await clerk.users.getUser(userId);
  const activeOrgId = typeof clerkUser.publicMetadata?.org_id === "string"
    ? clerkUser.publicMetadata.org_id
    : null;

  if (activeOrgId !== appUser.org_id) {
    redirect("/getting-started");
  }

  return (
    <SubscriptionProvider>
      <SidebarProvider>
        <UnreadCountProvider>
          <AppSidebar />
          <main className="flex min-h-svh flex-1 flex-col overflow-auto">
            <DashboardHeader />
            <div
              id="main-content"
              tabIndex={-1}
              className="relative flex-1 overflow-hidden bg-gradient-to-br from-[#e8f0eb] via-[#f0f4f1] to-[#e6eef0] p-4 focus:outline-none sm:p-6 lg:p-8"
            >
              <DottedGrid />
              {/* Liquid glass ambient orbs */}
              <div className="glass-bg-orb left-[10%] top-[15%] h-[400px] w-[400px] bg-[var(--primary)]/15" style={{ animationDelay: "0s" }} aria-hidden="true" />
              <div className="glass-bg-orb right-[10%] top-[40%] h-[350px] w-[350px] bg-[#3bb574]/12" style={{ animationDelay: "-7s" }} aria-hidden="true" />
              <div className="glass-bg-orb left-[30%] bottom-[10%] h-[300px] w-[300px] bg-[#6b7c73]/10" style={{ animationDelay: "-14s" }} aria-hidden="true" />
              <div className="relative z-[1]">
                <PageTransition>{children}</PageTransition>
              </div>
            </div>
          </main>
          <ChatWidget />
        </UnreadCountProvider>
      </SidebarProvider>
    </SubscriptionProvider>
  );
}
