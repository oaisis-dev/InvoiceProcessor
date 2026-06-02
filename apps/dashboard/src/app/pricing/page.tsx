import { auth } from "@clerk/nextjs/server";
import { Inter } from "next/font/google";
import type { Metadata } from "next";

import { Nav } from "@/components/landing/Nav";
import { Footer } from "@/components/landing/Footer";
import { PricingHero } from "@/components/pricing/PricingHero";
import { PricingTable } from "@/components/pricing/PricingTable";
import { PricingFAQ } from "@/components/pricing/PricingFAQ";

export const dynamic = "force-dynamic";

const interDisplay = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const interBody = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Pricing — Invoice Intelligence",
  description:
    "Simple, transparent pricing for restaurant operators. Start free with 10 invoices a month.",
};

export default async function PricingPage() {
  const { userId } = await auth();
  const isAuthenticated = !!userId;

  return (
    <div className={`landing-root ${interDisplay.variable} ${interBody.variable}`}>
      <Nav isAuthenticated={isAuthenticated} />
      <main className="bg-page">
        <PricingHero />
        <PricingTable />
        <PricingFAQ />
      </main>
      <Footer isAuthenticated={isAuthenticated} />
    </div>
  );
}
