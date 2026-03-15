"use client";

import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "sonner";

const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

export default function Providers({ children }: { children: React.ReactNode }) {
  return clerkKey ? (
    <ClerkProvider publishableKey={clerkKey}>
      {children}
      <Toaster richColors position="top-right" />
    </ClerkProvider>
  ) : (
    <>
      {children}
      <Toaster richColors position="top-right" />
    </>
  );
}
