import { SectionReveal } from "@/components/ui/section-reveal";

const stats = [
  { value: "$2,000", label: "AP Labor Saved/Mo" },
  { value: "$200", label: "Errors Caught/Mo" },
  { value: "$150", label: "Late Fees Avoided" },
  { value: "< 60s", label: "Per Invoice" },
];

export function StatsSection() {
  return (
    <SectionReveal>
      <div className="mx-auto max-w-5xl px-6 py-20">
        <div className="landing-glass-dark shine relative overflow-hidden rounded-2xl p-8 sm:p-12">
          {/* Decorative orbs */}
          <div className="pointer-events-none absolute -top-20 -left-20 h-60 w-60 rounded-full bg-[#27653d]/10 blur-3xl" />
          <div className="pointer-events-none absolute -right-20 -bottom-20 h-60 w-60 rounded-full bg-emerald-500/10 blur-3xl" />

          <div className="relative z-10">
            <h2 className="mb-10 text-center text-2xl font-bold text-white sm:text-3xl">
              The numbers speak for themselves
            </h2>

            <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
              {stats.map((stat) => (
                <div key={stat.label} className="text-center">
                  <p className="stat-glow mb-2 text-3xl font-bold text-[#27653d] sm:text-4xl">
                    {stat.value}
                  </p>
                  <p className="text-sm text-white/50">{stat.label}</p>
                </div>
              ))}
            </div>

            <p className="mt-10 text-center text-lg font-medium text-white/70">
              All of this for{" "}
              <span className="font-bold text-white">$100/month</span> -- a{" "}
              <span className="font-bold text-[#27653d]">19x return</span>
            </p>
          </div>
        </div>
      </div>
    </SectionReveal>
  );
}
