import type React from "react";
import { AbsoluteFill } from "remotion";
import { Background } from "../components/Background";
import { PopText } from "../components/PopText";
import { Shot } from "../components/Shot";
import { COLORS, FONTS } from "../theme";

const SYSTEMS = ["Restaurant365", "Decision Logic", "QuickBooks", "Any back-office"];

export const Integrations: React.FC = () => {
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <Background dark />
      <PopText
        delay={0}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 66,
          color: "#fff",
          textAlign: "center",
          marginBottom: 28,
        }}
      >
        Maps straight to <span style={{ color: COLORS.lime }}>your</span> GL
      </PopText>
      <div style={{ display: "flex", gap: 16, marginBottom: 46 }}>
        {SYSTEMS.map((s, i) => (
          <PopText key={s} delay={10 + i * 6}>
            <div
              style={{
                fontFamily: FONTS.sans,
                fontSize: 26,
                fontWeight: 600,
                color: COLORS.lime,
                border: "1px solid rgba(200,214,48,0.35)",
                borderRadius: 999,
                padding: "12px 28px",
              }}
            >
              {s}
            </div>
          </PopText>
        ))}
      </div>
      <Shot src="add-data-source-integrations" width={1280} zoom={1.05} />
    </AbsoluteFill>
  );
};
