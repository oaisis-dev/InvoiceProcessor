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
import { Spark } from "../components/Spark";
import { COLORS } from "../theme";

export const Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pop = spring({ frame, fps, config: { damping: 8, mass: 0.5, stiffness: 160 } });
  const scale = interpolate(pop, [0, 1], [0, 1.05]);
  const spin = interpolate(pop, [0, 1], [-220, 0]);

  const lockup = spring({
    frame: frame - 22,
    fps,
    config: { damping: 16 },
  });
  const lockupOpacity = interpolate(lockup, [0, 1], [0, 1]);
  const lockupY = interpolate(lockup, [0, 1], [30, 0]);

  const glow = interpolate(frame % 60, [0, 30, 60], [0.4, 1, 0.4]);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <Background dark />
      <div
        style={{
          transform: `scale(${scale}) rotate(${spin}deg)`,
          filter: `drop-shadow(0 0 ${28 * glow}px rgba(200,214,48,0.7))`,
        }}
      >
        <Spark size={180} color={COLORS.lime} />
      </div>
      <div
        style={{
          marginTop: 50,
          opacity: lockupOpacity,
          transform: `translateY(${lockupY}px)`,
          backgroundColor: "#ffffff",
          padding: "20px 34px",
          borderRadius: 16,
        }}
      >
        <Img src={staticFile("lockup.svg")} style={{ width: 360 }} />
      </div>
    </AbsoluteFill>
  );
};
