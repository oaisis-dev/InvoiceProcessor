import type React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";

const EASE = Easing.bezier(0.16, 1, 0.3, 1);

export const AnimatedText: React.FC<{
  children: React.ReactNode;
  appearAt?: number;
  disappearAt?: number;
  fromY?: number;
  style?: React.CSSProperties;
}> = ({ children, appearAt = 0, disappearAt, fromY = 26, style }) => {
  const frame = useCurrentFrame();

  const enter = interpolate(frame, [appearAt, appearAt + 14], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE,
  });

  const exit = disappearAt
    ? interpolate(frame, [disappearAt, disappearAt + 12], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: EASE,
      })
    : 0;

  const opacity = enter * (1 - exit);
  const translateY = (1 - enter) * fromY - exit * fromY;

  return (
    <div
      style={{ opacity, transform: `translateY(${translateY}px)`, ...style }}
    >
      {children}
    </div>
  );
};
