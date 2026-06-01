import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { APP, FONTS } from "../../theme";
import { AppChrome } from "../AppChrome";
import { Caption } from "../Caption";
import { HERO } from "../data";
import { ease } from "../ease";
import { IconAlert, IconCheck } from "../Icons";

const Line: React.FC<{ left: string; right: string; appearAt: number; muted?: boolean }> = ({
  left,
  right,
  appearAt,
  muted,
}) => {
  const frame = useCurrentFrame();
  const p = ease(frame, appearAt, 22);
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        padding: "14px 0",
        borderBottom: `1px solid ${APP.border}`,
        opacity: p,
        transform: `translateX(${interpolate(p, [0, 1], [-18, 0])}px)`,
        fontSize: 20,
        color: muted ? APP.muted : APP.text,
      }}
    >
      <span>{left}</span>
      <span style={{ fontWeight: 600 }}>{right}</span>
    </div>
  );
};

export const Validate: React.FC = () => {
  const frame = useCurrentFrame();

  // timeline: flag appears at 96, resolves at 160
  const flagged = frame >= 96 && frame < 158;
  const resolved = frame >= 158;
  const flag = ease(frame, 96, 20);
  const fix = ease(frame, 158, 20);

  return (
    <AbsoluteFill>
      <AppChrome active="invoices">
        <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONTS.ui }}>
          <div style={{ width: 760 }}>
            <div style={{ fontSize: 13, letterSpacing: 2, color: APP.lime, textTransform: "uppercase", fontWeight: 600, marginBottom: 10 }}>
              Validating math
            </div>
            <div
              style={{
                background: APP.surface,
                border: `1px solid ${flagged ? APP.warnText : resolved ? "rgba(95,213,138,0.5)" : APP.border}`,
                borderRadius: 18,
                padding: 30,
              }}
            >
              {HERO.lineItems.map((li, i) => (
                <Line key={li.code} left={`${li.name}  ×${li.qty}`} right={`$${li.total.toFixed(2)}`} appearAt={10 + i * 12} />
              ))}
              <Line left="Subtotal" right={`$${HERO.subtotal.toFixed(2)}`} appearAt={40} muted />
              <Line left="Tax" right={`$${HERO.tax.toFixed(2)}`} appearAt={52} muted />

              {/* total row with state */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "18px 0 4px",
                  fontSize: 26,
                  fontWeight: 800,
                }}
              >
                <span>Invoice Total</span>
                <span style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  {flagged && (
                    <span style={{ color: APP.warnText, textDecoration: "line-through", opacity: 0.7, fontSize: 22 }}>
                      ${HERO.statedTotal.toFixed(2)}
                    </span>
                  )}
                  <span style={{ color: resolved ? "#5fd58a" : flagged ? APP.warnText : APP.text }}>
                    ${(resolved ? HERO.total : flagged ? HERO.statedTotal : HERO.total).toFixed(2)}
                  </span>
                </span>
              </div>
            </div>

            {/* flag banner */}
            {flagged && (
              <div
                style={{
                  marginTop: 18,
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  background: APP.warnBg,
                  border: `1px solid ${APP.warnText}`,
                  borderRadius: 14,
                  padding: "16px 20px",
                  opacity: flag,
                  transform: `translateY(${interpolate(flag, [0, 1], [12, 0])}px)`,
                }}
              >
                <IconAlert size={26} color={APP.warnText} />
                <div style={{ color: APP.text, fontSize: 19 }}>
                  <b style={{ color: APP.warnText }}>Total doesn&apos;t match line items.</b>{" "}
                  Printed total is ${HERO.statedTotal.toFixed(2)} — line items add up to ${HERO.total.toFixed(2)}.
                </div>
              </div>
            )}

            {resolved && (
              <div
                style={{
                  marginTop: 18,
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  background: APP.approvedBg,
                  border: "1px solid rgba(95,213,138,0.5)",
                  borderRadius: 14,
                  padding: "16px 20px",
                  opacity: fix,
                  transform: `scale(${interpolate(fix, [0, 1], [0.96, 1])})`,
                }}
              >
                <IconCheck size={24} color="#5fd58a" />
                <div style={{ color: APP.text, fontSize: 19 }}>
                  Corrected to <b style={{ color: "#5fd58a" }}>${HERO.total.toFixed(2)}</b> — caught a $10.00 overcharge before payment.
                </div>
              </div>
            )}
          </div>
        </div>
      </AppChrome>
      <Caption delay={8}>It checks the math — and catches errors before you ever pay them.</Caption>
    </AbsoluteFill>
  );
};
