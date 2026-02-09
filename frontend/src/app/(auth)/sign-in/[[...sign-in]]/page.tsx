import { SignIn } from "@clerk/nextjs";
import { GlassCard } from "@/components/ui/glass-card";

export default function SignInPage() {
  return (
    <GlassCard
      data-testid="sign-in-card"
      className="flex w-[448px] flex-col items-center gap-8 px-[33px] py-[33px]"
    >
      <SignIn
        appearance={{
          elements: {
            rootBox: "w-full",
            cardBox: "w-full shadow-none",
            card: "w-full shadow-none bg-transparent p-0",
            headerTitle:
              "text-[24px] font-semibold leading-8 tracking-[0.07px] text-[var(--text-primary)]",
            headerSubtitle:
              "text-[14px] leading-5 text-[var(--text-secondary)]",
            formFieldLabel:
              "text-[14px] font-medium text-[var(--text-primary)]",
            formFieldInput:
              "h-9 rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-[var(--bg-input)] text-[14px] text-[var(--text-primary)] focus:ring-2 focus:ring-[var(--primary)]/50",
            formButtonPrimary:
              "h-9 rounded-[var(--radius-sm)] bg-[var(--primary)] text-[14px] font-medium hover:bg-[var(--primary)]/90",
            footerActionLink:
              "text-[var(--primary)] font-medium hover:underline",
            socialButtonsBlockButton:
              "h-9 rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-[var(--bg-input)] text-[14px] font-medium text-[var(--text-primary)] hover:bg-white/70",
          },
        }}
      />
    </GlassCard>
  );
}
