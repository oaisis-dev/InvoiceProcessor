import type { ReactNode } from "react";

type Width = "narrow" | "default" | "wide" | "xl";

const widthMap: Record<Width, string> = {
  narrow: "max-w-[900px]",
  default: "max-w-[1120px]",
  wide: "max-w-[1280px]",
  xl: "max-w-[1400px]",
};

export function SectionContainer({
  children,
  width = "default",
  className = "",
  as: As = "section",
  id,
}: {
  children: ReactNode;
  width?: Width;
  className?: string;
  as?: "section" | "div" | "header" | "footer";
  id?: string;
}) {
  return (
    <As id={id} className={`relative w-full px-6 md:px-10 ${className}`}>
      <div className={`${widthMap[width]} mx-auto`}>{children}</div>
    </As>
  );
}
