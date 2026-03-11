import { SectionReveal } from "@/components/ui/section-reveal";
import { EmailAccountsClient } from "./email-accounts-client";

export default function EmailAccountsPage() {
  return (
    <div className="space-y-8">
      <SectionReveal>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)] tracking-[0.07px]">
          Email Intake
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1 text-pretty">
          Connect an email inbox to automatically ingest invoice attachments
        </p>
      </SectionReveal>

      <SectionReveal delay={0.03}>
        <EmailAccountsClient />
      </SectionReveal>
    </div>
  );
}
