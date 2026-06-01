import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { APP, FONTS } from "../../theme";
import { AppChrome } from "../AppChrome";
import { Caption } from "../Caption";
import { Cursor } from "../Cursor";
import { HERO } from "../data";
import { ease } from "../ease";
import { IconCheck, IconFile, IconUpload } from "../Icons";

export const Upload: React.FC = () => {
  const frame = useCurrentFrame();

  const modal = ease(frame, 0, 26);
  // file flies in from cursor and drops onto the zone
  const drop = ease(frame, 70, 24);
  const fileY = interpolate(drop, [0, 1], [-220, 0]);
  const fileScale = interpolate(drop, [0, 1], [1.1, 1]);
  const dropped = frame > 96;
  const progress = interpolate(frame, [104, 150], [0, 100], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const done = frame > 156;

  return (
    <AbsoluteFill>
      <AppChrome active="invoices">
        <AbsoluteFill style={{ background: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" }}>
          <div
            style={{
              width: 760,
              background: APP.surface,
              border: `1px solid ${APP.borderStrong}`,
              borderRadius: 18,
              padding: 30,
              opacity: modal,
              transform: `scale(${interpolate(modal, [0, 1], [0.92, 1])})`,
              fontFamily: FONTS.ui,
              color: APP.text,
            }}
          >
            <div style={{ fontSize: 22, fontWeight: 600, marginBottom: 20 }}>Upload invoices</div>
            <div
              style={{
                border: `2px dashed ${dropped ? APP.lime : APP.borderStrong}`,
                borderRadius: 14,
                background: dropped ? "rgba(200,214,48,0.06)" : "transparent",
                height: 280,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                position: "relative",
                overflow: "hidden",
              }}
            >
              {!dropped && (
                <>
                  <IconUpload size={40} color={APP.muted} />
                  <div style={{ marginTop: 16, fontSize: 19, color: APP.text }}>Drop your invoices here</div>
                  <div style={{ marginTop: 6, fontSize: 15, color: APP.muted }}>
                    PDF, PNG, JPG or TIFF — up to 20 files, max 10 MB each
                  </div>
                </>
              )}

              {/* the dragged file card */}
              {frame > 60 && frame < 100 && (
                <div
                  style={{
                    position: "absolute",
                    transform: `translateY(${fileY}px) scale(${fileScale})`,
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    background: APP.surface2,
                    border: `1px solid ${APP.borderStrong}`,
                    borderRadius: 12,
                    padding: "14px 18px",
                    boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
                  }}
                >
                  <IconFile size={22} color={APP.lime} />
                  <span style={{ fontSize: 16 }}>{HERO.file}</span>
                </div>
              )}

              {dropped && (
                <div style={{ width: "78%", textAlign: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, justifyContent: "center", marginBottom: 18 }}>
                    <IconFile size={22} color={APP.lime} />
                    <span style={{ fontSize: 17 }}>{HERO.file}</span>
                    {done && (
                      <span style={{ display: "flex", alignItems: "center", gap: 6, color: "#5fd58a", fontSize: 15 }}>
                        <IconCheck size={16} color="#5fd58a" /> Uploaded
                      </span>
                    )}
                  </div>
                  <div style={{ height: 8, borderRadius: 4, background: APP.reviewBg, overflow: "hidden" }}>
                    <div style={{ width: `${progress}%`, height: "100%", background: APP.lime }} />
                  </div>
                  <div style={{ marginTop: 14, fontSize: 16, color: done ? "#5fd58a" : APP.muted }}>
                    {done ? "Reading with AI…" : `Uploading… ${Math.round(progress)}%`}
                  </div>
                </div>
              )}
            </div>
          </div>
        </AbsoluteFill>
        <Cursor
          keys={[
            { f: 0, x: 1500, y: 760 },
            { f: 55, x: 960, y: 300 },
            { f: 70, x: 960, y: 430 },
          ]}
          clickAt={[58]}
        />
      </AppChrome>
      <Caption delay={10}>Drop a PDF, snap a photo, or forward it to your inbox. Zero keying.</Caption>
    </AbsoluteFill>
  );
};
