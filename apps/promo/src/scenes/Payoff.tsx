import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Background } from "../components/Background";
import { PopText } from "../components/PopText";
import { COLORS, FONTS } from "../theme";

export const Payoff: React.FC = () => {
  const frame = useCurrentFrame();
  const strike = interpolate(frame, [24, 44], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: 150 }}>
      <Background dark />
      <PopText
        delay={0}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 78,
          color: "#8a8a82",
          textAlign: "center",
          position: "relative",
          marginBottom: 28,
        }}
      >
        <span style={{ position: "relative" }}>
          30–60 days of external accounting
          <span
            style={{
              position: "absolute",
              left: 0,
              top: "52%",
              height: 6,
              width: `${strike}%`,
              background: COLORS.warning,
              borderRadius: 4,
            }}
          />
        </span>
      </PopText>
      <PopText
        delay={42}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 104,
          color: "#fff",
          textAlign: "center",
          maxWidth: 1500,
          lineHeight: 1.05,
        }}
      >
        Closed on the spot — in a{" "}
        <span style={{ color: COLORS.lime }}>single day.</span>
      </PopText>
    </AbsoluteFill>
  );
};
