import Link from "next/link";
import { FileText, Mail } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";

export default function SignInPage() {
  return (
    <GlassCard
      data-testid="sign-in-card"
      className="flex w-[448px] flex-col gap-8 px-[33px] pt-[33px] pb-[33px]"
    >
      {/* Brand header */}
      <div className="flex flex-col items-center gap-4">
        <div
          data-testid="brand-icon"
          className="flex size-16 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--primary)] shadow-[var(--shadow-card)]"
        >
          <FileText className="size-8 text-white" strokeWidth={1.5} />
        </div>
        <h1 className="text-[24px] font-semibold leading-8 tracking-[0.07px] text-[var(--text-primary)]">
          Invoice Intelligence
        </h1>
        <p className="text-center text-[14px] leading-5 tracking-[var(--tracking-normal)] text-[var(--text-secondary)]">
          Automate invoice processing. Verify with confidence.
        </p>
      </div>

      {/* Sign-in form */}
      <form data-testid="sign-in-form" className="flex flex-col gap-5">
        {/* Email field */}
        <div className="flex flex-col gap-2">
          <label
            htmlFor="email"
            className="text-[14px] font-medium leading-[14px] tracking-[var(--tracking-normal)] text-[var(--text-primary)]"
          >
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            placeholder="you@restaurant.com"
            autoComplete="email"
            className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-[var(--bg-input)] px-3 text-[14px] tracking-[var(--tracking-normal)] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/50"
          />
        </div>

        {/* Password field */}
        <div className="flex flex-col gap-2">
          <label
            htmlFor="password"
            className="text-[14px] font-medium leading-[14px] tracking-[var(--tracking-normal)] text-[var(--text-primary)]"
          >
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            placeholder="••••••••"
            autoComplete="current-password"
            className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-[var(--bg-input)] px-3 text-[14px] tracking-[var(--tracking-normal)] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/50"
          />
        </div>

        {/* Forgot password */}
        <div className="flex items-center">
          <Link
            href="/forgot-password"
            className="cursor-pointer text-[16px] font-medium leading-6 tracking-[-0.31px] text-[var(--primary)] hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        {/* Sign In button */}
        <button
          type="submit"
          className="h-9 w-full cursor-pointer rounded-[var(--radius-sm)] bg-[var(--primary)] text-[14px] font-medium leading-5 tracking-[var(--tracking-normal)] text-white transition-colors hover:bg-[var(--primary)]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/50"
        >
          Sign In
        </button>

        {/* Divider */}
        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-[var(--border-input)]" />
          <span className="text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
            OR CONTINUE WITH
          </span>
          <div className="h-px flex-1 bg-[var(--border-input)]" />
        </div>

        {/* Google sign in */}
        <button
          type="button"
          className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-[var(--bg-input)] text-[14px] font-medium tracking-[var(--tracking-normal)] text-[var(--text-primary)] transition-colors hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/50"
        >
          <Mail className="size-4" />
          Sign in with Google
        </button>
      </form>

      {/* Footer */}
      <div className="flex items-center justify-center gap-1">
        <span className="text-[14px] tracking-[var(--tracking-normal)] text-[var(--text-secondary)]">
          Don&rsquo;t have an account?
        </span>
        <Link
          href="/sign-up"
          className="cursor-pointer text-[16px] font-medium leading-6 tracking-[-0.31px] text-[var(--primary)] hover:underline"
        >
          Create account
        </Link>
      </div>
    </GlassCard>
  );
}
