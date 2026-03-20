"use client";

import { useState } from "react";
import { AmbientBackground } from "./ambient-background";
import { LandingNavbar } from "./landing-navbar";
import { HeroSection } from "./hero-section";
import { PromiseSection } from "./promise-section";
import { FeaturesSection } from "./features-section";
import { HowItWorksSection } from "./how-it-works-section";
import { StatsSection } from "./stats-section";
import { FoundingCustomersSection } from "./founding-customers-section";
import { BuiltForSection } from "./built-for-section";
import { PricingSection } from "./pricing-section";
import { FaqSection } from "./faq-section";
import { CtaSection } from "./cta-section";
import { LandingFooter } from "./landing-footer";
import { ContactDialog } from "./contact-dialog";
import { LegalDialog } from "./legal-dialog";
import "@/styles/landing.css";
import type { LandingPlan } from "./types";

export type { LandingPlan };

interface LandingPageProps {
  plans: LandingPlan[];
}

export function LandingPage({ plans }: LandingPageProps) {
  const [contactOpen, setContactOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalType, setLegalType] = useState<
    "privacy" | "terms" | "accessibility"
  >("privacy");

  function openLegal(type: "privacy" | "terms" | "accessibility") {
    setLegalType(type);
    setLegalOpen(true);
  }

  return (
    <div
      className="landing-page relative min-h-screen text-gray-800"
      style={{
        fontFamily: "var(--font-outfit), system-ui, sans-serif",
      }}
    >
      <AmbientBackground />
      <LandingNavbar />

      <main>
        <HeroSection />
        <PromiseSection />
        <FeaturesSection />
        <HowItWorksSection />
        <StatsSection />
        <FoundingCustomersSection />
        <BuiltForSection />
        <PricingSection plans={plans} />
        <FaqSection />
        <CtaSection onOpenContact={() => setContactOpen(true)} />
      </main>

      <LandingFooter
        onOpenContact={() => setContactOpen(true)}
        onOpenLegal={openLegal}
      />

      <ContactDialog open={contactOpen} onOpenChange={setContactOpen} />
      <LegalDialog
        open={legalOpen}
        onOpenChange={setLegalOpen}
        type={legalType}
      />
    </div>
  );
}
