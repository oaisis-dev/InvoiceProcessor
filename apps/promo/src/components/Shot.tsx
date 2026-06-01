import type React from "react";
import { Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { ease } from "../demo/ease";
import { BrowserFrame } from "./BrowserFrame";

export const Shot: React.FC<{
  src: string;
  width?: number;
  zoom?: number;
  panX?: number;
  panY?: number;
}> = ({ src, width = 1500, zoom = 1.08, panX = 0, panY = -2 }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const enter = ease(frame, 0, 26);
  const opacity = interpolate(enter, [0, 1], [0, 1]);
  const enterY = interpolate(enter, [0, 1], [50, 0]);
  const enterScale = interpolate(enter, [0, 1], [0.94, 1]);

  const p = interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateRight: "clamp",
  });
  const kbScale = interpolate(p, [0, 1], [1, zoom]);
  const tx = interpolate(p, [0, 1], [0, panX]);
  const ty = interpolate(p, [0, 1], [0, panY]);

  return (
    <div style={{ opacity, transform: `translateY(${enterY}px) scale(${enterScale})` }}>
      <BrowserFrame width={width}>
        <div style={{ overflow: "hidden" }}>
          <Img
            src={staticFile(`shots/${src}.png`)}
            style={{
              width: "100%",
              display: "block",
              transform: `scale(${kbScale}) translate(${tx}%, ${ty}%)`,
            }}
          />
        </div>
      </BrowserFrame>
    </div>
  );
};
