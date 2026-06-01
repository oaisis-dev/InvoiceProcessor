import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Background } from "../../components/Background";
import { PopText } from "../../components/PopText";
import { APP, FONTS } from "../../theme";
import { STATS } from "../data";
import { ease } from "../ease";

export const Proof: React.FC = () => {
  const frame = useCurrentFrame();

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", background: APP.bg, padding: 100 }}>
      <Background dark />
      <PopText
        delay={0}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 70,
          color: "#fff",
          textAlign: "center",
          marginBottom: 56,
        }}
      >
        From <span style={{ color: APP.muted }}>30–60 days</span> to a{" "}
        <span style={{ color: APP.lime }}>single afternoon.</span>
      </PopText>
      <div style={{ display: "flex", gap: 24 }}>
        {STATS.map((s, i) => {
          const p = ease(frame, 16 + i * 7, 22);
          return (
            <div
              key={s.label}
              style={{
                width: 320,
                background: APP.surface,
                border: `1px solid ${APP.border}`,
                borderRadius: 18,
                padding: "34px 24px",
                textAlign: "center",
                opacity: p,
                transform: `translateY(${interpolate(p, [0, 1], [30, 0])}px) scale(${interpolate(p, [0, 1], [0.92, 1])})`,
              }}
            >
              <div style={{ fontFamily: FONTS.serif, fontSize: 58, color: APP.lime, lineHeight: 1 }}>{s.value}</div>
              <div style={{ fontFamily: FONTS.ui, fontSize: 19, color: APP.muted, marginTop: 12 }}>{s.label}</div>
            </div>
          );
        })}
      </div>
      <PopText
        delay={50}
        style={{
          marginTop: 50,
          fontFamily: FONTS.ui,
          fontSize: 26,
          color: APP.text,
          textAlign: "center",
        }}
      >
        The 10-Hour Promise: save 10 hours in 30 days, or your first month is free.
      </PopText>
    </AbsoluteFill>
  );
};
