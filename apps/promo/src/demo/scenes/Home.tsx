import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { APP, FONTS } from "../../theme";
import { AppChrome } from "../AppChrome";
import { Caption } from "../Caption";
import { INVOICES } from "../data";
import { ease } from "../ease";

const Card: React.FC<{ delay: number; children: React.ReactNode; style?: React.CSSProperties }> = ({
  delay,
  children,
  style,
}) => {
  const frame = useCurrentFrame();
  const p = ease(frame, delay, 24);
  return (
    <div
      style={{
        background: APP.surface,
        border: `1px solid ${APP.border}`,
        borderRadius: 16,
        padding: 22,
        opacity: p,
        transform: `translateY(${interpolate(p, [0, 1], [24, 0])}px)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

const statusChip = (s: string) => {
  if (s === "approved") return { bg: APP.approvedBg, c: APP.approvedText, t: "Approved" };
  if (s === "exported") return { bg: APP.approvedBg, c: APP.approvedText, t: "Exported" };
  return { bg: APP.reviewBg, c: APP.reviewText, t: "Ready for review" };
};

export const Home: React.FC = () => {
  const frame = useCurrentFrame();
  const barGrow = ease(frame, 30, 44);

  return (
    <AbsoluteFill>
      <AppChrome active="home">
        <div style={{ padding: "30px 40px", fontFamily: FONTS.ui, color: APP.text }}>
          <div style={{ fontFamily: FONTS.serif, fontSize: 38, marginBottom: 4 }}>Good evening, Jeff</div>
          <div style={{ color: APP.muted, fontSize: 17, marginBottom: 26 }}>
            Here&apos;s everything waiting for you today.
          </div>

          <div style={{ display: "flex", gap: 18, marginBottom: 18 }}>
            <Card delay={8} style={{ flex: 1.4 }}>
              <div style={{ fontSize: 15, color: APP.muted, marginBottom: 6 }}>Invoices Processed · This Month</div>
              <div style={{ fontSize: 40, fontWeight: 700 }}>$729.44</div>
              <div style={{ fontSize: 14, color: APP.muted, marginBottom: 16 }}>from 4 invoices</div>
              <div style={{ display: "flex", height: 12, borderRadius: 6, overflow: "hidden", marginBottom: 14 }}>
                <div style={{ width: `${55 * barGrow}%`, background: "#5fd58a" }} />
                <div style={{ width: `${45 * barGrow}%`, background: APP.lime }} />
              </div>
              <div style={{ display: "flex", gap: 24, fontSize: 14, color: APP.muted }}>
                <span><span style={{ color: "#5fd58a" }}>●</span> $403 Approved</span>
                <span><span style={{ color: APP.lime }}>●</span> $326 Pending</span>
                <span><span style={{ color: APP.dim }}>●</span> $0 Processing</span>
              </div>
            </Card>
            <Card delay={14} style={{ flex: 1 }}>
              <div style={{ fontSize: 15, color: APP.muted, marginBottom: 14 }}>This week at a glance</div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
                <div>
                  <div style={{ fontSize: 30, fontWeight: 700, color: "#5fd58a" }}>100%</div>
                  <div style={{ fontSize: 13, color: APP.muted }}>Approval rate</div>
                </div>
                <div>
                  <div style={{ fontSize: 30, fontWeight: 700 }}>2</div>
                  <div style={{ fontSize: 13, color: APP.muted }}>Pending review</div>
                </div>
                <div>
                  <div style={{ fontSize: 30, fontWeight: 700 }}>0</div>
                  <div style={{ fontSize: 13, color: APP.muted }}>Failures</div>
                </div>
              </div>
              <div style={{ fontSize: 13, color: APP.muted }}>Pipeline is healthy.</div>
            </Card>
          </div>

          <Card delay={20}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Recently uploaded</div>
            {INVOICES.slice(0, 5).map((inv, i) => {
              const c = statusChip(inv.status);
              const rp = ease(frame, 26 + i * 5, 22);
              return (
                <div
                  key={inv.num + inv.vendor}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    padding: "13px 4px",
                    borderBottom: i < 4 ? `1px solid ${APP.border}` : "none",
                    opacity: rp,
                    transform: `translateX(${interpolate(rp, [0, 1], [-20, 0])}px)`,
                  }}
                >
                  <div style={{ flex: 1, fontSize: 17 }}>{inv.vendor}</div>
                  <div style={{ width: 160, color: APP.muted, fontSize: 15 }}>{inv.date}</div>
                  <div style={{ width: 130, fontWeight: 600, fontSize: 17 }}>{inv.amount}</div>
                  <div style={{ width: 170, textAlign: "right" }}>
                    <span style={{ background: c.bg, color: c.c, fontSize: 13, fontWeight: 600, padding: "5px 12px", borderRadius: 999 }}>
                      {c.t}
                    </span>
                  </div>
                </div>
              );
            })}
          </Card>
        </div>
      </AppChrome>
      <Caption delay={40}>Your whole back office in one place — every invoice, every vendor, live.</Caption>
    </AbsoluteFill>
  );
};
