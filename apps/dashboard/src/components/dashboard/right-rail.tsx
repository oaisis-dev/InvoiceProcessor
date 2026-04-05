interface RightRailProps {
  children: React.ReactNode;
}

export function RightRail({ children }: RightRailProps) {
  return (
    <aside
      className="w-[var(--rail-width)] shrink-0 space-y-4"
      aria-label="Dashboard sidebar"
    >
      {children}
    </aside>
  );
}
