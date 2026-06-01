import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Background } from "../../components/Background";
import { PopText } from "../../components/PopText";
import { Spark } from "../../components/Spark";
import { APP, FONTS } from "../../theme";
import { ease } from "../ease";

export const BrandIntro: React.FC = () => {
  const frame = useCurrentFrame();
  const pop = ease(frame, 0, 28);
  const scale = interpolate(pop, [0, 1], [0.2, 1]);
  const spin = interpolate(pop, [0, 1], [-180, 0]);
  const glow = interpolate(frame % 50, [0, 25, 50], [0.5, 1, 0.5]);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", background: APP.bg }}>
      <Background dark />
      <div
        style={{
          transform: `scale(${scale}) rotate(${spin}deg)`,
          filter: `drop-shadow(0 0 ${28 * glow}px rgba(200,214,48,0.7))`,
        }}
      >
        <Spark size={130} color={APP.lime} />
      </div>
      <PopText
        delay={16}
        style={{
          marginTop: 30,
          fontFamily: FONTS.ui,
          fontSize: 30,
          fontWeight: 700,
          letterSpacing: 9,
          textTransform: "uppercase",
          color: "#fff",
        }}
      >
        Invoice Intelligence
      </PopText>
      <PopText
        delay={26}
        style={{
          marginTop: 22,
          fontFamily: FONTS.serif,
          fontSize: 58,
          color: APP.lime,
          textAlign: "center",
        }}
      >
        AI invoice processing in minutes.
      </PopText>
    </AbsoluteFill>
  );
};
