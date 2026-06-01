import type React from "react";
import { Spark } from "../components/Spark";
import { APP, FONTS } from "../theme";
import { IconBell, IconFile, IconGear, IconHome, IconMail, IconSearch } from "./Icons";

const Section: React.FC<{ label: string }> = ({ label }) => (
  <div
    style={{
      fontFamily: FONTS.ui,
      fontSize: 11,
      letterSpacing: 1.4,
      color: APP.dim,
      textTransform: "uppercase",
      padding: "18px 22px 8px",
      fontWeight: 600,
    }}
  >
    {label}
  </div>
);

const NavItem: React.FC<{
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  chevron?: boolean;
}> = ({ icon, label, active, chevron }) => (
  <div
    style={{
      display: "flex",
      alignItems: "center",
      gap: 12,
      margin: "2px 12px",
      padding: "10px 12px",
      borderRadius: 9,
      background: active ? APP.reviewBg : "transparent",
      color: active ? APP.text : APP.muted,
      fontFamily: FONTS.ui,
      fontSize: 15,
      fontWeight: active ? 600 : 500,
    }}
  >
    <span style={{ color: active ? APP.text : APP.muted, display: "flex" }}>{icon}</span>
    <span style={{ flex: 1 }}>{label}</span>
    {chevron && <span style={{ color: APP.dim, fontSize: 12 }}>▾</span>}
  </div>
);

const SubItem: React.FC<{ label: string }> = ({ label }) => (
  <div
    style={{
      margin: "1px 12px 1px 46px",
      padding: "7px 12px",
      borderRadius: 8,
      color: APP.dim,
      fontFamily: FONTS.ui,
      fontSize: 14,
    }}
  >
    {label}
  </div>
);

export const AppChrome: React.FC<{
  active?: "home" | "invoices" | "inbox" | "settings";
  children: React.ReactNode;
}> = ({ active = "home", children }) => {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        background: APP.bg,
        fontFamily: FONTS.ui,
      }}
    >
      {/* Sidebar */}
      <div
        style={{
          width: 270,
          background: APP.sidebar,
          borderRight: `1px solid ${APP.border}`,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "22px 22px 16px",
          }}
        >
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: APP.lime,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Spark size={22} color={APP.limeText} />
          </div>
          <div style={{ lineHeight: 1.05 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: APP.text, letterSpacing: 0.5 }}>INVOICE</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: APP.text, letterSpacing: 0.5 }}>INTELLIGENCE</div>
          </div>
        </div>

        <NavItem icon={<IconHome />} label="Home" active={active === "home"} />
        <Section label="Invoice Processing" />
        <NavItem icon={<IconFile />} label="Invoices" active={active === "invoices"} chevron />
        <SubItem label="Excel Files" />
        <SubItem label="Upload" />
        <SubItem label="History" />
        <Section label="Email Inbox" />
        <NavItem icon={<IconMail />} label="Inbox" active={active === "inbox"} />
        <Section label="Workspace" />
        <NavItem icon={<IconGear />} label="Settings" active={active === "settings"} chevron />

        <div style={{ flex: 1 }} />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "16px 22px",
            borderTop: `1px solid ${APP.border}`,
          }}
        >
          <div
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              background: APP.lime,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Spark size={15} color={APP.limeText} />
          </div>
          <span style={{ fontSize: 14, color: APP.text, fontWeight: 500 }}>Jeff Young&apos;s Team</span>
        </div>
      </div>

      {/* Main column */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        {/* Top bar */}
        <div
          style={{
            height: 64,
            borderBottom: `1px solid ${APP.border}`,
            display: "flex",
            alignItems: "center",
            padding: "0 26px",
            gap: 18,
          }}
        >
          <div
            style={{
              flex: 1,
              maxWidth: 560,
              display: "flex",
              alignItems: "center",
              gap: 10,
              color: APP.dim,
            }}
          >
            <IconSearch size={17} color={APP.dim} />
            <span style={{ fontSize: 15 }}>Find anything…</span>
          </div>
          <div style={{ flex: 1 }} />
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: 1,
              color: APP.lime,
              border: `1px solid ${APP.lime}`,
              borderRadius: 999,
              padding: "4px 12px",
            }}
          >
            BETA
          </div>
          <IconBell size={19} color={APP.muted} />
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: "50%",
              background: "linear-gradient(135deg,#3a3a2a,#6b6b3a)",
              border: `1px solid ${APP.borderStrong}`,
            }}
          />
        </div>

        {/* Content */}
        <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>{children}</div>
      </div>
    </div>
  );
};
