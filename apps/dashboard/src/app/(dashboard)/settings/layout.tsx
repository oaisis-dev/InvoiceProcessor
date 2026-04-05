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
  { path: "/settings/notifications", label: "Notifications" },
  { path: "/settings/security", label: "Security" },
];

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const role = ((await getCurrentUserRole()) ?? "staff") as UserRole;

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.roles || item.roles.includes(role),
  ).map((item) => ({
    path: item.path,
    label: item.label,
    match: item.matchPrefix
      ? (pathname: string) =>
          pathname === item.path || pathname.startsWith(`${item.matchPrefix}/`)
      : undefined,
  }));

  return (
    <div className="max-w-[800px]">
      <SecondaryMenu items={visibleItems} />
      <main className="mt-8">{children}</main>
    </div>
  );
}
