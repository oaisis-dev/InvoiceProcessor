import type React from "react";
import { Img, staticFile } from "remotion";

export const ScreenCard: React.FC<{
  src: string;
  width: number;
  height: number;
  radius?: number;
  style?: React.CSSProperties;
}> = ({ src, width, height, radius = 22, style }) => {
  return (
    <div
      style={{
        width,
        height,
        borderRadius: radius,
        overflow: "hidden",
        background: "#0B0B0F",
        border: "1px solid rgba(255,255,255,0.10)",
        boxShadow:
          "0 2px 8px rgba(20,20,60,0.10), 0 30px 80px rgba(30,30,80,0.18)",
        ...style,
      }}
    >
      <Img
        src={staticFile(`shots/${src}`)}
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </div>
  );
};
