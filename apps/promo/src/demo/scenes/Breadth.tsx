import type React from "react";
import { AbsoluteFill, Sequence, useVideoConfig } from "remotion";
import { Background } from "../../components/Background";
import { PopText } from "../../components/PopText";
import { Shot } from "../../components/Shot";
import { APP, FONTS } from "../../theme";
import { Caption } from "../Caption";

const SHOTS = [
  { src: "invoices-list-overview", label: "Every invoice, one list" },
  { src: "email-inbox-vendor-folders", label: "Email inbox, auto-sorted by vendor" },
  { src: "settings-data-model-fields", label: "Your fields, your GL mapping" },
  { src: "settings-auto-approve-threshold", label: "Auto-approve rules" },
  { src: "add-data-source-integrations", label: "Connects to your stack" },
];

export const Breadth: React.FC = () => {
  const { durationInFrames } = useVideoConfig();
  const per = Math.floor(durationInFrames / SHOTS.length);

  return (
    <AbsoluteFill style={{ background: APP.bg }}>
      <Background dark />
      {SHOTS.map((s, i) => (
        <Sequence
          // biome-ignore lint/suspicious/noArrayIndexKey: static list
          key={i}
          from={i * per}
          durationInFrames={i === SHOTS.length - 1 ? durationInFrames : per + 12}
        >
          <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingTop: 30 }}>
            <PopText
              delay={2}
              style={{
                fontFamily: FONTS.ui,
                fontSize: 30,
                fontWeight: 600,
                color: APP.text,
                marginBottom: 28,
              }}
            >
              <span style={{ color: APP.lime }}>●</span> {s.label}
            </PopText>
            <Shot src={s.src} width={1320} zoom={1.06} />
          </AbsoluteFill>
        </Sequence>
      ))}
      <Caption delay={8}>And there&apos;s a whole platform behind it — inbox, dashboards, rules, integrations.</Caption>
    </AbsoluteFill>
  );
};
