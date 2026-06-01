import { Easing, interpolate } from "remotion";

// One curve everywhere — cubic-bezier(0.22, 1, 0.36, 1).
export const BEZIER = Easing.bezier(0.22, 1, 0.36, 1);

// Eased 0→1 progress starting at `delay`, over `duration` frames.
export const ease = (frame: number, delay = 0, duration = 22): number =>
  interpolate(frame, [delay, delay + duration], [0, 1], {
    easing: BEZIER,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

// Eased value between two numbers.
export const easeTo = (
  frame: number,
  delay: number,
  from: number,
  to: number,
  duration = 22,
): number => interpolate(ease(frame, delay, duration), [0, 1], [from, to]);
