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
const IN = 18;
const OUT = 16;

// A screenshot card that flies in from 3D, drifts, then flies out in 3D.
// dir = +1 enters from right / exits left, -1 enters from left / exits right.
export const MotionShot: React.FC<{
  src: string;
  durationInFrames: number;
  children?: React.ReactNode;
  dir?: 1 | -1;
  hero?: boolean;
}> = ({ src, durationInFrames, children, dir = 1, hero = false }) => {
  const frame = useCurrentFrame();
  const d = durationInFrames;

  const eIn = interpolate(frame, [0, IN], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const eOut = interpolate(frame, [d - OUT, d], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.4, 0, 0.7, 0),
  });

  // 3D pose: blend entrance pose -> hero -> exit pose
  const tx = (1 - eIn) * dir * 520 + eOut * -dir * 520;
  const ry = (1 - eIn) * dir * 22 + eOut * -dir * 22;
  const tz = (1 - eIn) * -380 + eOut * -460;
  const rx = (1 - eIn) * 8 + eOut * -8;

  // hold drift
  const driftX = Math.sin(frame / 40) * 1.4;
  const driftY = Math.sin(frame / 33 + 1) * 8;

  const kb = (hero ? 1.04 : 1.0) + (hero ? 0.08 : 0.05) *
    interpolate(frame, [0, d], [0, 1], { extrapolateRight: "clamp" });

  const opacity = eIn * (1 - eOut);

  // text overlay (flat, not in 3D)
  const tIn = interpolate(frame, [IN - 2, IN + 12], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const tOut = interpolate(frame, [d - OUT - 4, d - 4], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const tOpacity = tIn * (1 - tOut);
  const tY = (1 - tIn) * 26;

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg }}>
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1200px 700px at 50% -10%, rgba(200,214,48,0.10), transparent 60%)",
        }}
      />

      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          perspective: 1800,
        }}
      >
        <div
          style={{
            width: 1660,
            height: 880,
            borderRadius: 22,
            overflow: "hidden",
            background: COLORS.surface,
            border: `1px solid ${COLORS.border}`,
            boxShadow:
              "0 2px 10px rgba(0,0,0,0.5), 0 60px 130px rgba(0,0,0,0.6)",
            transformStyle: "preserve-3d",
            transform: `translate3d(${tx + driftX}px, ${driftY}px, ${tz}px) rotateY(${ry}deg) rotateX(${rx}deg)`,
            opacity,
          }}
        >
          <Img
            src={staticFile(`shots/${src}`)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              transform: `scale(${kb})`,
            }}
          />
        </div>
      </AbsoluteFill>

      {children ? (
        <AbsoluteFill
          style={{ justifyContent: "flex-end", alignItems: "flex-start" }}
        >
          <div
            style={{
              width: "100%",
              padding: "190px 120px 92px",
              background:
                "linear-gradient(to top, rgba(8,8,10,0.94) 0%, rgba(8,8,10,0.72) 48%, transparent 100%)",
            }}
          >
            <div
              style={{
                fontFamily: FONTS.sans,
                fontSize: 58,
                fontWeight: 600,
                letterSpacing: -1.6,
                lineHeight: 1.1,
                color: COLORS.ink,
                maxWidth: 1300,
                transform: `translateY(${tY}px)`,
                opacity: tOpacity,
              }}
            >
              {children}
            </div>
          </div>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
