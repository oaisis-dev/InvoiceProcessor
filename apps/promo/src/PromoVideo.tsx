import type React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import "./remake/fonts";
import { Accent } from "./remake/components/ScreenshotScene";
import { MotionShot } from "./remake/components/MotionShot";
import { ScatterScene } from "./remake/components/ScatterScene";
import { EmailPollingScene } from "./remake/components/EmailPollingScene";
import { MetricsScene } from "./remake/components/MetricsScene";
import { Processing } from "./remake/scenes/Processing";
import { Outro } from "./remake/scenes/Outro";
import { COLORS } from "./remake/theme";

const OVERLAP = 12;

type Scene = { dur: number; node: (d: number) => React.ReactNode };

const shot = (
  src: string,
  dur: number,
  dir: 1 | -1,
  text: React.ReactNode,
  hero = false,
): Scene => ({
  dur,
  node: (d) => (
    <MotionShot src={src} durationInFrames={d} dir={dir} hero={hero}>
      {text}
    </MotionShot>
  ),
});

const SCENES: Scene[] = [
  shot(
    "home-dashboard-greeting.png",
    80,
    1,
    <>
      Invoice processing, rebuilt for <Accent>restaurant accounting</Accent>{" "}
      teams.
    </>,
  ),
  shot(
    "notifications-panel.png",
    60,
    -1,
    <>
      Manual workflows create <Accent>delays, missed reviews,</Accent> and weeks
      of backlog.
    </>,
  ),
  shot(
    "home-dashboard-metrics.png",
    58,
    1,
    <>Teams need visibility across every invoice.</>,
  ),
  shot(
    "upload-invoices-modal.png",
    62,
    -1,
    <>
      Upload invoices from <Accent>scans, PDFs, and shared folders.</Accent>
    </>,
  ),
  { dur: 96, node: (d) => <EmailPollingScene durationInFrames={d} /> },
  shot(
    "email-inbox-vendor-folders.png",
    58,
    1,
    <>
      Automatically organized <Accent>by vendor.</Accent>
    </>,
  ),
  shot(
    "invoices-list-overview.png",
    62,
    -1,
    <>Every invoice tracked from intake to export.</>,
  ),
  shot(
    "invoices-drafts-tab.png",
    56,
    1,
    <>
      Teams only review <Accent>what needs attention.</Accent>
    </>,
  ),
  shot(
    "invoice-review-header-summary.png",
    96,
    -1,
    <>
      OAISIS turns invoices into <Accent>structured accounting data.</Accent>
    </>,
    true,
  ),
  shot(
    "invoice-review-line-items.png",
    86,
    1,
    <>Header fields. Line items. Totals. Tax.</>,
    true,
  ),
  shot(
    "invoice-search-sidebar.png",
    58,
    -1,
    <>Review, approve, and move on.</>,
  ),
  shot(
    "settings-auto-approve-threshold.png",
    62,
    1,
    <>
      When confidence is high, invoices <Accent>move automatically.</Accent>
    </>,
  ),
  shot(
    "configure-fields-values-panel.png",
    90,
    -1,
    <>
      When something's uncertain, OAISIS{" "}
      <Accent>flags it instead of guessing.</Accent>
    </>,
    true,
  ),
  shot(
    "configure-fields-modal.png",
    56,
    1,
    <>Configure exactly what data matters.</>,
  ),
  shot(
    "settings-data-model-fields.png",
    56,
    -1,
    <>Define fields, review rules, and export behavior once.</>,
  ),
  shot(
    "settings-display-export-formatting.png",
    54,
    1,
    <>Standardize formatting across dashboards and exports.</>,
  ),
  shot(
    "settings-members-invite.png",
    56,
    -1,
    <>Built for accounting teams, operators, and managers.</>,
  ),
  shot(
    "excel-export-spreadsheet.png",
    62,
    1,
    <>
      Approved invoices become <Accent>clean, accounting-ready data.</Accent>
    </>,
  ),
  shot(
    "excel-files-list.png",
    54,
    -1,
    <>Every export saved, tracked, and ready for downstream systems.</>,
  ),
  shot(
    "add-data-source-integrations.png",
    80,
    1,
    <>
      Starting with <Accent>QuickBooks and Excel.</Accent> Built to expand into
      the systems teams already use.
    </>,
  ),
  shot(
    "invoices-history-timeline.png",
    68,
    -1,
    <>
      Every upload, review, approval, and export — <Accent>logged.</Accent>
    </>,
  ),
  // Scatter montage
  {
    dur: 96,
    node: (d) => (
      <ScatterScene
        durationInFrames={d}
        srcs={[
          "invoice-review-line-items.png",
          "invoices-list-overview.png",
          "email-inbox-invoice-preview.png",
          "excel-export-spreadsheet.png",
          "home-dashboard-metrics.png",
          "add-data-source-integrations.png",
        ]}
      >
        From inbox to accounting system.
      </ScatterScene>
    ),
  },
  // Processing payoff
  { dur: 120, node: (d) => <Processing durationInFrames={d} /> },
  // Metrics
  { dur: 140, node: () => <MetricsScene /> },
  // Outro
  { dur: 150, node: () => <Outro /> },
];

export const PromoVideo: React.FC = () => {
  let from = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg }}>
      <Audio src={staticFile("soundtrack.mp3")} />
      {SCENES.map((s, i) => {
        const el = (
          <Sequence key={i} from={from} durationInFrames={s.dur}>
            {s.node(s.dur)}
          </Sequence>
        );
        from += s.dur - OVERLAP;
        return el;
      })}
    </AbsoluteFill>
  );
};
