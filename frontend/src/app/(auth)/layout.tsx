import { PageTransition } from "@/components/ui/page-transition";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main
      id="main-content"
      data-testid="auth-layout"
      className="relative flex min-h-svh items-center justify-center overflow-hidden bg-[var(--bg-page)]"
    >
      {/* Top-left atmosphere circle */}
      <div
        data-testid="atmosphere-top-left"
        aria-hidden="true"
        className="absolute left-[51px] top-[51px] size-[345px] rounded-full bg-[var(--primary-05)] opacity-49 blur-[64px]"
      />
      {/* Bottom-right atmosphere circle */}
      <div
        data-testid="atmosphere-bottom-right"
        aria-hidden="true"
        className="absolute bottom-[56px] right-[56px] size-[432px] rounded-full bg-[var(--primary-05)] opacity-46 blur-[64px]"
      />
      {/* Centered content */}
      <div className="relative z-10">
        <PageTransition>{children}</PageTransition>
      </div>
    </main>
  );
}
