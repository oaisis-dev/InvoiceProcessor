import type React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Background } from "../components/Background";
import { PopText } from "../components/PopText";
import { COLORS, FONTS } from "../theme";

const ITEMS = [
  { name: "Roma Tomatoes — 25 lb", qty: "4", price: "$18.50", total: "$74.00" },
  { name: "Olive Oil X-Virgin 3L", qty: "6", price: "$22.00", total: "$132.00" },
  { name: "Mozzarella Fresh 5 lb", qty: "8", price: "$14.25", total: "$114.00" },
  { name: "Basil — case", qty: "3", price: "$9.80", total: "$29.40" },
];

const Row: React.FC<{
  item: (typeof ITEMS)[number];
  index: number;
  appearAt: number;
}> = ({ item, index, appearAt }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - appearAt, fps, config: { damping: 13 } });
  const x = interpolate(p, [0, 1], [-60, 0]);
  const check = spring({ frame: frame - appearAt - 6, fps, config: { damping: 9 } });

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        opacity: p,
        transform: `translateX(${x}px)`,
        padding: "16px 20px",
        borderRadius: 12,
        background: "#ffffff",
        boxShadow: "0 8px 24px rgba(0,0,0,0.06)",
        marginBottom: 12,
        // biome-ignore lint/style/useNamingConvention: css prop
        borderLeft: `4px solid ${COLORS.lime}`,
      }}
    >
      <div
        style={{
          width: 30,
          height: 30,
          borderRadius: "50%",
          background: COLORS.green,
          color: "#fff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 18,
          transform: `scale(${check})`,
        }}
      >
        ✓
      </div>
      <div style={{ flex: 1, fontFamily: FONTS.sans, fontSize: 26, color: COLORS.ink }}>
        {item.name}
      </div>
      <div style={{ width: 50, fontFamily: FONTS.sans, fontSize: 24, color: COLORS.muted }}>
        ×{item.qty}
      </div>
      <div
        style={{
          width: 120,
          textAlign: "right",
          fontFamily: FONTS.sans,
          fontWeight: 600,
          fontSize: 26,
          color: COLORS.ink,
        }}
      >
        {item.total}
      </div>
    </div>
  );
};

export const InvoiceMagic: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scan = interpolate(frame, [10, 70], [0, 360], { extrapolateRight: "clamp" });
  const validated = spring({ frame: frame - 130, fps, config: { damping: 10 } });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <Background />
      <div
        style={{
          display: "flex",
          gap: 70,
          alignItems: "center",
          width: 1620,
        }}
      >
        <div style={{ position: "relative", width: 560 }}>
          <PopText delay={0}>
            <div
              style={{
                background: "#fff",
                borderRadius: 18,
                padding: 40,
                boxShadow: "0 30px 70px rgba(0,0,0,0.14)",
                position: "relative",
                overflow: "hidden",
              }}
            >
              <div style={{ fontFamily: FONTS.serif, fontSize: 34, color: COLORS.ink }}>
                Sysco Foods
              </div>
              <div style={{ fontFamily: FONTS.sans, fontSize: 20, color: COLORS.muted, marginBottom: 28 }}>
                Invoice #48213 — May 27, 2026
              </div>
              {ITEMS.map((it) => (
                <div
                  key={it.name}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontFamily: FONTS.sans,
                    fontSize: 22,
                    color: COLORS.ink,
                    padding: "12px 0",
                    borderBottom: "1px solid #eee",
                  }}
                >
                  <span>{it.name}</span>
                  <span>{it.total}</span>
                </div>
              ))}
              <div
                style={{
                  position: "absolute",
                  top: scan,
                  left: 0,
                  right: 0,
                  height: 5,
                  background: COLORS.lime,
                  boxShadow: `0 0 24px 6px ${COLORS.lime}`,
                  opacity: frame < 72 ? 0.95 : 0,
                }}
              />
            </div>
          </PopText>
        </div>

        <div style={{ fontSize: 60, color: COLORS.green }}>→</div>

        <div style={{ flex: 1 }}>
          <PopText delay={0} style={{ marginBottom: 18 }}>
            <div
              style={{
                fontFamily: FONTS.sans,
                fontSize: 24,
                fontWeight: 600,
                letterSpacing: 3,
                textTransform: "uppercase",
                color: COLORS.green,
              }}
            >
              Extracted &amp; structured
            </div>
          </PopText>
          {ITEMS.map((it, i) => (
            <Row key={it.name} item={it} index={i} appearAt={40 + i * 16} />
          ))}
          <div
            style={{
              marginTop: 16,
              display: "inline-flex",
              alignItems: "center",
              gap: 12,
              padding: "16px 28px",
              borderRadius: 999,
              background: COLORS.lime,
              color: COLORS.limeText,
              fontFamily: FONTS.sans,
              fontWeight: 700,
              fontSize: 26,
              transform: `scale(${validated})`,
              opacity: validated,
            }}
          >
            ✓ Math validated · Ready to export
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
