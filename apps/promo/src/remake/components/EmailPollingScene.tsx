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
import { Accent } from "./ScreenshotScene";
import { COLORS, FONTS } from "../theme";

const EASE = Easing.bezier(0.16, 1, 0.3, 1);

const INCOMING = [
  { vendor: "Sysco North Texas", amount: "$5,266.60" },
  { vendor: "American Waste Removal", amount: "$188.42" },
  { vendor: "Segovia Distributing", amount: "$290.34" },
];

const Toast: React.FC<{ vendor: string; amount: string; delay: number }> = ({
  vendor,
  amount,
  delay,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({
    frame: frame - delay,
    fps,
    config: { damping: 18, mass: 0.6, stiffness: 130 },
  });
  const x = interpolate(s, [0, 1], [80, 0]);
  const opacity = interpolate(frame, [delay, delay + 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "18px 24px",
        borderRadius: 16,
        background: "rgba(16,16,20,0.82)",
        backdropFilter: "blur(14px)",
        border: `1px solid ${COLORS.borderLime}`,
        boxShadow: "0 18px 50px rgba(0,0,0,0.5)",
        transform: `translateX(${x}px)`,
        opacity,
        width: 420,
      }}
    >
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: 10,
          background: "rgba(200,214,48,0.16)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M3 6 L12 13 L21 6 M3 6 H21 V18 H3 Z"
            stroke={COLORS.lime}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div style={{ flex: 1 }}>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 24,
            fontWeight: 600,
            color: COLORS.ink,
            letterSpacing: -0.4,
          }}
        >
          {vendor}
        </div>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 19,
            fontWeight: 500,
            color: COLORS.muted,
          }}
        >
          New invoice · {amount}
        </div>
      </div>
      <div
        style={{
          fontFamily: FONTS.sans,
          fontSize: 16,
          fontWeight: 600,
          color: COLORS.lime,
        }}
      >
        captured
      </div>
    </div>
  );
};

export const EmailPollingScene: React.FC<{ durationInFrames: number }> = ({
  durationInFrames,
}) => {
  const frame = useCurrentFrame();

  const enterOpacity = interpolate(frame, [0, 10], [0, 1], {
    extrapolateRight: "clamp",
  });
  const enterScale = interpolate(frame, [0, 16], [0.965, 1], {
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const kb = 1.0 + 0.05 * interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateRight: "clamp",
  });
  const flyP = interpolate(frame, [0, 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });
  const exitFade = interpolate(
    frame,
    [durationInFrames - 16, durationInFrames],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  // polling ring loops every 30 frames
  const ringP = (frame % 30) / 30;
  const ringDash = 2 * Math.PI * 13;
  const pulse = 0.5 + 0.5 * Math.sin(frame / 5);

  const tEnter = interpolate(frame, [10, 24], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg, opacity: exitFade }}>
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1200px 700px at 50% -10%, rgba(200,214,48,0.10), transparent 60%)",
        }}
      />

      {/* window */}
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          padding: 70,
          perspective: 1800,
        }}
      >
        <div
          style={{
            position: "relative",
            width: 1660,
            height: 880,
            borderRadius: 22,
            overflow: "hidden",
            background: COLORS.surface,
            border: `1px solid ${COLORS.border}`,
            boxShadow: "0 2px 10px rgba(0,0,0,0.5), 0 50px 120px rgba(0,0,0,0.55)",
            transformStyle: "preserve-3d",
            transform: `translate3d(${(1 - flyP) * 420}px, 0, ${
              (1 - flyP) * -340
            }px) rotateY(${(1 - flyP) * 20}deg) scale(${enterScale})`,
            opacity: enterOpacity,
          }}
        >
          <Img
            src={staticFile("shots/email-inbox-invoice-preview.png")}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              transform: `scale(${kb})`,
            }}
          />

          {/* Auto-sync status pill */}
          <div
            style={{
              position: "absolute",
              top: 28,
              right: 28,
              display: "flex",
              alignItems: "center",
              gap: 14,
              padding: "14px 22px",
              borderRadius: 999,
              background: "rgba(16,16,20,0.85)",
              backdropFilter: "blur(14px)",
              border: `1px solid ${COLORS.borderLime}`,
              opacity: enterOpacity,
            }}
          >
            <svg width="30" height="30" viewBox="0 0 30 30">
              <circle
                cx="15"
                cy="15"
                r="13"
                fill="none"
                stroke="rgba(200,214,48,0.18)"
                strokeWidth="3"
              />
              <circle
                cx="15"
                cy="15"
                r="13"
                fill="none"
                stroke={COLORS.lime}
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={ringDash}
                strokeDashoffset={ringDash * (1 - ringP)}
                transform="rotate(-90 15 15)"
              />
            </svg>
            <div
              style={{
                fontFamily: FONTS.sans,
                fontSize: 22,
                fontWeight: 600,
                color: COLORS.ink,
                letterSpacing: -0.3,
              }}
            >
              Inbox connected · Auto-sync
            </div>
            <div
              style={{
                width: 12,
                height: 12,
                borderRadius: 999,
                background: COLORS.lime,
                opacity: 0.4 + pulse * 0.6,
                boxShadow: `0 0 ${8 + pulse * 12}px ${COLORS.lime}`,
              }}
            />
          </div>

          {/* Incoming invoice toasts */}
          <div
            style={{
              position: "absolute",
              top: 110,
              right: 28,
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            {INCOMING.map((it, i) => (
              <Toast
                key={i}
                vendor={it.vendor}
                amount={it.amount}
                delay={24 + i * 16}
              />
            ))}
          </div>
        </div>
      </AbsoluteFill>

      {/* text scrim */}
      <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "flex-start" }}>
        <div
          style={{
            width: "100%",
            padding: "180px 120px 90px",
            background:
              "linear-gradient(to top, rgba(8,8,10,0.92) 0%, rgba(8,8,10,0.72) 45%, transparent 100%)",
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
              transform: `translateY(${(1 - tEnter) * 28}px)`,
              opacity: tEnter,
            }}
          >
            OAISIS polls your inbox <Accent>automatically</Accent> — new invoices
            captured the moment they arrive.
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
