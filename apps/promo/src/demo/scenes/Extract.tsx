import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { APP, FONTS } from "../../theme";
import { AppChrome } from "../AppChrome";
import { Caption } from "../Caption";
import { HERO } from "../data";
import { ease } from "../ease";
import { IconCheck } from "../Icons";

const Field: React.FC<{ label: string; value: string; appearAt: number }> = ({ label, value, appearAt }) => {
  const frame = useCurrentFrame();
  const p = ease(frame, appearAt, 22);
  const filled = frame > appearAt;
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 13, color: APP.muted, marginBottom: 6 }}>{label}</div>
      <div
        style={{
          height: 44,
          borderRadius: 9,
          border: `1px solid ${filled ? "rgba(200,214,48,0.4)" : APP.border}`,
          background: APP.surface2,
          display: "flex",
          alignItems: "center",
          padding: "0 14px",
          fontSize: 17,
          color: APP.text,
          gap: 8,
        }}
      >
        <span style={{ opacity: p }}>{value}</span>
        {filled && <IconCheck size={15} color="#5fd58a" />}
      </div>
    </div>
  );
};

// stylized scanned document
const Paper: React.FC = () => {
  const frame = useCurrentFrame();
  const scan = interpolate(frame, [6, 70], [0, 100], { extrapolateRight: "clamp" });
  return (
    <div
      style={{
        background: "#f3f1ea",
        color: "#1a1a17",
        borderRadius: 8,
        padding: 34,
        width: 460,
        height: 560,
        position: "relative",
        overflow: "hidden",
        boxShadow: "0 30px 70px rgba(0,0,0,0.5)",
        fontFamily: FONTS.ui,
      }}
    >
      <div style={{ fontSize: 24, fontWeight: 800 }}>American Waste Removal, Inc.</div>
      <div style={{ fontSize: 13, color: "#555", marginBottom: 22 }}>Albuquerque, NM · Invoice #171109</div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#444", marginBottom: 18 }}>
        <span>Bill To: Twin Peaks Rest.</span>
        <span>Terms: Net 30 Days</span>
      </div>
      <div style={{ borderTop: "1px solid #ccc", borderBottom: "1px solid #ccc", padding: "10px 0", display: "flex", fontSize: 12, color: "#777", fontWeight: 700 }}>
        <span style={{ flex: 1 }}>DESCRIPTION</span>
        <span style={{ width: 50 }}>QTY</span>
        <span style={{ width: 80, textAlign: "right" }}>AMOUNT</span>
      </div>
      {HERO.lineItems.map((li) => (
        <div key={li.code} style={{ display: "flex", fontSize: 14, padding: "12px 0", borderBottom: "1px solid #eee" }}>
          <span style={{ flex: 1 }}>{li.name}</span>
          <span style={{ width: 50 }}>{li.qty}</span>
          <span style={{ width: 80, textAlign: "right" }}>${li.total.toFixed(2)}</span>
        </div>
      ))}
      <div style={{ marginTop: 18, fontSize: 14, color: "#333" }}>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}><span>Subtotal</span><span>${HERO.subtotal.toFixed(2)}</span></div>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}><span>Tax</span><span>${HERO.tax.toFixed(2)}</span></div>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", fontWeight: 800, fontSize: 16 }}><span>Total</span><span>${HERO.total.toFixed(2)}</span></div>
      </div>
      {/* scan line */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: `${scan}%`,
          height: 4,
          background: APP.lime,
          boxShadow: `0 0 24px 6px ${APP.lime}`,
          opacity: frame < 72 ? 0.95 : 0,
        }}
      />
    </div>
  );
};

export const Extract: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      <AppChrome active="invoices">
        <div style={{ display: "flex", height: "100%", padding: "26px 40px", gap: 40, fontFamily: FONTS.ui }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, letterSpacing: 2, color: APP.lime, textTransform: "uppercase", fontWeight: 600, marginBottom: 4 }}>
              Extracting…
            </div>
            <div style={{ fontSize: 26, fontWeight: 700, color: APP.text, marginBottom: 22 }}>Header</div>
            <Field label="Vendor Name" value={HERO.vendor} appearAt={24} />
            <Field label="Invoice Number" value={HERO.invoiceNumber} appearAt={40} />
            <Field label="Invoice Date" value={HERO.invoiceDate} appearAt={54} />
            <div style={{ display: "flex", gap: 18 }}>
              <div style={{ flex: 1 }}><Field label="Terms" value={HERO.terms} appearAt={66} /></div>
              <div style={{ flex: 1 }}><Field label="Currency" value={HERO.currency} appearAt={76} /></div>
            </div>
            <div style={{ fontSize: 14, color: APP.muted, marginTop: 8 }}>
              {frame > 90 ? "✓ 2 line items · all fields captured" : "Reading line items…"}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center" }}>
            <Paper />
          </div>
        </div>
      </AppChrome>
      <Caption delay={8}>The AI reads every field and line item — no one types a thing.</Caption>
    </AbsoluteFill>
  );
};
