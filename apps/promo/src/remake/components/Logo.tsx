import type React from "react";
import { COLORS, FONTS } from "../theme";
import { Sparkle } from "./Sparkle";

export const LogoMark: React.FC<{ size?: number }> = ({ size = 96 }) => {
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <div
        style={{
          position: "absolute",
          left: size * 0.12,
          top: 0,
          width: size * 0.44,
          height: size,
          borderRadius: `${size * 0.16}px ${size * 0.16}px ${size * 0.16}px ${
            size * 0.05
          }px`,
          background: COLORS.blue,
        }}
      />
      <Sparkle
        size={size * 0.46}
        color={COLORS.blue}
        style={{
          position: "absolute",
          left: size * 0.5,
          top: size * 0.42,
        }}
      />
    </div>
  );
};

export const Logo: React.FC<{ markSize?: number; fontSize?: number }> = ({
  markSize = 96,
  fontSize = 92,
}) => {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: markSize * 0.28 }}>
      <LogoMark size={markSize} />
      <div
        style={{
          fontFamily: FONTS.sans,
          fontSize,
          fontWeight: 600,
          letterSpacing: -2,
          color: COLORS.ink,
          whiteSpace: "nowrap",
        }}
      >
        Invoice Intelligence
      </div>
    </div>
  );
};
