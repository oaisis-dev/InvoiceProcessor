import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import Providers from "./providers";
import "./globals.css";

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
  weight: ["400", "500", "600", "700"],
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
    icon: "/icon.svg",
    shortcut: "/icon.svg",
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
    { media: "(prefers-color-scheme: light)", color: "#f5f7f6" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1412" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className={`${outfit.variable} min-h-full font-sans antialiased`}>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
