"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

interface LegalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: "privacy" | "terms" | "accessibility";
}

const TITLES: Record<LegalDialogProps["type"], string> = {
  privacy: "Privacy Policy",
  terms: "Terms of Service",
  accessibility: "Accessibility Statement",
};

const EFFECTIVE_DATE = "February 28, 2026";

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2 mt-6 text-base font-semibold text-[var(--text-primary)]">
      {children}
    </h3>
  );
}

function Paragraph({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-3 text-sm leading-relaxed text-[var(--text-secondary)]">
      {children}
    </p>
  );
}

function PrivacyContent() {
  return (
    <>
      <Paragraph>
        Effective Date: {EFFECTIVE_DATE}
      </Paragraph>
      <Paragraph>
        Invoice Intelligence (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) is committed to protecting
        your privacy. This Privacy Policy explains how we collect, use,
        disclose, and safeguard your information when you use our invoice
        processing platform.
      </Paragraph>

      <SectionHeading>1. Information We Collect</SectionHeading>
      <Paragraph>
        We collect information you provide directly to us, including your name,
        email address, business name, and payment information when you create an
        account. We also collect invoice data that you upload for processing,
        including vendor names, amounts, line items, and any other information
        contained in your invoices. Additionally, we automatically collect usage
        data such as your IP address, browser type, operating system, pages
        visited, and the dates and times of your visits.
      </Paragraph>

      <SectionHeading>2. How We Use Your Information</SectionHeading>
      <Paragraph>
        We use the information we collect to provide, maintain, and improve our
        invoice processing services. This includes processing and extracting
        data from your uploaded invoices, managing your account and
        subscriptions, communicating with you about service updates and
        support, analyzing usage patterns to improve our platform, and
        complying with legal obligations. We do not sell your personal
        information to third parties.
      </Paragraph>

      <SectionHeading>3. Data Security</SectionHeading>
      <Paragraph>
        We implement industry-standard security measures to protect your data.
        All data is encrypted in transit using TLS 1.3 and at rest using
        256-bit AES encryption. Your invoices are processed in isolated cloud
        environments and are never shared across customer accounts. We conduct
        regular security reviews and follow best practices for cloud
        infrastructure security.
      </Paragraph>

      <SectionHeading>4. Data Retention</SectionHeading>
      <Paragraph>
        We retain your account information and processed invoice data for as
        long as your account is active. You may request deletion of your data
        at any time. Upon account closure, we will delete your personal
        information and invoice data within 30 days, except where we are
        required by law to retain certain records. Backup copies may persist
        for up to 90 days before being automatically purged.
      </Paragraph>

      <SectionHeading>5. Third-Party Services</SectionHeading>
      <Paragraph>
        We use trusted third-party service providers to help operate our
        platform, including cloud hosting (Google Cloud Platform), payment
        processing (Stripe), authentication services, and analytics tools.
        These providers are contractually obligated to protect your data and
        may only use it to perform services on our behalf. We do not share
        your invoice data with any third parties for their own marketing or
        business purposes.
      </Paragraph>

      <SectionHeading>6. Your Rights</SectionHeading>
      <Paragraph>
        You have the right to access, correct, or delete your personal
        information at any time. You may export all of your data through your
        account settings. You can opt out of non-essential communications by
        updating your notification preferences. If you are located in the
        European Economic Area, you have additional rights under the GDPR,
        including the right to data portability and the right to lodge a
        complaint with a supervisory authority.
      </Paragraph>

      <SectionHeading>7. Changes to This Policy</SectionHeading>
      <Paragraph>
        We may update this Privacy Policy from time to time. We will notify
        you of any material changes by posting the new policy on our website
        and sending you an email notification. Your continued use of the
        platform after such changes constitutes your acceptance of the updated
        policy. We encourage you to review this policy periodically.
      </Paragraph>
    </>
  );
}

function TermsContent() {
  return (
    <>
      <Paragraph>
        Effective Date: {EFFECTIVE_DATE}
      </Paragraph>
      <Paragraph>
        These Terms of Service (&quot;Terms&quot;) govern your access to and use of the
        Invoice Intelligence platform. By accessing or using our service, you
        agree to be bound by these Terms.
      </Paragraph>

      <SectionHeading>1. Acceptance of Terms</SectionHeading>
      <Paragraph>
        By creating an account or using Invoice Intelligence, you agree to
        these Terms of Service and our Privacy Policy. If you are using the
        service on behalf of a business, you represent that you have the
        authority to bind that business to these Terms. If you do not agree to
        these Terms, you may not access or use the service.
      </Paragraph>

      <SectionHeading>2. Service Description</SectionHeading>
      <Paragraph>
        Invoice Intelligence provides AI-powered invoice processing services,
        including optical character recognition (OCR), data extraction,
        validation, and export capabilities. We strive to provide accurate
        results but do not guarantee 100% accuracy. You are responsible for
        reviewing extracted data before using it for financial decisions or
        accounting purposes. The service is provided on a subscription basis
        as described in our pricing plans.
      </Paragraph>

      <SectionHeading>3. User Responsibilities</SectionHeading>
      <Paragraph>
        You are responsible for maintaining the confidentiality of your account
        credentials and for all activities that occur under your account. You
        agree to upload only invoices and documents that you have the legal
        right to process. You must not use the service for any illegal purpose,
        attempt to reverse engineer or compromise the platform, or upload
        malicious files. You are responsible for ensuring that your use of the
        service complies with all applicable laws and regulations.
      </Paragraph>

      <SectionHeading>4. Billing and Payments</SectionHeading>
      <Paragraph>
        Subscription fees are billed monthly in advance. Founding customer
        pricing is locked for the lifetime of your subscription, provided your
        account remains in good standing. All fees are non-refundable except
        as provided under our 10-Hour Promise guarantee or as required by law.
        We may change pricing for new customers at any time but will provide
        existing customers with at least 30 days notice of any price increases
        that affect their plan.
      </Paragraph>

      <SectionHeading>5. Intellectual Property</SectionHeading>
      <Paragraph>
        You retain all rights to the invoice data you upload to the platform.
        We do not claim ownership of your data. We retain all rights to the
        Invoice Intelligence platform, including its software, algorithms,
        designs, and documentation. You may not copy, modify, distribute, or
        create derivative works based on our platform without our written
        consent. Any feedback or suggestions you provide about the service may
        be used by us without obligation to you.
      </Paragraph>

      <SectionHeading>6. Limitation of Liability</SectionHeading>
      <Paragraph>
        To the maximum extent permitted by law, Invoice Intelligence shall not
        be liable for any indirect, incidental, special, consequential, or
        punitive damages, including loss of profits, data, or business
        opportunities. Our total liability for any claim arising from these
        Terms or your use of the service shall not exceed the amount you paid
        us in the 12 months preceding the claim. This limitation applies
        regardless of the theory of liability.
      </Paragraph>

      <SectionHeading>7. Termination</SectionHeading>
      <Paragraph>
        You may cancel your subscription at any time through your account
        settings. We may suspend or terminate your account if you violate
        these Terms or if we reasonably believe your use poses a security
        risk. Upon termination, your right to use the service ceases
        immediately. We will retain your data for 30 days after termination
        to allow you to export it, after which it will be permanently deleted.
      </Paragraph>

      <SectionHeading>8. Governing Law</SectionHeading>
      <Paragraph>
        These Terms shall be governed by and construed in accordance with the
        laws of the State of Delaware, without regard to its conflict of law
        provisions. Any disputes arising from these Terms or your use of the
        service shall be resolved through binding arbitration in accordance
        with the rules of the American Arbitration Association. You agree to
        waive any right to a jury trial or to participate in a class action.
      </Paragraph>
    </>
  );
}

function AccessibilityContent() {
  return (
    <>
      <Paragraph>
        Effective Date: {EFFECTIVE_DATE}
      </Paragraph>
      <Paragraph>
        Invoice Intelligence is committed to ensuring digital accessibility
        for people with disabilities. We continually improve the user
        experience for everyone and apply the relevant accessibility standards.
      </Paragraph>

      <SectionHeading>1. Our Commitment</SectionHeading>
      <Paragraph>
        We believe that the web should be accessible to everyone, regardless
        of ability or disability. We are committed to providing an inclusive
        experience and are actively working to increase the accessibility and
        usability of our platform. Our team regularly reviews and updates our
        platform to align with best practices and accessibility guidelines.
      </Paragraph>

      <SectionHeading>2. Conformance Status</SectionHeading>
      <Paragraph>
        We aim to conform to the Web Content Accessibility Guidelines (WCAG)
        2.1 at Level AA. These guidelines explain how to make web content more
        accessible to people with a wide range of disabilities, including
        visual, auditory, physical, speech, cognitive, language, learning, and
        neurological disabilities. While we strive for full conformance, we
        acknowledge that some areas of our platform may not yet fully meet all
        WCAG 2.1 Level AA criteria.
      </Paragraph>

      <SectionHeading>3. Measures Taken</SectionHeading>
      <Paragraph>
        We have taken the following measures to ensure accessibility: using
        semantic HTML elements throughout the platform, providing text
        alternatives for non-text content, ensuring sufficient color contrast
        ratios meet WCAG AA standards, making all interactive elements
        keyboard accessible, using ARIA labels and roles where appropriate,
        supporting screen readers and other assistive technologies, and
        testing with automated accessibility tools as part of our development
        process.
      </Paragraph>

      <SectionHeading>4. Assistive Technologies</SectionHeading>
      <Paragraph>
        Our platform is designed to be compatible with the following assistive
        technologies: screen readers (including NVDA, JAWS, and VoiceOver),
        screen magnification software, speech recognition software, and
        keyboard-only navigation. We test regularly with these technologies
        to ensure a smooth experience. The platform supports browser zoom up
        to 200% without loss of content or functionality.
      </Paragraph>

      <SectionHeading>5. Known Limitations</SectionHeading>
      <Paragraph>
        While we work toward full accessibility, some content may have
        limitations. Uploaded invoice images and PDFs may not be fully
        accessible to screen readers, though all extracted data is presented
        in accessible text format. Some third-party integrations may have
        their own accessibility limitations beyond our direct control. We are
        actively working to address these limitations and improve
        accessibility across all features.
      </Paragraph>

      <SectionHeading>6. Feedback</SectionHeading>
      <Paragraph>
        We welcome your feedback on the accessibility of Invoice Intelligence.
        If you encounter any accessibility barriers or have suggestions for
        improvement, please contact us at accessibility@invoiceintelligence.com.
        We take accessibility feedback seriously and will respond to your
        inquiry within 5 business days. We are committed to making our
        platform work for everyone.
      </Paragraph>
    </>
  );
}

const CONTENT_MAP: Record<LegalDialogProps["type"], () => React.JSX.Element> = {
  privacy: PrivacyContent,
  terms: TermsContent,
  accessibility: AccessibilityContent,
};

export function LegalDialog({ open, onOpenChange, type }: LegalDialogProps) {
  const Content = CONTENT_MAP[type];
  const title = TITLES[type];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Last updated: {EFFECTIVE_DATE}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 max-h-[60vh] overflow-y-auto pr-2">
          <Content />
        </div>
      </DialogContent>
    </Dialog>
  );
}
