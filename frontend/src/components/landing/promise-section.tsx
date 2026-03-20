import { SectionReveal } from "@/components/ui/section-reveal";

export function PromiseSection() {
  return (
    <SectionReveal>
      <div className="mx-auto max-w-3xl px-6 py-16 text-center">
        <div className="landing-glass-subtle rounded-2xl p-8 sm:p-12">
          <p className="mb-4 text-sm font-semibold uppercase tracking-widest text-[#27653d]">
            The 10-Hour Promise
          </p>
          <h2 className="mb-4 text-2xl font-bold text-gray-900 sm:text-3xl">
            We guarantee you save 10+ hours in your first month.
          </h2>
          <p className="text-lg text-gray-600">
            If you don&apos;t save at least 10 hours of manual data entry in
            your first 30 days, we&apos;ll refund your payment in full. No
            questions asked. That&apos;s how confident we are.
          </p>
        </div>
      </div>
    </SectionReveal>
  );
}
