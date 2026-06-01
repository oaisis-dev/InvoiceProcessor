import type React from "react";
import { AbsoluteFill } from "remotion";
import { Background } from "../components/Background";
import { PopText } from "../components/PopText";
import { COLORS, FONTS } from "../theme";

const FEATURES = [
  { icon: "📸", title: "Instant Capture", body: "Photo or PDF — read in seconds" },
  { icon: "🧾", title: "Line-Item AI", body: "Every item, every invoice" },
  { icon: "🧮", title: "Math Validation", body: "Totals & tax cross-checked" },
  { icon: "📊", title: "Export Ready", body: "One-click bookkeeper XLSX" },
];

export const Features: React.FC = () => {
  return (
    <AbsoluteFill
      style={{ justifyContent: "center", alignItems: "center", padding: 120 }}
    >
      <Background dark />
      <PopText
        delay={0}
        style={{
          fontFamily: FONTS.serif,
          fontSize: 72,
          color: "#fff",
          marginBottom: 60,
          textAlign: "center",
        }}
      >
        Everything, <span style={{ color: COLORS.lime }}>automated</span>
      </PopText>
      <div style={{ display: "flex", gap: 28 }}>
        {FEATURES.map((f, i) => (
          <PopText key={f.title} delay={10 + i * 8} damping={11}>
            <div
              style={{
                width: 340,
                height: 360,
                borderRadius: 24,
                background: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(200,214,48,0.25)",
                padding: 36,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
              }}
            >
              <div style={{ fontSize: 70 }}>{f.icon}</div>
              <div>
                <div
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 36,
                    fontWeight: 700,
                    color: "#fff",
                    marginBottom: 12,
                  }}
                >
                  {f.title}
                </div>
                <div style={{ fontFamily: FONTS.sans, fontSize: 24, color: "#9ca3a0" }}>
                  {f.body}
                </div>
              </div>
            </div>
          </PopText>
        ))}
      </div>
    </AbsoluteFill>
  );
};
