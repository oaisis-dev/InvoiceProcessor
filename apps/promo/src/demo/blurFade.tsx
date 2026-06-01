import type React from "react";
import { AbsoluteFill, interpolate } from "remotion";
import type { TransitionPresentation, TransitionPresentationComponentProps } from "@remotion/transitions";
import { BEZIER } from "./ease";

type Props = { maxBlur: number };

const BlurFadePresentation: React.FC<
  TransitionPresentationComponentProps<Props>
> = ({ children, presentationProgress, presentationDirection, passedProps }) => {
  const { maxBlur } = passedProps;
  const eased = interpolate(presentationProgress, [0, 1], [0, 1], { easing: BEZIER });

  // entering scene fades/sharpens in; exiting scene fades/blurs out
  const isEntering = presentationDirection === "entering";
  const opacity = isEntering ? eased : 1 - eased;
  const blur = (isEntering ? 1 - eased : eased) * maxBlur;

  return (
    <AbsoluteFill style={{ opacity, filter: `blur(${blur}px)` }}>
      {children}
    </AbsoluteFill>
  );
};

export const blurFade = (maxBlur = 7): TransitionPresentation<Props> => ({
  component: BlurFadePresentation,
  props: { maxBlur },
});
