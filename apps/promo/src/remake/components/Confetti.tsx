import type React from "react";
import { interpolate, useCurrentFrame } from "remotion";

const COLORS = ["#C8D630", "#A7C957", "#27653D", "#729B81", "#E8F06A", "#F5F5F2"];

const seeded = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const Confetti: React.FC<{
  start: number;
  count?: number;
  originX?: number;
  originY?: number;
}> = ({ start, count = 90, originX = 960, originY = 470 }) => {
  const frame = useCurrentFrame();
  const t = frame - start;
  if (t < 0) return null;

  return (
    <>
      {new Array(count).fill(0).map((_, i) => {
        const angle = seeded(i) * Math.PI * 2;
        const speed = 9 + seeded(i + 50) * 22;
        const vx = Math.cos(angle) * speed * 1.5;
        const vy = Math.sin(angle) * speed - 16;
        const g = 0.6;
        const x = originX + vx * t;
        const y = originY + vy * t + 0.5 * g * t * t;
        const rot = (seeded(i + 9) * 360 + t * (4 + seeded(i + 3) * 8)) % 360;
        const size = 8 + seeded(i + 7) * 12;
        const opacity = interpolate(t, [0, 6, 38, 55], [0, 1, 1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
        const color = COLORS[i % COLORS.length];
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: size,
              height: size * 0.6,
              background: color,
              borderRadius: 2,
              opacity,
              transform: `rotate(${rot}deg)`,
            }}
          />
        );
      })}
    </>
  );
};
