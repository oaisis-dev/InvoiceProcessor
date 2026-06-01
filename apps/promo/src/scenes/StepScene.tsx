import type React from "react";
import { AbsoluteFill, Sequence, useVideoConfig } from "remotion";
import { Background } from "../components/Background";
import { PopText } from "../components/PopText";
import { Shot } from "../components/Shot";
import { COLORS, FONTS } from "../theme";

export const StepScene: React.FC<{
  step: string;
  title: string;
  subtitle: string;
  shots: { src: string; panX?: number; panY?: number }[];
}> = ({ step, title, subtitle, shots }) => {
  const { durationInFrames } = useVideoConfig();
  const per = Math.floor(durationInFrames / shots.length);

  return (
    <AbsoluteFill style={{ flexDirection: "row", alignItems: "center" }}>
      <Background dark />
      <div style={{ width: 520, paddingLeft: 110, paddingRight: 30 }}>
        <PopText delay={2}>
          <div
            style={{
              fontFamily: FONTS.serif,
              fontSize: 150,
              color: COLORS.lime,
              lineHeight: 1,
              filter: "drop-shadow(0 0 30px rgba(200,214,48,0.35))",
            }}
          >
            {step}
          </div>
        </PopText>
        <PopText
          delay={10}
          style={{
            fontFamily: FONTS.sans,
            fontSize: 56,
            fontWeight: 700,
            color: "#fff",
            lineHeight: 1.05,
            marginTop: 16,
          }}
        >
          {title}
        </PopText>
        <PopText
          delay={18}
          style={{
            fontFamily: FONTS.sans,
            fontSize: 27,
            color: "#9a9a90",
            lineHeight: 1.45,
            marginTop: 22,
          }}
        >
          {subtitle}
        </PopText>
      </div>
      <div
        style={{
          flex: 1,
          height: "100%",
          position: "relative",
          display: "flex",
          alignItems: "center",
          paddingRight: 90,
        }}
      >
        {shots.map((s, i) => (
          <Sequence
            // biome-ignore lint/suspicious/noArrayIndexKey: static shot list
            key={i}
            from={i * per}
            durationInFrames={i === shots.length - 1 ? durationInFrames : per + 14}
          >
            <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
              <Shot src={s.src} width={1180} panX={s.panX} panY={s.panY} />
            </AbsoluteFill>
          </Sequence>
        ))}
      </div>
    </AbsoluteFill>
  );
};
