import { getVendorRules } from "@/lib/queries/settings";
import { VendorRulesClient } from "./vendor-rules-client";

export default async function VendorRulesPage() {
  const rules = await getVendorRules();

  return <VendorRulesClient initialRules={rules} />;
}
