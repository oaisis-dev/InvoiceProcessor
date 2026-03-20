import { SectionReveal } from "@/components/ui/section-reveal";

const cards = [
  {
    title: "Want to be one of 20?",
    description:
      "We're hand-picking our first 20 founding customers. You'll get white-glove onboarding, direct access to the founders, and input on the roadmap. Your feedback shapes the product.",
    linkText: "Apply for Early Access",
    linkHref: "/sign-up",
  },
  {
    title: "Free Invoice Error Audit",
    description:
      "Send us 5 invoices. We'll process them for free and show you exactly what errors and overcharges we find. No commitment, no credit card. Just proof that it works.",
    linkText: "Get Your Free Audit",
    linkHref: "#cta",
  },
  {
    title: "No Risk, No Commitment",
    description:
      "Month-to-month pricing. Cancel anytime with one click. Plus our 10-Hour Promise guarantees results or your money back. We earn your business every month.",
    linkText: "See Pricing",
    linkHref: "#cta",
  },
];

export function FoundingCustomersSection() {
  return (
    <div id="early-access" className="mx-auto max-w-7xl px-6 py-20">
      <SectionReveal>
        <div className="mb-12 text-center">
          <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-[#27653d]">
            Early Access
          </p>
          <h2 className="text-3xl font-bold text-gray-900 sm:text-4xl">
            Join our founding customers
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-gray-600">
            Be among the first restaurants to eliminate invoice headaches
            forever.
          </p>
        </div>
      </SectionReveal>

      <div className="grid gap-6 sm:grid-cols-3">
        {cards.map((card, index) => (
          <SectionReveal key={card.title} delay={0.03 * index}>
            <div className="landing-glass-card flex flex-col rounded-2xl p-6">
              <h3 className="mb-3 text-lg font-semibold text-gray-900">
                {card.title}
              </h3>
              <p className="mb-6 flex-1 text-sm leading-relaxed text-gray-600">
                {card.description}
              </p>
              <a
                href={card.linkHref}
                className="text-sm font-semibold text-[#27653d] transition-colors hover:text-[#35875a]"
              >
                {card.linkText} &rarr;
              </a>
            </div>
          </SectionReveal>
        ))}
      </div>
    </div>
  );
}
