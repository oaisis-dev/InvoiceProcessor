import { redirect } from "next/navigation";
import { getCurrentUserRole, getVendorRules } from "@/lib/queries/settings";
import { VendorRulesClient } from "./vendor-rules-client";

export default async function VendorRulesPage() {
  const role = await getCurrentUserRole();
  if (role !== "admin" && role !== "manager") {
    redirect("/invoices");
  }

  const rules = await getVendorRules();

  return <VendorRulesClient initialRules={rules} />;
}
