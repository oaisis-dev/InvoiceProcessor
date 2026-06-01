import type React from "react";
import { AbsoluteFill } from "remotion";
import { Background } from "../components/Background";
import { PopText, WordsPop } from "../components/PopText";
import { COLORS, FONTS } from "../theme";

export const Hook: React.FC = () => {
  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: 150,
      }}
    >
      <Background dark />
      <PopText
        delay={2}
        style={{
          fontFamily: FONTS.sans,
          fontSize: 26,
          fontWeight: 600,
          letterSpacing: 6,
          textTransform: "uppercase",
          color: COLORS.lime,
          marginBottom: 36,
        }}
      >
        The old way is over
      </PopText>
      <WordsPop
        text="Stop paying people to type."
        delay={10}
        stagger={5}
        highlight="type"
        highlightColor={COLORS.lime}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 118,
          lineHeight: 1.02,
          color: "#ffffff",
          justifyContent: "center",
          textAlign: "center",
          maxWidth: 1400,
        }}
      />
    </AbsoluteFill>
  );
};
