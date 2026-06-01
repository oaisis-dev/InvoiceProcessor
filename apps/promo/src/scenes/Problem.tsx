import type React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Background } from "../components/Background";
import { PopText } from "../components/PopText";
import { COLORS, FONTS } from "../theme";

const Step: React.FC<{ label: string; delay: number }> = ({ label, delay }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - delay, fps, config: { damping: 16 } });
  return (
    <div
      style={{
        opacity: p,
        transform: `translateX(${interpolate(p, [0, 1], [-30, 0])}px)`,
        fontFamily: FONTS.sans,
        fontSize: 34,
        color: "#8a8a82",
        display: "flex",
        alignItems: "center",
        gap: 16,
        margin: "10px 0",
      }}
    >
      <span style={{ color: "#55554f" }}>—</span> {label}
    </div>
  );
};

export const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const count = Math.round(
    interpolate(spring({ frame: frame - 90, fps, config: { damping: 30 } }), [0, 1], [0, 60]),
  );

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: "0 160px",
      }}
    >
      <Background dark />
      <PopText
        delay={0}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 64,
          color: "#fff",
          textAlign: "center",
          marginBottom: 44,
        }}
      >
        Today, an invoice arrives and then it <span style={{ color: "#8a8a82" }}>waits.</span>
      </PopText>
      <div style={{ marginBottom: 50 }}>
        <Step label="Shipped to external accounting" delay={26} />
        <Step label="Audited, reviewed, line items keyed by hand" delay={40} />
        <Step label="Reconciled against your GL mapping" delay={54} />
      </div>
      <PopText delay={84} style={{ textAlign: "center" }}>
        <div style={{ fontFamily: FONTS.serif, fontSize: 170, color: COLORS.warning, lineHeight: 1 }}>
          {count}
        </div>
        <div style={{ fontFamily: FONTS.sans, fontSize: 34, letterSpacing: 4, color: "#8a8a82", textTransform: "uppercase" }}>
          days to close the books
        </div>
      </PopText>
    </AbsoluteFill>
  );
};
