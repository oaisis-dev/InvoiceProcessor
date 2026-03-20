import Link from "next/link";
import { SectionReveal } from "@/components/ui/section-reveal";

interface CtaSectionProps {
  onOpenContact: () => void;
}

export function CtaSection({ onOpenContact }: CtaSectionProps) {
  return (
    <SectionReveal>
      <section id="cta" className="py-24 px-6">
        <div className="mx-auto max-w-4xl">
          <div className="landing-glass-heavy relative overflow-hidden rounded-3xl p-12 text-center sm:p-16">
            {/* Decorative orbs */}
            <div className="pointer-events-none absolute -left-20 -top-20 h-64 w-64 rounded-full bg-[var(--brand)]/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-20 -right-20 h-64 w-64 rounded-full bg-[var(--accent)]/20 blur-3xl" />

            <div className="relative">
              <h2 className="gradient-text mb-6 text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
                Ready to stop paying people to type?
              </h2>
              <p className="mx-auto mb-10 max-w-2xl text-lg text-[var(--text-secondary)]">
                Join our founding customers and start saving 10+ hours every
                month. Backed by our 10-Hour Promise -- if you don&apos;t save
                at least 10 hours in your first month, you get a full refund.
              </p>

              {/* Buttons */}
              <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
                <Link
                  href="/sign-up"
                  className="btn-brand px-8 py-3 text-base"
                >
                  Start Now - $100/month
                </Link>
                <button
                  onClick={onOpenContact}
                  className="btn-glass px-8 py-3 text-base"
                >
                  Book a Demo First
                </button>
              </div>

              {/* Trust statement */}
              <p className="mt-8 text-sm text-[var(--text-tertiary)]">
                No credit card required to book a demo. Cancel anytime, no
                questions asked.
              </p>
            </div>
          </div>
        </div>
      </section>
    </SectionReveal>
  );
}
