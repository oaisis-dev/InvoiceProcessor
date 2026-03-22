import { redirect } from "next/navigation";
import { SectionReveal } from "@/components/ui/section-reveal";
import { getCurrentUserRole } from "@/lib/queries/settings";
import { EmailAccountsClient } from "./email-accounts-client";

export default async function EmailAccountsPage() {
  const role = await getCurrentUserRole();
  if (role !== "admin" && role !== "manager") {
    redirect("/invoices");
  }

  return (
    <div className="space-y-8">
      <SectionReveal>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)] tracking-[0.07px]">
          Email Connections
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1 text-pretty">
          Connect an email inbox to automatically ingest invoice attachments
        </p>
      </SectionReveal>

      <SectionReveal delay={0.03}>
        <EmailAccountsClient role={role} />
      </SectionReveal>
    </div>
  );
}
