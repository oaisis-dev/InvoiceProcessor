import { SectionReveal } from "@/components/ui/section-reveal";

const restaurantTypes = [
  {
    emoji: "\ud83e\udd57",
    title: "Fast Casual",
    description:
      "High invoice volume, tight margins. Automate the grind so your team can focus on throughput.",
  },
  {
    emoji: "\ud83c\udf77",
    title: "Fine Dining",
    description:
      "Premium ingredients, complex invoices. Catch every overcharge on high-value orders.",
  },
  {
    emoji: "\ud83c\udfe2",
    title: "Multi-Unit",
    description:
      "Centralized invoice processing across locations. One dashboard, complete visibility.",
  },
  {
    emoji: "\u2615",
    title: "Cafes & Bakeries",
    description:
      "Small team, big invoice stack. Save hours every week without hiring more staff.",
  },
];

export function BuiltForSection() {
  return (
    <div className="mx-auto max-w-7xl px-6 py-20">
      <SectionReveal>
        <div className="mb-12 text-center">
          <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-[#27653d]">
            Who It&apos;s For
          </p>
          <h2 className="text-3xl font-bold text-gray-900 sm:text-4xl">
            Built for every kind of kitchen
          </h2>
        </div>
      </SectionReveal>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {restaurantTypes.map((type, index) => (
          <SectionReveal key={type.title} delay={0.03 * index}>
            <div className="landing-glass-card rounded-2xl p-6 text-center">
              <span className="mb-4 block text-4xl">{type.emoji}</span>
              <h3 className="mb-2 text-lg font-semibold text-gray-900">
                {type.title}
              </h3>
              <p className="text-sm leading-relaxed text-gray-600">
                {type.description}
              </p>
            </div>
          </SectionReveal>
        ))}
      </div>
    </div>
  );
}
