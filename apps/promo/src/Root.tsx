import type React from "react";
import { Composition } from "remotion";
import { DemoVideo } from "./DemoVideo";
import { PromoVideo } from "./PromoVideo";
import { VIDEO } from "./theme";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="DemoVideo"
        component={DemoVideo}
        durationInFrames={2087}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="PromoVideo"
        component={PromoVideo}
        durationInFrames={1628}
        fps={VIDEO.fps}
        width={VIDEO.width}
        height={VIDEO.height}
      />
    </>
  );
};
