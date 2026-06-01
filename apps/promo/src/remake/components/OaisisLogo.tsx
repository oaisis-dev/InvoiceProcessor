import type React from "react";
import { COLORS, FONTS } from "../theme";
import { Sparkle } from "./Sparkle";

export const DocMark: React.FC<{ size?: number }> = ({ size = 132 }) => {
  const fold = size * 0.3;
  return (
    <div style={{ position: "relative", width: size, height: size * 1.18 }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: size * 0.16,
          background: COLORS.green,
          clipPath: `polygon(0 0, ${(size - fold) / size * 100}% 0, 100% ${
            (fold / (size * 1.18)) * 100
          }%, 100% 100%, 0 100%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          width: fold,
          height: fold,
          background: "rgba(0,0,0,0.22)",
          borderBottomLeftRadius: size * 0.12,
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Sparkle size={size * 0.6} color={COLORS.white} />
      </div>
    </div>
  );
};

export const OaisisLogo: React.FC<{ markSize?: number; fontSize?: number }> = ({
  markSize = 132,
  fontSize = 92,
}) => {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: markSize * 0.34 }}>
      <DocMark size={markSize} />
      <div
        style={{
          fontFamily: FONTS.sans,
          fontWeight: 700,
          letterSpacing: -3,
          lineHeight: 0.96,
        }}
      >
        <div style={{ color: COLORS.white, fontSize }}>Invoice</div>
        <div style={{ color: COLORS.greenSage, fontSize }}>Intelligence</div>
      </div>
    </div>
  );
};
