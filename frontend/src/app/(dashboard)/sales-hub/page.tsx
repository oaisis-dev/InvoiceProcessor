import {
  getSalesOverview,
  getProspects,
  getContentDrafts,
} from "@/lib/queries/sales";
import { SalesHubClient } from "@/components/sales-hub-client";
import { SectionReveal } from "@/components/ui/section-reveal";

export default async function SalesHubPage() {
  const [overview, prospects, contentDrafts] = await Promise.all([
    getSalesOverview(),
    getProspects(),
    getContentDrafts(),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <SectionReveal>
        <h1 className="text-[24px] font-semibold leading-[32px] tracking-[0.07px] text-text-primary">
          Sales Hub
        </h1>
        <p className="mt-1 text-[14px] leading-[20px] tracking-[-0.15px] text-text-secondary text-pretty">
          Content, leads, emails, and pipeline — all in one place
        </p>
      </SectionReveal>

      <SectionReveal delay={0.03}>
        <SalesHubClient
          overview={overview}
          prospects={prospects}
          contentDrafts={contentDrafts}
        />
      </SectionReveal>
    </div>
  );
}
