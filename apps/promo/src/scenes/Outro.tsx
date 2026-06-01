import type React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Background } from "../components/Background";
import { PopText } from "../components/PopText";
import { Spark } from "../components/Spark";
import { COLORS, FONTS } from "../theme";

export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 9, mass: 0.5 } });
  const glow = interpolate(frame % 60, [0, 30, 60], [0.4, 1, 0.4]);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <Background dark />
      <div
        style={{
          transform: `scale(${pop})`,
          filter: `drop-shadow(0 0 ${24 * glow}px rgba(200,214,48,0.7))`,
        }}
      >
        <Spark size={110} color={COLORS.lime} />
      </div>
      <PopText
        delay={16}
        style={{
          marginTop: 30,
          background: "#fff",
          padding: "18px 30px",
          borderRadius: 14,
        }}
      >
        <Img src={staticFile("lockup.svg")} style={{ width: 300 }} />
      </PopText>
      <PopText
        delay={26}
        style={{
          marginTop: 40,
          fontFamily: FONTS.serif,
          fontSize: 58,
          color: "#fff",
          textAlign: "center",
        }}
      >
        Built exclusively for <span style={{ color: COLORS.lime }}>restaurants</span>
      </PopText>
      <PopText
        delay={38}
        style={{
          marginTop: 36,
          fontFamily: FONTS.sans,
          fontSize: 30,
          fontWeight: 700,
          color: COLORS.limeText,
          background: COLORS.lime,
          padding: "20px 48px",
          borderRadius: 999,
        }}
      >
        invoice.openoaisis.com
      </PopText>
    </AbsoluteFill>
  );
};
