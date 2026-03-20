"use client";

import { useState } from "react";
import { SectionReveal } from "@/components/ui/section-reveal";

interface FaqItem {
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    question: "How long does setup take?",
    answer:
      "Under 5 minutes. Sign up, upload your first invoice, and watch the AI extract every line item in seconds. There is no software to install, no IT department needed, and no training required. If you can drag and drop a file, you can use Invoice Intelligence.",
  },
  {
    question: "What invoice formats do you support?",
    answer:
      "PDF, JPEG, and PNG files. Whether your vendors email you polished PDFs or you snap a photo of a paper invoice with your phone, our AI handles it all. We process invoices from any vendor, in any layout, with any level of quality. Handwritten? Scanned sideways? Faded thermal paper? We have seen it all and handle it all.",
  },
  {
    question: "Is my financial data secure?",
    answer:
      "Absolutely. We use 256-bit encryption for all data in transit and at rest. Your invoices are processed in isolated, secure cloud environments and are never shared with other customers. We follow industry best practices for data security and are committed to protecting your financial information. You own your data and can export or delete it at any time.",
  },
  {
    question: "Which accounting software do you integrate with?",
    answer:
      "Right now we offer XLSX exports that work with any accounting system. Direct integrations with QuickBooks and Xero are coming in Q2 2026. As a founding customer, you will get these integrations at no extra cost the moment they launch.",
  },
  {
    question: "Can I cancel anytime?",
    answer:
      "Yes, absolutely. There are no contracts, no cancellation fees, and no lock-in periods. You can cancel your subscription at any time from your account settings. If you cancel, you will retain access through the end of your current billing period. We also offer our 10-Hour Promise guarantee: if we do not save you 10 hours in your first month, you get a full refund.",
  },
];

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  function toggle(index: number) {
    setOpenIndex((prev) => (prev === index ? null : index));
  }

  return (
    <SectionReveal>
      <section id="faq" className="py-24 px-6">
        <div className="mx-auto max-w-3xl">
          {/* Section header */}
          <div className="mb-16 text-center">
            <span className="mb-4 inline-block rounded-full bg-[var(--brand)]/10 px-4 py-1.5 text-sm font-semibold text-[var(--brand)]">
              FAQ
            </span>
            <h2 className="gradient-text text-3xl font-bold tracking-tight sm:text-4xl">
              Frequently Asked Questions
            </h2>
          </div>

          {/* FAQ items */}
          <div className="space-y-4">
            {FAQ_ITEMS.map((item, index) => {
              const isOpen = openIndex === index;
              return (
                <div key={index} className="landing-glass-card overflow-hidden">
                  <button
                    onClick={() => toggle(index)}
                    className="flex w-full items-center justify-between px-6 py-5 text-left"
                    aria-expanded={isOpen}
                    aria-controls={`faq-answer-${index}`}
                  >
                    <span className="pr-4 text-base font-semibold text-[var(--text-primary)]">
                      {item.question}
                    </span>
                    <svg
                      className={`faq-chevron h-5 w-5 shrink-0 text-[var(--text-secondary)] transition-transform duration-300 ${
                        isOpen ? "rotate-180" : ""
                      }`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M19 9l-7 7-7-7"
                      />
                    </svg>
                  </button>
                  <div
                    id={`faq-answer-${index}`}
                    className={`faq-answer ${isOpen ? "open" : ""}`}
                    role="region"
                  >
                    <div className="px-6 pb-5">
                      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                        {item.answer}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </SectionReveal>
  );
}
