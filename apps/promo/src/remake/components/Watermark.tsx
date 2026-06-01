import type React from "react";
import { FONTS, COLORS } from "../theme";

export const Watermark: React.FC = () => {
  return (
    <div
      style={{
        position: "absolute",
        top: 54,
        left: 70,
        fontFamily: FONTS.sans,
        fontSize: 30,
        fontWeight: 700,
        letterSpacing: -0.5,
        color: COLORS.ink,
        opacity: 0.06,
        display: "flex",
        alignItems: "center",
        gap: 10,
      }}
    >
      <div
        style={{
          width: 16,
          height: 26,
          borderRadius: "6px 6px 6px 2px",
          background: COLORS.ink,
        }}
      />
      invoice intelligence
    </div>
  );
};
