import type React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { COLORS } from "../theme";

export const Background: React.FC<{ dark?: boolean }> = ({ dark }) => {
  const frame = useCurrentFrame();
  const drift = (frame * 0.4) % 80;
  const base = dark ? COLORS.night : COLORS.bg;
  const line = dark ? "rgba(200,214,48,0.08)" : "rgba(39,101,61,0.06)";

  return (
    <AbsoluteFill style={{ backgroundColor: base }}>
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px)`,
          backgroundSize: "80px 80px",
          backgroundPosition: `${drift}px ${drift}px`,
          maskImage:
            "radial-gradient(circle at 50% 45%, black 0%, transparent 75%)",
        }}
      />
      <AbsoluteFill
        style={{
          background: dark
            ? "radial-gradient(circle at 50% 30%, rgba(47,251,138,0.10), transparent 60%)"
            : "radial-gradient(circle at 50% 30%, rgba(200,214,48,0.18), transparent 60%)",
        }}
      />
    </AbsoluteFill>
  );
};
