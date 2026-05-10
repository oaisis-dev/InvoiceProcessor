"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Link as LinkIcon } from "lucide-react";

import { Footer } from "@/components/landing/Footer";
import { Nav } from "@/components/landing/Nav";
import { SectionContainer } from "@/components/landing/primitives";
import { useMountEffect } from "@/hooks/use-mount-effect";

export type LegalSection = {
  /** Stable slug used for the in-page anchor. */
  id: string;
  /** Heading text including the leading number, e.g. "1. Introduction". */
  title: string;
  content: ReactNode;
};

export type LegalPageProps = {
  title: string;
  /** Human-readable effective date, e.g. "10 May 2026". */
  effectiveDate: string;
  sections: LegalSection[];
  /** A pointer to the sibling legal page ("See also: Terms" / "See also: Privacy"). */
  seeAlso?: { label: string; href: string };
  isAuthenticated: boolean;
};

/**
 * Shared layout for long-form legal pages (Privacy, Terms).
 *
 * Layout: two-column on `lg+` — a sticky TOC on the right, prose on the left.
 * On smaller screens the TOC collapses into a `<details>` element above the
 * prose so the page still scans on mobile.
 *
 * The prose column is constrained to ~70ch (`max-w-[680px]`) for comfortable
 * reading; section anchors include `scroll-margin-top` so jumps land below the
 * sticky `<Nav>`.
 */
export function LegalPage({
  title,
  effectiveDate,
  sections,
  seeAlso,
  isAuthenticated,
}: LegalPageProps) {
  const [activeId, setActiveId] = useState<string | null>(null);

  useMountEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const targets = sections
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => el !== null);
    if (targets.length === 0) return;

    // Section is "active" once its top crosses ~20% from the viewport top
    // and is still above the bottom 70% — gives natural section-by-section
    // progression as the user scrolls.
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: "-20% 0px -70% 0px", threshold: 0 }
    );
    for (const el of targets) observer.observe(el);
    return () => observer.disconnect();
  });

  return (
    <div className="landing-root legal-page">
      <Nav isAuthenticated={isAuthenticated} />
      <main id="top" className="bg-page">
        <SectionContainer
          as="section"
          width="default"
          className="py-12 md:py-20"
        >
          <header className="mb-10 border-b border-border-subtle pb-8 md:mb-12">
            <p className="mb-3 text-[13px] font-medium uppercase tracking-[0.08em] text-ink-muted">
              <Link
                href="/"
                className="text-ink-muted underline-offset-2 hover:text-forest hover:underline"
              >
                Home
              </Link>
              <span className="mx-2 text-ink-light-muted" aria-hidden>
                /
              </span>
              <span>Legal</span>
            </p>
            <h1 className="text-[36px] font-semibold tracking-tight text-ink md:text-[44px]">
              {title}
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] text-ink-muted">
              <span>
                <span className="text-ink-secondary">Last updated:</span>{" "}
                <span className="font-medium text-ink">{effectiveDate}</span>
              </span>
              {seeAlso ? (
                <>
                  <span className="text-ink-light-muted" aria-hidden>
                    •
                  </span>
                  <span>
                    See also:{" "}
                    <Link
                      href={seeAlso.href}
                      className="font-medium text-forest underline-offset-2 hover:underline"
                    >
                      {seeAlso.label}
                    </Link>
                  </span>
                </>
              ) : null}
            </div>
          </header>

          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_240px] lg:gap-14">
            <div className="order-2 lg:order-1">
              {/* Mobile / tablet: collapsible TOC. */}
              <details className="group mb-8 rounded-[12px] border border-border-subtle bg-surface/70 p-4 lg:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between text-[14px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                  <span>Jump to section</span>
                  <span
                    aria-hidden
                    className="text-ink-muted transition-transform group-open:rotate-180"
                  >
                    ▾
                  </span>
                </summary>
                <ol className="mt-3 space-y-1.5 text-[14px]">
                  {sections.map((s) => {
                    const isActive = s.id === activeId;
                    return (
                      <li key={s.id}>
                        <a
                          href={`#${s.id}`}
                          aria-current={isActive ? "location" : undefined}
                          className={`block rounded-[6px] px-2 py-1 transition-colors hover:bg-mist hover:text-forest ${
                            isActive
                              ? "bg-mist font-medium text-forest"
                              : "text-ink-secondary"
                          }`}
                        >
                          {s.title}
                        </a>
                      </li>
                    );
                  })}
                </ol>
              </details>

              <article className="max-w-[680px] space-y-10 text-[15px] leading-[1.7] text-ink-secondary">
                {sections.map((section) => (
                  <section
                    key={section.id}
                    id={section.id}
                    className="scroll-mt-24"
                  >
                    <h2 className="group mb-3 flex items-baseline gap-2 text-[18px] font-semibold text-ink md:text-[20px]">
                      <span>{section.title}</span>
                      <a
                        href={`#${section.id}`}
                        aria-label={`Direct link to ${section.title}`}
                        className="text-ink-light-muted opacity-30 transition-opacity hover:text-forest hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <LinkIcon className="size-4" aria-hidden />
                      </a>
                    </h2>
                    <div>{section.content}</div>
                  </section>
                ))}

                <div className="border-t border-border-subtle pt-6">
                  <a
                    href="#top"
                    className="inline-flex items-center gap-1 text-[13px] text-ink-muted transition-colors hover:text-forest"
                  >
                    <span aria-hidden>↑</span> Back to top
                  </a>
                </div>
              </article>
            </div>

            {/* Desktop: sticky TOC. */}
            <aside className="order-1 hidden lg:order-2 lg:block">
              <nav
                aria-label="Table of contents"
                className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-2"
              >
                <p className="mb-3 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                  On this page
                </p>
                <ol className="space-y-1.5 border-l border-border-subtle text-[13px]">
                  {sections.map((s) => {
                    const isActive = s.id === activeId;
                    return (
                      <li key={s.id}>
                        <a
                          href={`#${s.id}`}
                          aria-current={isActive ? "location" : undefined}
                          className={`-ml-px block border-l py-1 pl-3 leading-snug transition-colors hover:border-forest hover:text-forest ${
                            isActive
                              ? "border-forest font-medium text-forest"
                              : "border-transparent text-ink-secondary"
                          }`}
                        >
                          {s.title}
                        </a>
                      </li>
                    );
                  })}
                </ol>
              </nav>
            </aside>
          </div>
        </SectionContainer>
      </main>
      <Footer isAuthenticated={isAuthenticated} />
    </div>
  );
}
