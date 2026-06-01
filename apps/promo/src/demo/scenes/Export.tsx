import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BrowserFrame } from "../../components/BrowserFrame";
import { Img, staticFile } from "remotion";
import { APP, FONTS } from "../../theme";
import { AppChrome } from "../AppChrome";
import { Caption } from "../Caption";
import { Cursor } from "../Cursor";
import { HERO } from "../data";
import { ease } from "../ease";
import { IconCheck } from "../Icons";

export const Export: React.FC = () => {
  const frame = useCurrentFrame();

  const confirmed = frame >= 52;
  const btn = ease(frame, 52, 20);
  const sheetIn = ease(frame, 92, 26);
  const sheetOpacity = interpolate(frame, [92, 110], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <AbsoluteFill>
      <AppChrome active="invoices">
        <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONTS.ui }}>
          <div
            style={{
              width: 620,
              background: APP.surface,
              border: `1px solid ${APP.border}`,
              borderRadius: 18,
              padding: 34,
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: 22, fontWeight: 700, color: APP.text }}>{HERO.vendor}</div>
            <div style={{ fontSize: 16, color: APP.muted, marginBottom: 22 }}>
              Invoice #{HERO.invoiceNumber} · ${HERO.total.toFixed(2)}
            </div>

            {!confirmed ? (
              <div
                style={{
                  background: APP.lime,
                  color: APP.limeText,
                  fontSize: 20,
                  fontWeight: 700,
                  padding: "16px 0",
                  borderRadius: 12,
                }}
              >
                Confirm invoice
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  background: APP.approvedBg,
                  border: "1px solid rgba(95,213,138,0.5)",
                  color: "#5fd58a",
                  fontSize: 20,
                  fontWeight: 700,
                  padding: "16px 0",
                  borderRadius: 12,
                  transform: `scale(${interpolate(btn, [0, 1], [0.95, 1])})`,
                }}
              >
                <IconCheck size={22} color="#5fd58a" /> Exported to Excel
              </div>
            )}
          </div>
        </div>
        {frame < 92 && (
          <Cursor keys={[{ f: 0, x: 1500, y: 720 }, { f: 44, x: 960, y: 560 }]} clickAt={[48]} />
        )}
      </AppChrome>

      {/* real Excel export screenshot rises up */}
      {frame >= 92 && (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", background: "rgba(13,13,10,0.65)" }}>
          <div
            style={{
              opacity: sheetOpacity,
              transform: `translateY(${interpolate(sheetIn, [0, 1], [60, 0])}px) scale(${interpolate(sheetIn, [0, 1], [0.95, 1])})`,
            }}
          >
            <BrowserFrame width={1360}>
              <Img src={staticFile("shots/excel-export-spreadsheet.png")} style={{ width: "100%", display: "block" }} />
            </BrowserFrame>
          </div>
        </AbsoluteFill>
      )}
      <Caption delay={10}>Approve once — and it&apos;s a clean, bookkeeper-ready spreadsheet.</Caption>
    </AbsoluteFill>
  );
};
