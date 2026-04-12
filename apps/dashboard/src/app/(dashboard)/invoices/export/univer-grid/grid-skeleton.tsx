"use client";

/**
 * Full-viewport pulse skeleton for the Univer preview. Matches the chrome
 * layout so the transition from skeleton → live grid doesn't flash a
 * different silhouette.
 *
 * Uses the same scoped `.export-grid-root` class as the real chrome so
 * the fonts/background/border tokens stay consistent. The skeleton also
 * imports the scoped theme CSS directly (so a static <GridSkeleton /> on
 * the server side still looks right, even before the Univer chunk lands).
 */

import "./univer-theme.css";

export function GridSkeleton() {
  return (
    <div className="export-grid-root export-grid-skeleton">
      {/* Top header */}
      <div className="export-grid-topbar">
        <div className="export-grid-brand-square" />
        <div
          className="export-grid-skeleton-bar"
          style={{ width: 280, height: 18, borderRadius: 4 }}
        />
        <div style={{ flex: 1 }} />
        <div
          className="export-grid-skeleton-bar"
          style={{ width: 84, height: 24, borderRadius: 6 }}
        />
      </div>
      {/* Toolbar */}
      <div className="export-grid-toolbar">
        <div
          className="export-grid-skeleton-bar"
          style={{ width: 140, height: 28, borderRadius: 6 }}
        />
        <div
          className="export-grid-skeleton-bar"
          style={{ width: 72, height: 22, borderRadius: 4, marginLeft: 8 }}
        />
        <div
          className="export-grid-skeleton-bar"
          style={{ width: 120, height: 22, borderRadius: 4, marginLeft: 8 }}
        />
        <div
          className="export-grid-skeleton-bar"
          style={{ width: 180, height: 22, borderRadius: 4, marginLeft: 8 }}
        />
      </div>
      {/* Formula bar */}
      <div className="export-grid-formula-bar">
        <div
          className="export-grid-skeleton-bar"
          style={{ width: 80, height: 20, borderRadius: 4 }}
        />
        <div
          className="export-grid-skeleton-bar"
          style={{ flex: 1, height: 20, borderRadius: 4, marginLeft: 8 }}
        />
      </div>
      {/* Grid area */}
      <div className="export-grid-univer-mount" style={{ padding: 16 }}>
        <div
          className="export-grid-skeleton-bar"
          style={{ width: "100%", height: "100%", borderRadius: 8 }}
        />
      </div>
    </div>
  );
}
