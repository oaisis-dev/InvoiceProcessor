import type React from "react";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { OaisisLogo } from "../components/OaisisLogo";
import { COLORS, FONTS } from "../theme";

const EASE = Easing.bezier(0.16, 1, 0.3, 1);

export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoS = spring({ frame, fps, config: { damping: 18, mass: 0.8 } });
  const logoScale = interpolate(logoS, [0, 1], [0.88, 1]);
  const logoOpacity = interpolate(frame, [0, 14], [0, 1], {
    extrapolateRight: "clamp",
  });

  const line1 = interpolate(frame, [34, 50], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const line2 = interpolate(frame, [50, 66], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const cta = spring({
    frame: frame - 78,
    fps,
    config: { damping: 16, mass: 0.6 },
  });
  const ctaScale = interpolate(cta, [0, 1], [0.9, 1]);
  const domainOpacity = interpolate(frame, [96, 112], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const sceneIn = interpolate(frame, [0, 12], [0, 1], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bg,
        justifyContent: "center",
        alignItems: "center",
        opacity: sceneIn,
      }}
    >
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1100px 700px at 50% 38%, rgba(39,101,61,0.18), transparent 62%)",
        }}
      />

      <div
        style={{
          transform: `scale(${logoScale})`,
          opacity: logoOpacity,
          marginBottom: 70,
        }}
      >
        <OaisisLogo markSize={120} fontSize={86} />
      </div>

      <div
        style={{
          fontFamily: FONTS.sans,
          fontSize: 46,
          fontWeight: 600,
          letterSpacing: -1.4,
          color: COLORS.ink,
          textAlign: "center",
          lineHeight: 1.18,
        }}
      >
        <div
          style={{
            opacity: line1,
            transform: `translateY(${(1 - line1) * 16}px)`,
          }}
        >
          From invoice to accounting system.
        </div>
        <div
          style={{
            opacity: line2,
            transform: `translateY(${(1 - line2) * 16}px)`,
            color: COLORS.lime,
          }}
        >
          Automatically.
        </div>
      </div>

      <div
        style={{
          marginTop: 64,
          transform: `scale(${ctaScale})`,
          opacity: cta,
          padding: "24px 52px",
          borderRadius: 999,
          background: COLORS.lime,
          color: COLORS.limeText,
          fontFamily: FONTS.sans,
          fontSize: 32,
          fontWeight: 700,
          letterSpacing: -0.5,
          boxShadow: "0 20px 60px rgba(200,214,48,0.28)",
        }}
      >
        Book a demo
      </div>

      <div
        style={{
          marginTop: 34,
          fontFamily: FONTS.sans,
          fontSize: 30,
          fontWeight: 500,
          letterSpacing: 0.4,
          color: COLORS.muted,
          opacity: domainOpacity,
        }}
      >
        invoice.openoaisis.com
      </div>
    </AbsoluteFill>
  );
};
