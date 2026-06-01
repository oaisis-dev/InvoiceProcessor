import type React from "react";
import { AbsoluteFill } from "remotion";
import { Background } from "../components/Background";
import { PopText, WordsPop } from "../components/PopText";
import { COLORS, FONTS } from "../theme";

export const Solution: React.FC = () => {
  return (
    <AbsoluteFill
      style={{ justifyContent: "center", alignItems: "center", padding: 150 }}
    >
      <Background />
      <WordsPop
        text="AI invoice processing in minutes."
        delay={4}
        stagger={4}
        highlight="minutes"
        highlightColor={COLORS.green}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 104,
          lineHeight: 1.05,
          color: COLORS.ink,
          justifyContent: "center",
          textAlign: "center",
          maxWidth: 1450,
        }}
      />
      <PopText
        delay={26}
        style={{
          marginTop: 44,
          fontFamily: FONTS.sans,
          fontSize: 32,
          color: COLORS.muted,
          textAlign: "center",
          maxWidth: 1000,
        }}
      >
        Snap a photo or upload a PDF. AI reads every line item, validates the
        math, and exports a bookkeeper-ready spreadsheet.
      </PopText>
    </AbsoluteFill>
  );
};
