import { SignIn } from "@clerk/nextjs";

const adminUrl = process.env.NEXT_PUBLIC_ADMIN_URL || "/";

export default function SignInPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-page)]">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">
            Platform Admin
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Sign in to access the administration dashboard
          </p>
        </div>
        <SignIn forceRedirectUrl={adminUrl} />
      </div>
    </div>
  );
}
