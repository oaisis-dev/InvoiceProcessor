import type React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { BEZIER } from "./ease";

type Key = { f: number; x: number; y: number };

export const Cursor: React.FC<{ keys: Key[]; clickAt?: number[] }> = ({
  keys,
  clickAt = [],
}) => {
  const frame = useCurrentFrame();

  const xs = keys.map((k) => k.x);
  const ys = keys.map((k) => k.y);
  const fs = keys.map((k) => k.f);
  const x = interpolate(frame, fs, xs, { easing: BEZIER, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const y = interpolate(frame, fs, ys, { easing: BEZIER, extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const click = clickAt.reduce((acc, c) => {
    // quick triangle pulse over 16 frames, eased
    const local = (frame - c) / 16;
    const pulse = local < 0 || local > 1 ? 0 : interpolate(local, [0, 0.5, 1], [0, 1, 0], { easing: BEZIER });
    return Math.max(acc, pulse);
  }, 0);

  return (
    <div style={{ position: "absolute", left: x, top: y, zIndex: 60, pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          left: -18,
          top: -18,
          width: 36,
          height: 36,
          borderRadius: "50%",
          background: "rgba(200,214,48,0.35)",
          transform: `scale(${0.4 + click * 1.4})`,
          opacity: click,
        }}
      />
      <svg width="26" height="26" viewBox="0 0 24 24" style={{ filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.5))" }}>
        <path d="M5 3l15 9-6 1.5L11 20 5 3z" fill="#fff" stroke="#111" strokeWidth="1" strokeLinejoin="round" />
      </svg>
    </div>
  );
};
