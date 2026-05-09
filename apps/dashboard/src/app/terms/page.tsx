import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";

import { Footer } from "@/components/landing/Footer";
import { Nav } from "@/components/landing/Nav";
import { SectionContainer } from "@/components/landing/primitives";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The terms governing your use of OAISIS services.",
};

export const dynamic = "force-dynamic";

const EFFECTIVE_DATE = "10 May 2026";

type Section = { title: string; content: ReactNode };

const sections: Section[] = [
  {
    title: "1. Introduction",
    content:
      "Welcome to OAISIS. These Terms & Conditions (“Terms”) govern your access to and use of our website, products, and services (the “Services”). By accessing or using the Services, you agree to be bound by these Terms. If you do not agree, you must not use the Services.",
  },
  {
    title: "2. Eligibility",
    content:
      "You must be at least 18 years old and capable of entering into a binding contract to use our Services. By using our Services, you represent and warrant that you meet these requirements.",
  },
  {
    title: "3. Services Provided",
    content:
      "OAISIS provides, among other offerings, AI strategy, autonomous agent development, enterprise consulting, and chatbot development. Specific services may be subject to additional terms and conditions presented at the time of purchase or engagement.",
  },
  {
    title: "4. Account Registration and Use",
    content: (
      <>
        <p>
          To access certain features, you may need to create an account. You
          agree to:
        </p>
        <ul className="mt-3 ml-6 list-disc space-y-1.5">
          <li>Provide accurate, current, and complete information.</li>
          <li>Keep your login credentials secure.</li>
          <li>Notify us immediately of unauthorized use of your account.</li>
        </ul>
        <p className="mt-3">
          You are responsible for all activity that occurs under your account.
        </p>
      </>
    ),
  },
  {
    title: "5. Payment and Billing",
    content: (
      <>
        <p>If you purchase Services from us:</p>
        <ul className="mt-3 ml-6 list-disc space-y-1.5">
          <li>Fees and payment terms will be provided at the point of sale.</li>
          <li>All payments must be made in U.S. dollars.</li>
          <li>
            Payments are non-refundable unless required by law or otherwise
            stated in writing.
          </li>
          <li>You are responsible for any applicable taxes.</li>
          <li>
            We reserve the right to suspend or terminate Services for late or
            failed payments.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: "6. Privacy Policy",
    content: (
      <>
        Our Privacy Policy explains how we collect, use, and protect your
        personal data. It forms part of these Terms and is available{" "}
        <Link
          href="/privacy"
          className="text-forest underline-offset-2 hover:underline"
        >
          here
        </Link>
        .
      </>
    ),
  },
  {
    title: "7. User Conduct",
    content: (
      <>
        <p>
          You agree not to use the Services for any unlawful, harmful, or
          unauthorized purpose, including but not limited to:
        </p>
        <ul className="mt-3 ml-6 list-disc space-y-1.5">
          <li>Violating applicable laws or regulations.</li>
          <li>Infringing intellectual property rights.</li>
          <li>Uploading malicious code or interfering with network operations.</li>
          <li>
            Attempting to gain unauthorized access to our systems or data.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: "8. Intellectual Property",
    content:
      "All intellectual property rights in the Services and content provided by OAISIS are owned by or licensed to OAISIS. You are granted a limited, non-exclusive, non-transferable license to use the Services solely for your internal business or personal purposes. You may not reproduce, distribute, or create derivative works without our prior written consent.",
  },
  {
    title: "9. Third-Party Services",
    content:
      "The Services may include links to third-party websites or services. OAISIS is not responsible for the content, policies, or practices of such third parties. Your use of third-party services is at your own risk.",
  },
  {
    title: "10. Service Availability and Changes",
    content:
      "We may modify, suspend, or discontinue any aspect of the Services at any time without notice. While we strive to maintain reliable access, we do not guarantee uninterrupted availability.",
  },
  {
    title: "11. Termination",
    content:
      "We may suspend or terminate your access to the Services at any time, without prior notice, if you violate these Terms or engage in harmful activity. You may stop using the Services at any time. Termination does not relieve you of obligations incurred prior to termination.",
  },
  {
    title: "12. Indemnification",
    content:
      "You agree to indemnify, defend, and hold harmless OAISIS, its officers, employees, contractors, and affiliates from any claims, damages, liabilities, costs, or expenses (including reasonable legal fees) arising out of or related to your use of the Services, violation of these Terms, or infringement of any third-party rights.",
  },
  {
    title: "13. Disclaimers",
    content:
      "The Services are provided “as is” and “as available” without warranties of any kind, express or implied. We do not guarantee that the Services will be error-free, secure, or uninterrupted.",
  },
  {
    title: "14. Limitation of Liability",
    content: (
      <>
        <p>To the fullest extent permitted by law:</p>
        <ul className="mt-3 ml-6 list-disc space-y-1.5">
          <li>
            OAISIS and its affiliates will not be liable for any indirect,
            incidental, special, consequential, or punitive damages.
          </li>
          <li>
            Our total liability for any claim under these Terms shall not exceed
            the amount you paid to OAISIS for the Services in the twelve (12)
            months preceding the event giving rise to the claim.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: "15. Dispute Resolution and Arbitration",
    content:
      "Any dispute arising under these Terms shall be resolved through binding arbitration in Texas, USA under the rules of the American Arbitration Association, except that either party may bring claims in small claims court. You agree to waive class actions and proceed only on an individual basis.",
  },
  {
    title: "16. Force Majeure",
    content:
      "OAISIS will not be liable for any delay or failure in performance caused by events beyond our reasonable control, including but not limited to natural disasters, internet or power outages, labor disputes, government actions, or cyberattacks.",
  },
  {
    title: "17. Governing Law",
    content:
      "These Terms are governed by and construed in accordance with the laws of the State of Texas and applicable federal laws of the United States, without regard to conflict of law principles.",
  },
  {
    title: "18. Severability and Waiver",
    content:
      "If any provision of these Terms is found unenforceable, the remaining provisions will remain in full force. Our failure to enforce any right or provision will not constitute a waiver of such right or provision.",
  },
  {
    title: "19. Entire Agreement",
    content:
      "These Terms, along with our Privacy Policy, constitute the entire agreement between you and OAISIS and supersede all prior agreements or understandings related to the Services.",
  },
  {
    title: "20. Feedback",
    content:
      "If you provide feedback, suggestions, or ideas, you grant OAISIS a worldwide, royalty-free, perpetual, and irrevocable license to use, modify, and incorporate such feedback without restriction or compensation to you.",
  },
  {
    title: "21. Contact Us",
    content: (
      <>
        <p>If you have questions about these Terms, please contact us:</p>
        <ul className="mt-3 space-y-1.5">
          <li>
            <span className="font-medium text-ink">Email:</span>{" "}
            <a
              href="mailto:hello@openoaisis.com"
              className="text-forest underline-offset-2 hover:underline"
            >
              hello@openoaisis.com
            </a>
          </li>
          <li>
            <span className="font-medium text-ink">Postal Address:</span>{" "}
            Optimized AI Systems Integrated Solutions LLC, 316 S Seagoville Rd,
            Dallas, TX 75217
          </li>
        </ul>
      </>
    ),
  },
];

export default async function TermsOfServicePage() {
  const { userId } = await auth();
  const isAuthenticated = !!userId;

  return (
    <div className="landing-root">
      <Nav isAuthenticated={isAuthenticated} />
      <main className="bg-page">
        <SectionContainer as="section" width="narrow" className="py-16 md:py-24">
          <header className="mb-10 border-b border-border-subtle pb-8">
            <h1 className="text-[36px] font-semibold tracking-tight text-ink md:text-[44px]">
              Terms of Service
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
