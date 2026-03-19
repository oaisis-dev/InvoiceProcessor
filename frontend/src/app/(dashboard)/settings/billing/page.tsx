import { redirect } from "next/navigation";
import { SectionReveal } from "@/components/ui/section-reveal";
import { getCurrentUserRole } from "@/lib/queries/settings";
import { BillingClient } from "./billing-client";

export default async function BillingSettingsPage() {
  const role = await getCurrentUserRole();
  if (role !== "admin") {
    redirect("/settings/vendor-rules");
  }

  return (
    <div className="space-y-8">
      <SectionReveal>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)] tracking-[0.07px]">
          Billing
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1 text-pretty">
          Manage your subscription, view usage, and update payment details
        </p>
      </SectionReveal>

      <SectionReveal delay={0.03}>
        <BillingClient />
      </SectionReveal>
    </div>
  );
}
