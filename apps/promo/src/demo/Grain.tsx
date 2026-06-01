import type React from "react";
import { AbsoluteFill } from "remotion";

// Film grain (SVG noise ~2%) + soft dark vignette, constant across all scenes.
export const Grain: React.FC = () => (
  <AbsoluteFill style={{ pointerEvents: "none", zIndex: 999 }}>
    <AbsoluteFill
      style={{
        background:
          "radial-gradient(ellipse at center, rgba(0,0,0,0) 52%, rgba(0,0,0,0.28) 88%, rgba(0,0,0,0.5) 100%)",
      }}
    />
    <AbsoluteFill style={{ opacity: 0.02, mixBlendMode: "overlay" }}>
      <svg width="100%" height="100%">
        <filter id="grain-noise">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#grain-noise)" />
      </svg>
    </AbsoluteFill>
  </AbsoluteFill>
);
