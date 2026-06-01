import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Background } from "../../components/Background";
import { PopText, WordsPop } from "../../components/PopText";
import { APP, FONTS } from "../../theme";

export const Pain: React.FC = () => {
  const frame = useCurrentFrame();
  const fade = interpolate(frame, [118, 150], [1, 0.25], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: 150, background: APP.bg }}>
      <Background dark />
      <div style={{ opacity: fade }}>
        <PopText
          delay={0}
          style={{
            fontFamily: FONTS.ui,
            fontSize: 27,
            fontWeight: 600,
            letterSpacing: 5,
            textTransform: "uppercase",
            color: APP.muted,
            textAlign: "center",
            marginBottom: 30,
          }}
        >
          Right now, in your back office
        </PopText>
        <WordsPop
          text="Someone is typing invoices by hand."
          delay={10}
          stagger={4}
          highlight="hand."
          highlightColor={APP.lime}
          style={{
            fontFamily: FONTS.serif,
            fontSize: 96,
            lineHeight: 1.05,
            color: "#fff",
            justifyContent: "center",
            textAlign: "center",
            maxWidth: 1500,
          }}
        />
      </div>
      <PopText
        delay={64}
        style={{
          marginTop: 46,
          fontFamily: FONTS.ui,
          fontSize: 30,
          color: APP.muted,
          textAlign: "center",
        }}
      >
        ~$2,000 a month in labor. 30–60 days to close the books.
      </PopText>
    </AbsoluteFill>
  );
};
