import type React from "react";
import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useVideoConfig } from "remotion";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import "./fonts";
import { APP } from "./theme";
import { blurFade } from "./demo/blurFade";
import { Grain } from "./demo/Grain";
import { Breadth } from "./demo/scenes/Breadth";
import { BrandIntro } from "./demo/scenes/BrandIntro";
import { CTA } from "./demo/scenes/CTA";
import { Establish } from "./demo/scenes/Establish";
import { Export } from "./demo/scenes/Export";
import { Extract } from "./demo/scenes/Extract";
import { Home } from "./demo/scenes/Home";
import { Pain } from "./demo/scenes/Pain";
import { Proof } from "./demo/scenes/Proof";
import { Upload } from "./demo/scenes/Upload";
import { Validate } from "./demo/scenes/Validate";

// Placeholder layered audio (synthesized, royalty-free). Swap in your own
// soundtrack at public/music.mp3 and flip USER_MUSIC → true.
const PLACEHOLDER_AUDIO = true;
const USER_MUSIC = false;

const T = 24;
const xfade = () => ({ presentation: blurFade(7), timing: linearTiming({ durationInFrames: T }) });

const Sfx: React.FC<{ from: number; src: string; volume?: number }> = ({ from, src, volume = 0.5 }) => (
  <Sequence from={from} durationInFrames={90}>
    <Audio src={staticFile(`audio/${src}`)} volume={volume} />
  </Sequence>
);

const Layers: React.FC = () => {
  const { durationInFrames, fps } = useVideoConfig();
  return (
    <>
      {USER_MUSIC && (
        <Audio
          src={staticFile("music.mp3")}
          volume={(f) =>
            interpolate(f, [0, fps, durationInFrames - fps * 2, durationInFrames], [0, 0.4, 0.4, 0], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            })
          }
        />
      )}
      {PLACEHOLDER_AUDIO && (
        <>
          <Audio
            src={staticFile("audio/music-bed.mp3")}
            volume={(f) =>
              interpolate(f, [0, fps, durationInFrames - fps * 3, durationInFrames], [0, 0.16, 0.16, 0], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              })
            }
          />
          {/* whoosh on chapter cuts */}
          <Sfx from={141} src="sfx-whoosh.mp3" volume={0.45} />
          <Sfx from={212} src="sfx-whoosh.mp3" volume={0.4} />
          <Sfx from={418} src="sfx-whoosh.mp3" volume={0.45} />
          <Sfx from={1475} src="sfx-whoosh.mp3" volume={0.45} />
          <Sfx from={1701} src="sfx-whoosh.mp3" volume={0.4} />
          {/* diegetic interaction clicks */}
          <Sfx from={575} src="sfx-click.mp3" volume={0.5} />
          <Sfx from={1307} src="sfx-click.mp3" volume={0.5} />
          {/* CTA accent */}
          <Sfx from={1892} src="sfx-cta.mp3" volume={0.55} />
        </>
      )}
    </>
  );
};

export const DemoVideo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: APP.bg }}>
      <Layers />
      <TransitionSeries>
        <TransitionSeries.Sequence durationInFrames={165}>
          <Pain />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={95}>
          <BrandIntro />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={230}>
          <Home />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={85}>
          <Establish src="upload-invoices-modal" label="Upload" />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={220}>
          <Upload />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={85}>
          <Establish src="invoice-review-header-summary" label="Review" />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={270}>
          <Extract />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={85}>
          <Establish src="invoice-review-line-items" label="Line items" />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={240}>
          <Validate />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={240}>
          <Export />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={250}>
          <Breadth />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={215}>
          <Proof />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...xfade()} />

        <TransitionSeries.Sequence durationInFrames={195}>
          <CTA />
        </TransitionSeries.Sequence>
      </TransitionSeries>
      <Grain />
    </AbsoluteFill>
  );
};
