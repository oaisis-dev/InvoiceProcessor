import type React from "react";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { COLORS, FONTS } from "../theme";

const EASE = Easing.bezier(0.16, 1, 0.3, 1);

const Card: React.FC<{
  value: React.ReactNode;
  label: string;
  delay: number;
}> = ({ value, label, delay }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({
    frame: frame - delay,
    fps,
    config: { damping: 18, mass: 0.7, stiffness: 120 },
  });
  const y = interpolate(s, [0, 1], [60, 0]);
  const opacity = interpolate(frame, [delay, delay + 12], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <div
      style={{
        flex: 1,
        height: 420,
        borderRadius: 28,
        background: COLORS.surfaceCard,
        backdropFilter: "blur(12px)",
        border: `1px solid ${COLORS.border}`,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06), 0 30px 80px rgba(0,0,0,0.4)",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        gap: 22,
        transform: `translateY(${y}px)`,
        opacity,
      }}
    >
      <div
        style={{
          fontFamily: FONTS.sans,
          fontSize: 120,
          fontWeight: 800,
          letterSpacing: -4,
          color: COLORS.lime,
          lineHeight: 1,
        }}
      >
        {value}
      </div>
      <div
        style={{
          fontFamily: FONTS.sans,
          fontSize: 30,
          fontWeight: 500,
          letterSpacing: -0.5,
          color: COLORS.muted,
          textAlign: "center",
          maxWidth: 360,
        }}
      >
        {label}
      </div>
    </div>
  );
};

export const MetricsScene: React.FC = () => {
  const frame = useCurrentFrame();

  const invoices = Math.round(
    interpolate(frame, [12, 60], [0, 20000], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: EASE,
    }),
  );
  const acc = Math.round(
    interpolate(frame, [20, 64], [0, 95], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: EASE,
    }),
  );

  const headOpacity = interpolate(frame, [0, 14], [0, 1], {
    extrapolateRight: "clamp",
  });
  const headY = interpolate(frame, [0, 18], [24, 0], {
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const subOpacity = interpolate(frame, [70, 86], [0, 1], {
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
            "radial-gradient(1100px 700px at 50% 8%, rgba(200,214,48,0.12), transparent 60%)",
        }}
      />
      <div
        style={{
          fontFamily: FONTS.sans,
          fontSize: 40,
          fontWeight: 600,
          letterSpacing: -1,
          color: COLORS.inkSoft,
          marginBottom: 56,
          opacity: headOpacity,
          transform: `translateY(${headY}px)`,
        }}
      >
        Weeks of backlog, done in minutes.
      </div>

      <div
        style={{
          display: "flex",
          gap: 36,
          width: 1640,
        }}
      >
        <Card
          value={`${invoices.toLocaleString("en-US")}+`}
          label="Invoices processed"
          delay={10}
        />
        <Card value={`${acc}%`} label="Extraction accuracy" delay={18} />
        <Card
          value={
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 6,
                lineHeight: 1,
              }}
            >
              <span
                style={{
                  fontSize: 58,
                  fontWeight: 700,
                  letterSpacing: -2,
                  color: COLORS.greenSage,
                }}
              >
                Weeks
              </span>
              <svg width="44" height="44" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 4 V20 M5 13 L12 20 L19 13"
                  stroke={COLORS.lime}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span
                style={{
                  fontSize: 96,
                  fontWeight: 800,
                  letterSpacing: -3,
                  color: COLORS.lime,
                }}
              >
                Minutes
              </span>
            </div>
          }
          label="Processing time"
          delay={26}
        />
      </div>

      <div
        style={{
          marginTop: 56,
          fontFamily: FONTS.sans,
          fontSize: 30,
          fontWeight: 500,
          letterSpacing: -0.5,
          color: COLORS.muted,
          opacity: subOpacity,
        }}
      >
        Built for restaurant accounting teams.
      </div>
    </AbsoluteFill>
  );
};
