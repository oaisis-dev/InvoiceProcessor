import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { DashboardHeader } from "@/components/dashboard-header";
import { PageTransition } from "@/components/ui/page-transition";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SidebarProvider>
      <AppSidebar />
      <main className="flex min-h-svh flex-1 flex-col overflow-auto">
        <DashboardHeader />
        <div
          id="main-content"
          tabIndex={-1}
          className="flex-1 bg-[var(--bg-page)] p-4 focus:outline-none sm:p-6 lg:p-8"
        >
          <PageTransition>{children}</PageTransition>
        </div>
      </main>
    </SidebarProvider>
  );
}
