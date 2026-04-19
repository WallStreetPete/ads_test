import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig, interpolate } from "remotion";

export type Caption = { text: string; startMs: number; endMs: number };
export type CaptionStyle = "popping" | "karaoke" | "static";

// TikTok / IG Reels safe zones: top ~12% (handle, sounds badge) and bottom ~20%
// (caption + UI chrome). Captions are clamped between those bands so the user's
// own UI never covers a key word.
const SAFE_TOP_RATIO = 0.12;
const SAFE_BOTTOM_RATIO = 0.20;

type Props = {
  captions: Caption[];
  brandColor: string;
  fps: number;
  style?: CaptionStyle;
};

export const CaptionOverlay: React.FC<Props> = ({ captions, brandColor, style = "popping" }) => {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const tMs = (frame / fps) * 1000;
  const safeBottomPx = Math.round(height * SAFE_BOTTOM_RATIO);
  const safeTopPx = Math.round(height * SAFE_TOP_RATIO);

  if (style === "static") return <StaticLine captions={captions} tMs={tMs} brandColor={brandColor} safeTopPx={safeTopPx} safeBottomPx={safeBottomPx} />;
  if (style === "karaoke") return <Karaoke captions={captions} tMs={tMs} brandColor={brandColor} safeTopPx={safeTopPx} safeBottomPx={safeBottomPx} />;
  return <Popping captions={captions} tMs={tMs} brandColor={brandColor} safeTopPx={safeTopPx} safeBottomPx={safeBottomPx} />;
};

type SubProps = { captions: Caption[]; tMs: number; brandColor: string; safeTopPx: number; safeBottomPx: number };

function groupWords(captions: Caption[], size: number): Caption[][] {
  const groups: Caption[][] = [];
  let buf: Caption[] = [];
  for (const c of captions) {
    buf.push(c);
    if (buf.length >= size) { groups.push(buf); buf = []; }
  }
  if (buf.length) groups.push(buf);
  return groups;
}

const wrapStyle = (safeTopPx: number, safeBottomPx: number): React.CSSProperties => ({
  alignItems: "center", justifyContent: "flex-end",
  paddingBottom: safeBottomPx, paddingTop: safeTopPx, pointerEvents: "none",
});
const cardStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.55)", padding: "18px 28px", borderRadius: 18, maxWidth: "84%", textAlign: "center",
};
const baseWordStyle: React.CSSProperties = {
  display: "inline-block", margin: "0 10px",
  fontFamily: "system-ui, -apple-system, Inter, sans-serif",
  fontWeight: 800, fontSize: 64, lineHeight: 1.1,
  textShadow: "0 4px 18px rgba(0,0,0,0.55)",
};

/** Original behaviour: 3-word groups, active word pops in brand color. */
const Popping: React.FC<SubProps> = ({ captions, tMs, brandColor, safeTopPx, safeBottomPx }) => {
  const groups = groupWords(captions, 3);
  const active = groups.find((g) => tMs >= g[0]!.startMs && tMs <= g[g.length - 1]!.endMs);
  if (!active) return null;
  return (
    <AbsoluteFill style={wrapStyle(safeTopPx, safeBottomPx)}>
      <div style={cardStyle}>
        {active.map((w, i) => {
          const isActive = tMs >= w.startMs && tMs <= w.endMs;
          const scale = isActive ? interpolate(Math.min(1, (tMs - w.startMs) / Math.max(40, w.endMs - w.startMs)), [0, 1], [1.18, 1]) : 1;
          return (
            <span key={i} style={{ ...baseWordStyle, color: isActive ? brandColor : "white", transform: `scale(${scale})` }}>
              {w.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** Karaoke: a single sentence-line stays on screen; words flip to brand color as they're spoken. */
const Karaoke: React.FC<SubProps> = ({ captions, tMs, brandColor, safeTopPx, safeBottomPx }) => {
  // 6-word lines feel right for a karaoke scroll on 9:16.
  const groups = groupWords(captions, 6);
  const active = groups.find((g) => tMs >= g[0]!.startMs && tMs <= g[g.length - 1]!.endMs);
  if (!active) return null;
  return (
    <AbsoluteFill style={wrapStyle(safeTopPx, safeBottomPx)}>
      <div style={{ ...cardStyle, padding: "20px 32px" }}>
        {active.map((w, i) => {
          const sung = tMs >= w.startMs;
          return (
            <span key={i} style={{ ...baseWordStyle, color: sung ? brandColor : "rgba(255,255,255,0.55)", transition: "color 80ms linear" }}>
              {w.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** Static-line: simple legible single line (no animation). For minimal/brand-safe ads. */
const StaticLine: React.FC<SubProps> = ({ captions, tMs, safeTopPx, safeBottomPx }) => {
  const groups = groupWords(captions, 8);
  const active = groups.find((g) => tMs >= g[0]!.startMs && tMs <= g[g.length - 1]!.endMs);
  if (!active) return null;
  const text = active.map((w) => w.text).join(" ");
  return (
    <AbsoluteFill style={wrapStyle(safeTopPx, safeBottomPx)}>
      <div style={{ ...cardStyle, padding: "16px 26px" }}>
        <span style={{ ...baseWordStyle, color: "white", margin: 0 }}>{text}</span>
      </div>
    </AbsoluteFill>
  );
};
