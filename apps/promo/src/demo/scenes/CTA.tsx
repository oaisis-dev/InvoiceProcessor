import type React from "react";
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { Background } from "../../components/Background";
import { PopText } from "../../components/PopText";
import { Spark } from "../../components/Spark";
import { APP, FONTS } from "../../theme";
import { ease } from "../ease";

export const CTA: React.FC = () => {
  const frame = useCurrentFrame();
  const pop = ease(frame, 0, 26);
  const glow = interpolate(frame % 50, [0, 25, 50], [0.4, 1, 0.4]);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", background: APP.bg }}>
      <Background dark />
      <div
        style={{
          transform: `scale(${pop})`,
          filter: `drop-shadow(0 0 ${24 * glow}px rgba(200,214,48,0.7))`,
        }}
      >
        <Spark size={104} color={APP.lime} />
      </div>
      <PopText
        delay={14}
        style={{ marginTop: 28, background: "#fff", padding: "16px 28px", borderRadius: 14 }}
      >
        <Img src={staticFile("lockup.svg")} style={{ width: 300 }} />
      </PopText>
      <PopText
        delay={24}
        style={{
          marginTop: 40,
          fontFamily: FONTS.serif,
          fontSize: 72,
          color: "#fff",
          textAlign: "center",
        }}
      >
        Stop paying people to type.
      </PopText>
      <PopText
        delay={36}
        style={{
          marginTop: 36,
          display: "flex",
          alignItems: "center",
          gap: 18,
        }}
      >
        <span
          style={{
            fontFamily: FONTS.ui,
            fontSize: 28,
            fontWeight: 700,
            color: APP.limeText,
            background: APP.lime,
            padding: "18px 40px",
            borderRadius: 999,
          }}
        >
          Start free — 10 invoices / month
        </span>
        <span style={{ fontFamily: FONTS.ui, fontSize: 28, color: APP.text }}>invoice.openoaisis.com</span>
      </PopText>
    </AbsoluteFill>
  );
};
