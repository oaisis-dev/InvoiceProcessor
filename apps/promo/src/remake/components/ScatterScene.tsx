import type React from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { COLORS, FONTS } from "../theme";

const EASE = Easing.bezier(0.16, 1, 0.3, 1);

type Card = {
  src: string;
  w: number;
  h: number;
  x: number;
  y: number;
  z: number;
  rot: number;
  delay: number;
};

const LAYOUT: Omit<Card, "src">[] = [
  { w: 560, h: 330, x: -600, y: -210, z: 80, rot: -13, delay: 0 },
  { w: 460, h: 290, x: 580, y: -240, z: 40, rot: 12, delay: 8 },
  { w: 600, h: 350, x: -640, y: 250, z: 120, rot: 9, delay: 12 },
  { w: 500, h: 300, x: 620, y: 250, z: 90, rot: -10, delay: 5 },
  { w: 440, h: 280, x: 30, y: 360, z: 200, rot: 4, delay: 16 },
  { w: 420, h: 260, x: 40, y: -330, z: 160, rot: -4, delay: 20 },
];

export const ScatterScene: React.FC<{
  srcs: string[];
  durationInFrames: number;
  children?: React.ReactNode;
}> = ({ srcs, durationInFrames, children }) => {
  const frame = useCurrentFrame();
  const d = durationInFrames;

  const exit = interpolate(frame, [d - 16, d], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.4, 0, 0.7, 0),
  });

  const tIn = interpolate(frame, [14, 30], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const tOut = interpolate(frame, [d - 18, d - 4], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg }}>
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1200px 760px at 50% 40%, rgba(200,214,48,0.10), transparent 62%)",
        }}
      />

      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          perspective: 1700,
        }}
      >
        <div style={{ transformStyle: "preserve-3d" }}>
          {srcs.map((src, i) => {
            const c = LAYOUT[i % LAYOUT.length];
            const enter = interpolate(frame, [c.delay, c.delay + 22], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: EASE,
            });
            const floatY = Math.sin((frame + i * 28) / 22) * 14;
            const spin = c.rot + Math.sin((frame + i * 40) / 44) * 3;
            const ez = (1 - enter) * 360 - exit * 520;
            const scl = (0.7 + enter * 0.3) * (1 - exit * 0.2);
            return (
              <div
                key={i}
                style={{
                  position: "absolute",
                  transform: `translate(-50%, -50%) translate3d(${c.x}px, ${
                    c.y + floatY
                  }px, ${c.z + ez}px) rotateZ(${spin}deg) scale(${scl})`,
                  opacity: enter * (1 - exit),
                }}
              >
                <div
                  style={{
                    width: c.w,
                    height: c.h,
                    borderRadius: 18,
                    overflow: "hidden",
                    background: COLORS.surface,
                    border: `1px solid ${COLORS.border}`,
                    boxShadow: "0 40px 100px rgba(0,0,0,0.55)",
                  }}
                >
                  <Img
                    src={staticFile(`shots/${src}`)}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>

      {children ? (
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
          <div
            style={{
              fontFamily: FONTS.sans,
              fontSize: 92,
              fontWeight: 700,
              letterSpacing: -3,
              color: COLORS.ink,
              textAlign: "center",
              textShadow: "0 10px 50px rgba(8,8,10,0.85)",
              opacity: tIn * (1 - tOut),
              transform: `translateY(${(1 - tIn) * 22}px)`,
            }}
          >
            {children}
          </div>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
