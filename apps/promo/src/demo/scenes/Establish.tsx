import type React from "react";
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Background } from "../../components/Background";
import { BrowserFrame } from "../../components/BrowserFrame";
import { APP, FONTS } from "../../theme";
import { ease } from "../ease";

// Brief real-screenshot beat that establishes the actual screen,
// before the rebuilt/animated version takes over the motion.
export const Establish: React.FC<{ src: string; label: string; width?: number }> = ({
  src,
  label,
  width = 1340,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const inP = ease(frame, 0, 18);
  const y = interpolate(inP, [0, 1], [40, 0]);
  const kb = interpolate(frame, [0, durationInFrames], [1, 1.05], { extrapolateRight: "clamp" });
  const labelP = ease(frame, 6, 18);

  return (
    <AbsoluteFill style={{ background: APP.bg, alignItems: "center", justifyContent: "center" }}>
      <Background dark />
      <div style={{ opacity: labelP, transform: `translateY(${interpolate(labelP, [0, 1], [14, 0])}px)`, marginBottom: 26 }}>
        <span
          style={{
            fontFamily: FONTS.ui,
            fontSize: 22,
            fontWeight: 600,
            letterSpacing: 3,
            textTransform: "uppercase",
            color: APP.lime,
            border: `1px solid rgba(200,214,48,0.35)`,
            borderRadius: 999,
            padding: "8px 22px",
          }}
        >
          {label}
        </span>
      </div>
      <div style={{ opacity: inP, transform: `translateY(${y}px)` }}>
        <BrowserFrame width={width}>
          <div style={{ overflow: "hidden" }}>
            <Img
              src={staticFile(`shots/${src}.png`)}
              style={{ width: "100%", display: "block", transform: `scale(${kb})` }}
            />
          </div>
        </BrowserFrame>
      </div>
    </AbsoluteFill>
  );
};
