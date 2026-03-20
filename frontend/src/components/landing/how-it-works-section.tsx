import { SectionReveal } from "@/components/ui/section-reveal";

const steps = [
  {
    number: "01",
    title: "Upload",
    description:
      "Snap a photo with your phone or drag-and-drop a PDF. Any format works -- even blurry photos from a busy kitchen.",
    gradientClasses: "from-[#27653d]/10 to-[#27653d]/20",
    floatClass: "float-gentle",
    icon: (
      <svg
        className="h-8 w-8 text-[#27653d]"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z"
        />
      </svg>
    ),
  },
  {
    number: "02",
    title: "AI Extracts",
    description:
      "Our AI reads every line item, validates quantities and prices, catches math errors, and flags anything suspicious.",
    gradientClasses: "from-emerald-100 to-emerald-200/60",
    floatClass: "float-gentle-2",
    icon: (
      <svg
        className="h-8 w-8 text-emerald-700"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 18v-5.25m0 0a6.01 6.01 0 001.5-.189m-1.5.189a6.01 6.01 0 01-1.5-.189m3.75 7.478a12.06 12.06 0 01-4.5 0m3.75 2.383a14.406 14.406 0 01-3 0M14.25 18v-.192c0-.983.658-1.823 1.508-2.316a7.5 7.5 0 10-7.517 0c.85.493 1.509 1.333 1.509 2.316V18"
        />
      </svg>
    ),
  },
  {
    number: "03",
    title: "Export & Use",
    description:
      "Download a clean spreadsheet or sync directly to your accounting system. Your COGS data, organized and accurate.",
    gradientClasses: "from-sky-100 to-sky-200/60",
    floatClass: "float-gentle",
    icon: (
      <svg
        className="h-8 w-8 text-sky-700"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </svg>
    ),
  },
];

export function HowItWorksSection() {
  return (
    <div id="how-it-works" className="mx-auto max-w-7xl px-6 py-20">
      <SectionReveal>
        <div className="mb-12 text-center">
          <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-[#27653d]">
            How It Works
          </p>
          <h2 className="text-3xl font-bold text-gray-900 sm:text-4xl">
            Three steps. That&apos;s it.
          </h2>
        </div>
      </SectionReveal>

      <div className="grid gap-8 sm:grid-cols-3">
        {steps.map((step, index) => (
          <SectionReveal key={step.number} delay={0.03 * index}>
            <div
              className={`landing-glass-card ${step.floatClass} relative overflow-hidden rounded-2xl p-8 text-center`}
            >
              {/* Background step number */}
              <span className="pointer-events-none absolute top-4 right-4 text-7xl font-black text-gray-900/[0.03]">
                {step.number}
              </span>

              {/* Icon */}
              <div
                className={`mx-auto mb-5 inline-flex rounded-2xl bg-gradient-to-br ${step.gradientClasses} p-4`}
              >
                {step.icon}
              </div>

              <h3 className="mb-3 text-xl font-semibold text-gray-900">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-gray-600">
                {step.description}
              </p>
            </div>
          </SectionReveal>
        ))}
      </div>
    </div>
  );
}
