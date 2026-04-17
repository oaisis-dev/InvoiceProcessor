import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Hedvig_Letters_Serif } from "next/font/google";
import { headers } from "next/headers";
import Providers from "./providers";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const hedvigSerif = Hedvig_Letters_Serif({
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  variable: "--font-hedvig-serif",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "https://app.oaisis.ai"
  ),
  title: {
    default: "Invoice Intelligence | OAISIS",
    template: "%s | OAISIS",
  },
  description: "AI-powered invoice processing for the restaurant industry",
  applicationName: "Invoice Intelligence",
  alternates: {
    canonical: "/",
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.png",
    shortcut: "/icon.png",
  },
  openGraph: {
    title: "Invoice Intelligence | OAISIS",
    description: "AI-powered invoice processing for the restaurant industry",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Invoice Intelligence | OAISIS",
    description: "AI-powered invoice processing for the restaurant industry",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f0ea" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1412" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Force dynamic rendering so process.env is read at request time (not build time).
  // Required for Clerk auth context and runtime Supabase config injection.
  await headers();

  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} ${hedvigSerif.variable} min-h-full font-sans antialiased`}>
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `window.__APP_ENV__=${JSON.stringify(process.env.APP_ENV || "")};window.__RUNTIME_CONFIG__=${JSON.stringify({
              SUPABASE_URL: process.env.SUPABASE_URL || "",
              SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY || "",
            })}`,
          }}
        />
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
