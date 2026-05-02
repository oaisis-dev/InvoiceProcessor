import { auth } from "@clerk/nextjs/server";
import Script from "next/script";
import { Inter } from "next/font/google";
import type { Metadata } from "next";

import { Nav } from "@/components/landing/Nav";
import { Hero } from "@/components/landing/Hero";
import { Problem } from "@/components/landing/Problem";
import { Product } from "@/components/landing/Product";
import { Objections } from "@/components/landing/Objections";
import { CustomerStory } from "@/components/landing/CustomerStory";
import { FinalCTA } from "@/components/landing/FinalCTA";
import { Footer } from "@/components/landing/Footer";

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
  title:
    "Invoice Intelligence — AP automation built by people who run restaurants.",
  description:
    "AP automation for multi-unit restaurant groups. Read every invoice. Code every line item. Export clean to your GL.",
  openGraph: {
    title:
      "Invoice Intelligence — AP automation built by people who run restaurants.",
    description:
      "AP automation for multi-unit restaurant groups. Read every invoice. Code every line item. Export clean to your GL.",
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary",
    title:
      "Invoice Intelligence — AP automation built by people who run restaurants.",
    description:
      "AP automation for multi-unit restaurant groups. Read every invoice. Code every line item. Export clean to your GL.",
  },
};

export default async function RootPage() {
  const { userId } = await auth();
  const isAuthenticated = !!userId;

  return (
    <div className={`landing-root ${interDisplay.variable} ${interBody.variable}`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebPage",
            name: "Invoice Intelligence — AP automation built by people who run restaurants.",
            description:
              "AP automation for multi-unit restaurant groups. Read every invoice. Code every line item. Export clean to your GL.",
            inLanguage: "en",
            publisher: {
              "@type": "Organization",
              name: "OAISIS",
            },
            about: {
              "@type": "SoftwareApplication",
              name: "Invoice Intelligence",
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
            },
          }),
        }}
      />

      <Script
        src="https://www.googletagmanager.com/gtag/js?id=G-TTTSYYJJQS"
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', 'G-TTTSYYJJQS');
        `}
      </Script>

      <Nav isAuthenticated={isAuthenticated} />
      <main className="bg-page">
        <Hero isAuthenticated={isAuthenticated} />
        <Problem />
        <Product />
        <Objections />
        <CustomerStory />
        <FinalCTA />
      </main>
      <Footer isAuthenticated={isAuthenticated} />
    </div>
  );
}
