import type React from "react";

export const Cursor: React.FC<{
  x: number;
  y: number;
  pressed?: boolean;
  scale?: number;
}> = ({ x, y, pressed = false, scale = 1 }) => {
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        transform: `scale(${scale * (pressed ? 0.9 : 1)})`,
        transformOrigin: "top left",
        filter: "drop-shadow(0 3px 6px rgba(20,20,60,0.25))",
      }}
    >
      <svg width="38" height="46" viewBox="0 0 28 34" fill="none">
        <path
          d="M5 2 L5 27 L11.5 21 L15.5 30.5 L19.5 28.8 L15.5 19.3 L24 19 Z"
          fill="#0B0B0F"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
