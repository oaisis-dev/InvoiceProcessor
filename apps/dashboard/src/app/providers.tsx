"use client";

import { useState } from "react";
import { ClerkProvider } from "@clerk/nextjs";
import { ThemeProvider } from "next-themes";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { Toaster } from "sonner";
import { getClerkAppearance } from "@/lib/auth/clerk-appearance";

// Static appearance — the theme-aware colors come from CSS custom
// properties on :root, which automatically flip when the `dark` class
// toggles, so Clerk follows next-themes without re-rendering.
const clerkAppearance = getClerkAppearance(undefined);

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30 * 1000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <ClerkProvider appearance={clerkAppearance}>
      <QueryClientProvider client={queryClient}>
        <NuqsAdapter>
          <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
            <MotionConfig reducedMotion="user">
              <LazyMotion features={domAnimation}>{children}</LazyMotion>
            </MotionConfig>
            <Toaster id="app" richColors position="top-right" />
          </ThemeProvider>
        </NuqsAdapter>
      </QueryClientProvider>
    </ClerkProvider>
  );
}
