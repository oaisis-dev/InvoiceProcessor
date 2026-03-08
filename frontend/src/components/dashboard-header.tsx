"use client";

import { usePathname } from "next/navigation";
import { AppHeader } from "@/components/app-header";

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Dashboard", subtitle: "Welcome back! Here's your overview" },
  "/invoices": { title: "Invoices", subtitle: "View and manage all invoices" },
  "/upload": { title: "Upload", subtitle: "Upload new invoices for processing" },
  "/history": { title: "History", subtitle: "View processing history and logs" },
  "/sales-hub": { title: "Sales Hub", subtitle: "Content, leads, emails, and pipeline" },
  "/settings": { title: "Settings", subtitle: "Configure your preferences" },
  "/settings/vendor-rules": { title: "Vendor Rules", subtitle: "Configure vendor-specific extraction rules" },
  "/settings/notifications": { title: "Notifications", subtitle: "Manage notification preferences" },
  "/settings/security": { title: "Security", subtitle: "Security and access settings" },
};

export function DashboardHeader() {
  const pathname = usePathname();

  const meta = PAGE_META[pathname] ?? {
    title: "Invoice Intelligence",
    subtitle: "",
  };

  return <AppHeader title={meta.title} subtitle={meta.subtitle} />;
}
