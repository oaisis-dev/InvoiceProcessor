import type React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { ease } from "../demo/ease";

export const PopText: React.FC<{
  children: React.ReactNode;
  delay?: number;
  duration?: number;
  from?: number;
  style?: React.CSSProperties;
}> = ({ children, delay = 0, duration = 24, from = 34, style }) => {
  const frame = useCurrentFrame();
  const p = ease(frame, delay, duration);

  const opacity = interpolate(p, [0, 0.5], [0, 1], { extrapolateRight: "clamp" });
  const translateY = interpolate(p, [0, 1], [from, 0]);
  const scale = interpolate(p, [0, 1], [0.96, 1]);

  return (
    <div
      style={{
        opacity,
        transform: `translateY(${translateY}px) scale(${scale})`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export const WordsPop: React.FC<{
  text: string;
  delay?: number;
  stagger?: number;
  style?: React.CSSProperties;
  highlight?: string;
  highlightColor?: string;
}> = ({ text, delay = 0, stagger = 4, style, highlight, highlightColor }) => {
  const words = text.split(" ");
  return (
    <div
      style={{ display: "flex", flexWrap: "wrap", gap: "0 0.28em", ...style }}
    >
      {words.map((w, i) => {
        const isHi = highlight && w.replace(/[.,]/g, "") === highlight;
        return (
          <PopText
            // biome-ignore lint/suspicious/noArrayIndexKey: static word list
            key={i}
            delay={delay + i * stagger}
            style={{ color: isHi ? highlightColor : undefined }}
          >
            {w}
          </PopText>
        );
      })}
    </div>
  );
};
