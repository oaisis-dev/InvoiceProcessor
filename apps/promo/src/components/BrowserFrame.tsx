import type React from "react";

export const BrowserFrame: React.FC<{
  children: React.ReactNode;
  width?: number;
  style?: React.CSSProperties;
}> = ({ children, width = 1500, style }) => {
  return (
    <div
      style={{
        width,
        borderRadius: 18,
        overflow: "hidden",
        background: "#1b1b18",
        border: "1px solid rgba(200,214,48,0.22)",
        boxShadow: "0 50px 120px rgba(0,0,0,0.55)",
        ...style,
      }}
    >
      <div
        style={{
          height: 46,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 20px",
          background: "#232320",
          borderBottom: "1px solid rgba(255,255,255,0.05)",
        }}
      >
        <span style={{ width: 13, height: 13, borderRadius: "50%", background: "#ff5f57" }} />
        <span style={{ width: 13, height: 13, borderRadius: "50%", background: "#febc2e" }} />
        <span style={{ width: 13, height: 13, borderRadius: "50%", background: "#28c840" }} />
        <div
          style={{
            marginLeft: 18,
            flex: 1,
            maxWidth: 520,
            height: 26,
            borderRadius: 8,
            background: "rgba(255,255,255,0.06)",
          }}
        />
      </div>
      <div style={{ lineHeight: 0 }}>{children}</div>
    </div>
  );
};
