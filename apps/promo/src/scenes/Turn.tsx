import type React from "react";
import { AbsoluteFill } from "remotion";
import { Background } from "../components/Background";
import { PopText, WordsPop } from "../components/PopText";
import { COLORS, FONTS } from "../theme";

export const Turn: React.FC = () => {
  return (
    <AbsoluteFill
      style={{ justifyContent: "center", alignItems: "center", padding: 150 }}
    >
      <Background />
      <PopText
        delay={0}
        style={{
          fontFamily: FONTS.sans,
          fontSize: 30,
          fontWeight: 600,
          letterSpacing: 6,
          textTransform: "uppercase",
          color: COLORS.green,
          marginBottom: 30,
        }}
      >
        What if you didn&apos;t have to wait?
      </PopText>
      <WordsPop
        text="Close them in a single day."
        delay={10}
        stagger={4}
        highlight="day"
        highlightColor={COLORS.green}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 120,
          lineHeight: 1.03,
          color: COLORS.ink,
          justifyContent: "center",
          textAlign: "center",
          maxWidth: 1500,
        }}
      />
    </AbsoluteFill>
  );
};
