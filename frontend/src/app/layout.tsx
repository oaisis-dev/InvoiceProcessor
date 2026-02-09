import type { Metadata } from "next";
import localFont from "next/font/local";
import Providers from "./providers";
import "./globals.css";

const inter = localFont({
  variable: "--font-inter",
  display: "swap",
  src: [
    {
      path: "../assets/fonts/inter/Inter-400.ttf",
      weight: "400",
      style: "normal",
    },
    {
      path: "../assets/fonts/inter/Inter-500.ttf",
      weight: "500",
      style: "normal",
    },
    {
      path: "../assets/fonts/inter/Inter-600.ttf",
      weight: "600",
      style: "normal",
    },
  ],
});

export const metadata: Metadata = {
  title: "Invoice Intelligence | OAISIS",
  description: "AI-powered invoice processing for the restaurant industry",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} font-sans antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
