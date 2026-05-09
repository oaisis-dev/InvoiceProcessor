import { SectionContainer } from "./primitives";

const DEMO_MAILTO = "mailto:chris@useoptimalai.com?subject=Demo request";
const CONTACT_MAILTO = "mailto:chris@useoptimalai.com";

type FooterLink = { label: string; href: string; external?: boolean };

const resourceLinks: FooterLink[] = [
  { label: "Built for restaurants", href: "#" },
  { label: "R365 vs Invoice Intelligence", href: "#" },
  { label: "InfoSync vs Invoice Intelligence", href: "#" },
];

const companyLinks: FooterLink[] = [
  { label: "OAISIS", href: "https://useoptimalai.com", external: true },
  { label: "Contact", href: CONTACT_MAILTO },
];

const legalLinks: FooterLink[] = [
  { label: "Privacy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
];

function FooterColumn({
  heading,
  links,
}: {
  heading: string;
  links: FooterLink[];
}) {
  return (
    <div>
      <h5 className="mb-4 text-[13px] font-medium text-ink">{heading}</h5>
      <ul className="space-y-2.5">
        {links.map((l) => (
          <li key={l.label}>
            <a
              href={l.href}
              {...(l.external
                ? { target: "_blank", rel: "noopener noreferrer" }
                : {})}
              className="text-[14px] text-ink-secondary transition-colors hover:text-ink"
            >
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Footer({
  isAuthenticated = false,
}: {
  isAuthenticated?: boolean;
}) {
  const productLinks: FooterLink[] = [
    { label: "Book a demo", href: DEMO_MAILTO },
    isAuthenticated
      ? { label: "Go to dashboard", href: "/home" }
      : { label: "Sign in", href: "/sign-in" },
  ];

  return (
    <footer className="w-full border-t border-border-subtle bg-canvas">
      <SectionContainer as="div" width="xl" className="py-16">
        <div className="mx-auto grid max-w-[1200px] gap-10 md:grid-cols-5">
          <div>
            <span className="text-[16px] text-forest tracking-tight">
              <span className="font-bold">Invoice</span>{" "}
              <span className="font-light opacity-65">Intelligence</span>
            </span>
            <p className="mt-3 text-[14px] text-ink-muted">
              An OAISIS product
            </p>
            <p className="mt-1 text-[13px] text-ink-muted">
              &copy; 2026 OAISIS
            </p>
          </div>

          <FooterColumn heading="Product" links={productLinks} />
          <FooterColumn heading="Resources" links={resourceLinks} />
          <FooterColumn heading="Company" links={companyLinks} />
          <FooterColumn heading="Legal" links={legalLinks} />
        </div>
      </SectionContainer>
    </footer>
  );
}
