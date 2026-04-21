import { SecondaryMenu } from "@/components/settings/secondary-menu";
import { getCurrentUserRole } from "@/lib/queries/settings";
import type { UserRole } from "@/types/database";

type NavItem = {
  path: string;
  label: string;
  roles?: UserRole[];
  matchPrefix?: string;
};

const NAV_ITEMS: NavItem[] = [
  { path: "/settings", label: "General", roles: ["admin"] },
  { path: "/settings/billing", label: "Billing", roles: ["admin"] },
  { path: "/settings/members", label: "Members", roles: ["admin"] },
  {
    path: "/settings/data-model",
    label: "Data Model",
    roles: ["admin"],
    matchPrefix: "/settings/data-model",
  },
  {
    path: "/settings/email-accounts",
    label: "Email Accounts",
    roles: ["admin", "manager"],
  },
  { path: "/settings/notifications", label: "Notifications" },
];

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const role = ((await getCurrentUserRole()) ?? "staff") as UserRole;

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.roles || item.roles.includes(role),
  ).map(({ path, label, matchPrefix }) => ({ path, label, matchPrefix }));

  return (
    <div className="max-w-[800px] -mt-4">
      <div className="mb-4">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your organization preferences and configuration
        </p>
      </div>
      <SecondaryMenu items={visibleItems} />
      <main className="mt-4">{children}</main>
    </div>
  );
}
