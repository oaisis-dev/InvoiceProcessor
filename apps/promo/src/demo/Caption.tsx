import type React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { APP, FONTS } from "../theme";
import { ease } from "./ease";

export const Caption: React.FC<{
  children: React.ReactNode;
  delay?: number;
}> = ({ children, delay = 6 }) => {
  const frame = useCurrentFrame();
  const p = ease(frame, delay, 24);
  const y = interpolate(p, [0, 1], [26, 0]);

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 54,
        display: "flex",
        justifyContent: "center",
        opacity: p,
        transform: `translateY(${y}px)`,
        zIndex: 50,
      }}
    >
      <div
        style={{
          maxWidth: 1180,
          textAlign: "center",
          background: "rgba(10,10,7,0.72)",
          border: `1px solid ${APP.border}`,
          backdropFilter: "blur(8px)",
          borderRadius: 16,
          padding: "16px 34px",
          fontFamily: FONTS.ui,
          fontSize: 30,
          fontWeight: 500,
          color: APP.text,
          lineHeight: 1.3,
        }}
      >
        {children}
      </div>
    </div>
  );
};
