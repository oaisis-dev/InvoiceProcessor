import type React from "react";
import {
  AbsoluteFill,
  interpolate,
  Sequence,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Background } from "../components/Background";
import { Spark } from "../components/Spark";
import { COLORS, FONTS } from "../theme";

const Digit: React.FC<{ n: number }> = ({ n }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 9, mass: 0.5, stiffness: 170 } });
  const scale = interpolate(pop, [0, 1], [0.2, 1]);
  const out = interpolate(frame, [26, 38], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const blur = interpolate(pop, [0, 1], [12, 0]);
  return (
    <div
      style={{
        fontFamily: FONTS.serif,
        fontSize: 460,
        color: COLORS.lime,
        transform: `scale(${scale})`,
        opacity: out,
        filter: `drop-shadow(0 0 40px rgba(200,214,48,0.5)) blur(${blur}px)`,
        lineHeight: 1,
      }}
    >
      {n}
    </div>
  );
};

export const Countdown: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const reveal = spring({ frame: frame - 122, fps, config: { damping: 10, mass: 0.5 } });
  const revealScale = interpolate(reveal, [0, 1], [0, 1]);
  const glow = interpolate(frame % 50, [0, 25, 50], [0.5, 1, 0.5]);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <Background dark />
      <Sequence durationInFrames={40}>
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
          <Digit n={3} />
        </AbsoluteFill>
      </Sequence>
      <Sequence from={40} durationInFrames={40}>
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
          <Digit n={2} />
        </AbsoluteFill>
      </Sequence>
      <Sequence from={80} durationInFrames={42}>
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
          <Digit n={1} />
        </AbsoluteFill>
      </Sequence>
      <Sequence from={122}>
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
          <div
            style={{
              transform: `scale(${revealScale})`,
              filter: `drop-shadow(0 0 ${26 * glow}px rgba(200,214,48,0.7))`,
            }}
          >
            <Spark size={150} color={COLORS.lime} />
          </div>
          <div
            style={{
              marginTop: 34,
              transform: `scale(${revealScale})`,
              fontFamily: FONTS.sans,
              fontSize: 30,
              fontWeight: 600,
              letterSpacing: 10,
              textTransform: "uppercase",
              color: "#fff",
            }}
          >
            Invoice Intelligence
          </div>
        </AbsoluteFill>
      </Sequence>
    </AbsoluteFill>
  );
};
