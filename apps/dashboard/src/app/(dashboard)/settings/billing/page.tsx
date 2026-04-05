import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/queries/settings";
import { BillingClient } from "./billing-client";

export default async function BillingSettingsPage() {
  const role = await getCurrentUserRole();
  if (role !== "admin") {
    redirect("/settings/data-model");
  }

  return <BillingClient />;
}
