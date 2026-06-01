import type React from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { COLORS, FONTS } from "../theme";

const EASE = Easing.bezier(0.16, 1, 0.3, 1);

export type Pan = "left" | "right" | "up" | "down" | "none";

const panOffset = (pan: Pan, p: number) => {
  const d = 26 * p;
  switch (pan) {
    case "left":
      return { x: d, y: 0 };
    case "right":
      return { x: -d, y: 0 };
    case "up":
      return { x: 0, y: d };
    case "down":
      return { x: 0, y: -d };
    default:
      return { x: 0, y: 0 };
  }
};

export const ScreenshotScene: React.FC<{
  src: string;
  durationInFrames: number;
  children?: React.ReactNode;
  zoom?: "in" | "out";
  pan?: Pan;
  textPos?: "bottom" | "top";
  hero?: boolean;
}> = ({
  src,
  durationInFrames,
  children,
  zoom = "in",
  pan = "none",
  textPos = "bottom",
  hero = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Ken Burns across the whole scene
  const p = interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateRight: "clamp",
  });
  const baseScale = hero ? 1.04 : 1.0;
  const amp = hero ? 0.1 : 0.06;
  const kb =
    zoom === "in" ? baseScale + amp * p : baseScale + amp * (1 - p);
  const off = panOffset(pan, p);

  // Entrance
  const enter = spring({
    frame,
    fps,
    config: { damping: 200, mass: 0.7 },
    durationInFrames: 16,
  });
  const enterScale = interpolate(enter, [0, 1], [0.965, 1]);
  const enterOpacity = interpolate(frame, [0, 10], [0, 1], {
    extrapolateRight: "clamp",
  });

  // Text in
  const tEnter = spring({
    frame: frame - 8,
    fps,
    config: { damping: 200, mass: 0.6 },
    durationInFrames: 18,
  });
  const tY = interpolate(tEnter, [0, 1], [28, 0]);
  const tOpacity = interpolate(frame, [8, 22], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg }}>
      {/* ambient glow */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1200px 700px at 50% -10%, rgba(200,214,48,0.10), transparent 60%)",
        }}
      />

      {/* screenshot window */}
      <AbsoluteFill
        style={{ justifyContent: "center", alignItems: "center", padding: 70 }}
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
              "0 2px 10px rgba(0,0,0,0.5), 0 50px 120px rgba(0,0,0,0.55)",
            transform: `scale(${enterScale})`,
            opacity: enterOpacity,
          }}
        >
          <Img
            src={staticFile(`shots/${src}`)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              transform: `scale(${kb}) translate(${off.x}px, ${off.y}px)`,
            }}
          />
        </div>
      </AbsoluteFill>

      {/* text scrim + overlay */}
      {children ? (
        <AbsoluteFill
          style={{
            justifyContent: textPos === "bottom" ? "flex-end" : "flex-start",
            alignItems: "flex-start",
            padding: "0 0 0 0",
          }}
        >
          <div
            style={{
              width: "100%",
              padding: textPos === "bottom" ? "180px 120px 90px" : "90px 120px 180px",
              background:
                textPos === "bottom"
                  ? "linear-gradient(to top, rgba(8,8,10,0.92) 0%, rgba(8,8,10,0.72) 45%, transparent 100%)"
                  : "linear-gradient(to bottom, rgba(8,8,10,0.92) 0%, rgba(8,8,10,0.72) 45%, transparent 100%)",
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

export const Accent: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => <span style={{ color: COLORS.lime }}>{children}</span>;
