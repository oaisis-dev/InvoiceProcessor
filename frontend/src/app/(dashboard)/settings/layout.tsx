import { SettingsNav } from "./settings-nav";

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-8 p-8">
      <aside className="w-[220px] shrink-0">
        <SettingsNav />
      </aside>
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
