"use client";

import Link from "next/link";
import { SectionReveal } from "@/components/ui/section-reveal";

import type { LandingPlan } from "./types";

interface PricingSectionProps {
  plans: LandingPlan[];
}

function formatDollars(cents: number): string {
  const dollars = Math.round(cents) / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

const VALUE_STACK = [
  { label: "AP labor saved", value: "$2,000/mo" },
  { label: "Invoice errors caught", value: "$200/mo" },
  { label: "Late fees avoided", value: "$150/mo" },
  { label: "Audit-ready exports", value: "$100/mo" },
];

const EXTRA_FEATURES = [
  "Direct access to our team",
  "No setup fee - No contract",
];

export function PricingSection({ plans }: PricingSectionProps) {
  const plan = plans[0];
  const planName = plan?.display_name || "Invoice Intelligence";
  const priceDisplay = plan ? formatDollars(plan.price_cents) : "$100";
  const planId = plan?.id || "founding";
  const planFeatures = plan?.features || [];

  return (
    <SectionReveal>
      <section id="pricing" className="py-24 px-6">
        <div className="mx-auto max-w-7xl">
          {/* Section header */}
          <div className="mb-16 text-center">
            <span className="mb-4 inline-block rounded-full bg-[var(--brand)]/10 px-4 py-1.5 text-sm font-semibold text-[var(--brand)]">
              Founding Customer Pricing
            </span>
            <h2 className="gradient-text text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
              One plan. One price. Locked for life.
            </h2>
          </div>

          {/* Three-column layout */}
          <div className="grid gap-8 lg:grid-cols-3">
            {/* Column 1: Value Stack */}
            <div className="landing-glass-card flex flex-col justify-center p-8">
              <h3 className="mb-6 text-xl font-bold text-[var(--text-primary)]">
                What You&apos;re Getting
              </h3>
              <div className="space-y-4">
                {VALUE_STACK.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between border-b border-gray-200 pb-3"
                  >
                    <span className="text-sm text-[var(--text-secondary)]">
                      {item.label}
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-6 rounded-xl bg-[var(--brand)]/10 p-4 text-center">
                <p className="text-sm text-[var(--text-secondary)]">
                  Total value
                </p>
                <p className="text-2xl font-bold text-[var(--brand)]">
                  $1,870 - 2,200+/mo
                </p>
              </div>
            </div>

            {/* Column 2: Founding Customer Card (Hero) */}
            <div className="landing-glass-card relative overflow-hidden rounded-2xl border-2 border-[var(--brand)]/40 p-8 shadow-lg shadow-[var(--brand)]/10">
              {/* Gradient border glow */}
              <div className="pointer-events-none absolute inset-0 rounded-2xl bg-gradient-to-b from-[var(--brand)]/10 to-transparent" />

              <div className="relative">
                {/* Badge */}
                <span className="mb-4 inline-block rounded-full bg-[var(--brand)] px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
                  Founding Customer
                </span>

                {/* Plan name */}
                <h3 className="mb-2 text-2xl font-bold text-[var(--text-primary)]">
                  {planName}
                </h3>

                {/* Price */}
                <div className="mb-2 flex items-baseline gap-1">
                  <span className="text-5xl font-extrabold text-[var(--text-primary)]">
                    {priceDisplay}
                  </span>
                  <span className="text-[var(--text-secondary)]">/month</span>
                </div>

                {/* Spots remaining */}
                <p className="mb-6 text-sm font-medium text-[var(--brand)]">
                  17 spots remaining
                </p>

                {/* CTA */}
                <Link
                  href={`/sign-up?plan=${planId}`}
                  className="btn-brand mb-3 block w-full text-center"
                >
                  Get Started
                </Link>

                {/* Secondary CTA */}
                <a
                  href="#cta"
                  className="block text-center text-sm font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--brand)]"
                >
                  Book a Demo First
                </a>

                {/* Features */}
                <ul className="mt-8 space-y-3">
                  {planFeatures.map((feature) => (
                    <li key={feature} className="flex items-start gap-3">
                      <svg
                        className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand)]"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                      <span className="text-sm text-[var(--text-secondary)]">
                        {feature}
                      </span>
                    </li>
                  ))}
                  {EXTRA_FEATURES.map((feature) => (
                    <li key={feature} className="flex items-start gap-3">
                      <svg
                        className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand)]"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                      <span className="text-sm text-[var(--text-secondary)]">
                        {feature}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Column 3: 10-Hour Promise */}
            <div className="landing-glass-subtle flex flex-col justify-center p-8">
              <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--brand)]/10">
                <svg
                  className="h-7 w-7 text-[var(--brand)]"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                  />
                </svg>
              </div>
              <h3 className="mb-3 text-xl font-bold text-[var(--text-primary)]">
                The 10-Hour Promise
              </h3>
              <p className="mb-4 text-[var(--text-secondary)]">
                If Invoice Intelligence doesn&apos;t save you at least 10 hours
                in your first month, we&apos;ll refund every penny.
              </p>
              <p className="mb-4 text-[var(--text-secondary)]">
                No questions asked. No hoops to jump through. Just send us one
                email and your refund is processed within 48 hours.
              </p>
              <p className="text-sm font-medium text-[var(--brand)]">
                That&apos;s how confident we are.
              </p>
            </div>
          </div>
        </div>
      </section>
    </SectionReveal>
  );
}
