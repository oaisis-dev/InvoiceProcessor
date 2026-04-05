"use client";

import { ClerkProvider } from "@clerk/nextjs";
import { ThemeProvider } from "next-themes";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { Toaster } from "sonner";
import { getClerkAppearance } from "@/lib/clerk-appearance";

// Static appearance — the theme-aware colors come from CSS custom
// properties on :root, which automatically flip when the `dark` class
// toggles, so Clerk follows next-themes without re-rendering.
const clerkAppearance = getClerkAppearance(undefined);

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider appearance={clerkAppearance}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
        <MotionConfig reducedMotion="user">
          <LazyMotion features={domAnimation}>{children}</LazyMotion>
        </MotionConfig>
        <Toaster richColors position="top-right" />
      </ThemeProvider>
    </ClerkProvider>
  );
}
