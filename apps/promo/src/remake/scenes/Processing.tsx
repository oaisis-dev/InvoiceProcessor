import type React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { Confetti } from "../components/Confetti";
import { COLORS, FONTS } from "../theme";

const EASE = Easing.bezier(0.16, 1, 0.3, 1);
const BAR_W = 1120;

export const Processing: React.FC<{ durationInFrames: number }> = () => {
  const frame = useCurrentFrame();

  const pct = interpolate(frame, [6, 64], [38, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.4, 0, 0.2, 1),
  });
  const shown = Math.round(pct);

  const collapse = interpolate(frame, [66, 82], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const barWidth = interpolate(collapse, [0, 1], [BAR_W, 150]);
  const barOpacity = interpolate(frame, [80, 90], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const checkScale = interpolate(frame, [86, 104], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.34, 1.56, 0.64, 1),
  });
  const numberOpacity = interpolate(frame, [74, 86], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const enter = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bg,
        justifyContent: "center",
        alignItems: "center",
        opacity: enter,
      }}
    >
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1100px 700px at 50% 30%, rgba(200,214,48,0.12), transparent 60%)",
        }}
      />

      <div
        style={{
          position: "absolute",
          top: 372,
          fontFamily: FONTS.sans,
          fontSize: 30,
          fontWeight: 500,
          color: COLORS.muted,
          opacity: numberOpacity,
        }}
      >
        Processing invoices end to end
      </div>

      <div
        style={{
          position: "absolute",
          top: 430,
          fontFamily: FONTS.sans,
          fontSize: 92,
          fontWeight: 800,
          letterSpacing: -3,
          opacity: numberOpacity,
        }}
      >
        <span style={{ color: COLORS.lime }}>{shown}</span>
        <span style={{ color: COLORS.dim }}>/100</span>
      </div>

      <div
        style={{
          position: "absolute",
          top: 572,
          width: barWidth,
          height: 30,
          borderRadius: 999,
          background: "rgba(200,214,48,0.12)",
          overflow: "hidden",
          opacity: barOpacity,
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            borderRadius: 999,
            background: "linear-gradient(90deg, #3A4D14 0%, #8FA52A 45%, #C8D630 100%)",
          }}
        />
      </div>

      <div
        style={{
          position: "absolute",
          top: 488,
          transform: `scale(${checkScale})`,
          opacity: checkScale,
        }}
      >
        <div
          style={{
            width: 130,
            height: 130,
            borderRadius: 999,
            background: "rgba(200,214,48,0.12)",
            border: `1px solid ${COLORS.borderLime}`,
            boxShadow: "0 20px 60px rgba(200,214,48,0.25)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg width="62" height="62" viewBox="0 0 24 24" fill="none">
            <path
              d="M5 12.5 L10 17.5 L19 7"
              stroke={COLORS.lime}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          top: 648,
          fontFamily: FONTS.sans,
          fontSize: 60,
          fontWeight: 700,
          letterSpacing: -2,
          color: COLORS.ink,
          opacity: interpolate(frame, [98, 112], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      >
        Weeks of work, <span style={{ color: COLORS.lime }}>done in minutes.</span>
      </div>

      <Confetti start={92} originX={960} originY={500} />
    </AbsoluteFill>
  );
};
