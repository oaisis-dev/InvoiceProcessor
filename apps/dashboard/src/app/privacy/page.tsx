import type { Metadata } from "next";
import type { ReactNode } from "react";
import { auth } from "@clerk/nextjs/server";

import { Footer } from "@/components/landing/Footer";
import { Nav } from "@/components/landing/Nav";
import { SectionContainer } from "@/components/landing/primitives";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How OAISIS collects, uses, and safeguards your personal data.",
};

export const dynamic = "force-dynamic";

const EFFECTIVE_DATE = "10 May 2026";

type Section = { title: string; content: ReactNode };

const sections: Section[] = [
  {
    title: "1. Introduction",
    content:
      "Welcome to OAISIS. Your privacy is very important to us, and we are committed to protecting your personal information. This Privacy Policy explains how we collect, use, disclose, and safeguard your personal data in accordance with applicable United States privacy laws, including federal and state regulations. It also informs you of your rights and choices regarding your personal data.",
  },
  {
    title: "2. Important Information and Who We Are",
    content:
      "OAISIS is the data controller responsible for your personal information when you use our website and services. This Privacy Policy applies to all users located in the United States.",
  },
  {
    title: "3. The Data We Collect About You",
    content:
      "The personal data we may collect includes, but is not limited to: Identity Data (such as name and date of birth), Contact Data (such as email and phone number), Financial Data (such as payment details), Transaction Data (such as purchase history), Technical Data (such as IP address, browser type, and usage information), and Sensitive Data (such as precise geolocation, biometric data, or other categories defined under state laws, only where strictly necessary and with appropriate safeguards). We do not knowingly collect information from children under 13.",
  },
  {
    title: "4. How Is Your Personal Data Collected?",
    content:
      "We collect personal data in several ways: direct interactions (when you provide it through forms, registrations, or communications), automated technologies (through cookies, pixels, and similar technologies as you interact with our website), and third parties (such as analytics providers, payment processors, and business partners).",
  },
  {
    title: "5. How We Use Your Personal Data",
    content:
      "We use your personal data in compliance with United States privacy laws to: provide and improve our services, process transactions and deliver products, manage our relationship with you, comply with legal obligations, protect our legal rights and prevent fraud, conduct analytics and service improvements, and send marketing communications (with your consent where required). We do not use your personal data for automated decision-making or profiling that has legal or similarly significant effects.",
  },
  {
    title: "6. Cookies and Tracking Technologies",
    content:
      "We use cookies, pixels, and similar technologies to enhance your browsing experience, analyze traffic, and deliver personalized content and advertising. You can control cookies through your browser settings. We may also use third-party services (e.g., Google Analytics) that collect data to help us improve user experience.",
  },
  {
    title: "7. Data Sharing and Disclosure",
    content:
      "We do not sell your personal data. We may share your data with: service providers (cloud hosting, payment processors, IT support, analytics) under strict confidentiality obligations; legal and regulatory authorities where required by law; and business transfers in the event of a merger, acquisition, or sale of assets. Where required by law (e.g., California), you may opt out of any sharing of personal data for targeted advertising.",
  },
  {
    title: "8. Data Security",
    content:
      "We implement appropriate technical and organizational measures, consistent with U.S. industry standards, to protect your personal data against unauthorized access, disclosure, alteration, or destruction.",
  },
  {
    title: "9. Data Retention",
    content:
      "We retain your personal data only as long as necessary to fulfill the purposes outlined in this policy, comply with our legal obligations, resolve disputes, and enforce our agreements. Retention periods may vary based on state and federal law.",
  },
  {
    title: "10. Your Legal Rights",
    content: (
      <>
        <p>
          Depending on your state of residence (e.g., California under the
          CCPA/CPRA, Virginia under the VCDPA, Colorado, Connecticut, Utah,
          etc.), you may have certain rights regarding your personal
          information, which may include:
        </p>
        <ul className="mt-3 ml-6 list-disc space-y-1.5">
          <li>The right to know/access what personal data we hold about you</li>
          <li>The right to correct inaccuracies</li>
          <li>The right to request deletion of your data</li>
          <li>The right to opt out of the sale or sharing of personal data</li>
          <li>The right to limit certain uses of sensitive personal data</li>
          <li>The right to portability of your data</li>
        </ul>
        <p className="mt-3">
          To exercise these rights, please email us at{" "}
          <a
            href="mailto:hello@openoaisis.com"
            className="font-medium text-forest underline-offset-2 hover:underline"
          >
            hello@openoaisis.com
          </a>{" "}
          or submit a request via our online request form (if available). We
          may need to verify your identity before fulfilling your request.
        </p>
      </>
    ),
  },
  {
    title: "11. Do Not Track Signals",
    content:
      "Some browsers allow you to send a “Do Not Track” (DNT) signal. At this time, we do not respond to DNT signals, as there is no industry consensus on how to interpret them.",
  },
  {
    title: "12. Data Breach Notification",
    content:
      "In the unlikely event of a data breach, we will notify affected users and applicable authorities as required under U.S. federal and state laws.",
  },
  {
    title: "13. Children’s Privacy",
    content:
      "Our services are not directed to children under 13, and we do not knowingly collect personal information from children. If we learn that we have inadvertently collected information from a child under 13, we will delete it promptly. If you believe we may have collected such information, please contact us immediately.",
  },
  {
    title: "14. International Transfers",
    content:
      "If we transfer your personal data outside of the United States, we will take appropriate measures to ensure compliance with applicable laws and to safeguard your information.",
  },
  {
    title: "15. Third-Party Links",
    content:
      "Our website may include links to third-party websites, plug-ins, and applications. Clicking on those links may allow third parties to collect or share data about you. We are not responsible for the privacy practices or content of such third-party sites.",
  },
  {
    title: "16. Governing Law",
    content:
      "This Privacy Policy is governed by and construed in accordance with the laws of the State of Texas and the applicable federal laws of the United States.",
  },
  {
    title: "17. Contact Details",
    content: (
      <>
        <p>
          If you have any questions about this Privacy Policy or our practices,
          please contact us:
        </p>
        <ul className="mt-3 space-y-1.5">
          <li>
            <span className="font-medium text-ink">Email address:</span>{" "}
            <a
              href="mailto:hello@openoaisis.com"
              className="text-forest underline-offset-2 hover:underline"
            >
              hello@openoaisis.com
            </a>
          </li>
          <li>
            <span className="font-medium text-ink">Postal address:</span>{" "}
            Optimized AI Systems Integrated Solutions LLC, 316 S Seagoville Rd,
            Dallas, TX 75217
          </li>
        </ul>
      </>
    ),
  },
  {
    title: "18. Changes to the Privacy Policy",
    content:
      "We may update this Privacy Policy from time to time to reflect changes in our practices, technology, legal requirements, or other factors. When we do, we will revise the “last updated” date at the top of this page. We encourage you to review this page periodically.",
  },
];

export default async function PrivacyPolicyPage() {
  const { userId } = await auth();
  const isAuthenticated = !!userId;

  return (
    <div className="landing-root">
      <Nav isAuthenticated={isAuthenticated} />
      <main className="bg-page">
        <SectionContainer as="section" width="narrow" className="py-16 md:py-24">
          <header className="mb-10 border-b border-border-subtle pb-8">
            <h1 className="text-[36px] font-semibold tracking-tight text-ink md:text-[44px]">
              Privacy Policy
            </h1>
            <p className="mt-3 text-[14px] text-ink-muted">
              Effective: {EFFECTIVE_DATE}
            </p>
          </header>

          <div className="space-y-8 text-[15px] leading-[1.7] text-ink-secondary">
            {sections.map((section) => (
              <section key={section.title}>
                <h2 className="mb-3 text-[18px] font-semibold text-ink md:text-[20px]">
                  {section.title}
                </h2>
                <div>{section.content}</div>
              </section>
            ))}
          </div>
        </SectionContainer>
      </main>
      <Footer isAuthenticated={isAuthenticated} />
    </div>
  );
}
