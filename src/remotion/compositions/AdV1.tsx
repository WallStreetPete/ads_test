import React from "react";
import { AbsoluteFill, Audio, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig, interpolate, spring } from "remotion";
import { CaptionOverlay, type CaptionStyle } from "./CaptionOverlay.js";

export type AdV1Props = {
  /** Single composed video (talking-head + b-roll already concat'd by ffmpeg). */
  videoSrc: string;
  /** Voiceover MP3 (separate so we can mix music under). */
  audioSrc: string;
  /** Optional music bed (already gain-adjusted). */
  musicSrc?: string;
  ctaLine: string;
  ctaUrl: string;
  brandColor: string;
  captions: Array<{ text: string; startMs: number; endMs: number }>;
  captionStyle?: CaptionStyle;
  width: number;
  height: number;
  durationFrames: number;
  fps: number;
};

export const AdV1: React.FC<AdV1Props> = ({
  videoSrc, audioSrc, musicSrc,
  ctaLine, ctaUrl, brandColor,
  captions, captionStyle, durationFrames, fps,
}) => {
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {videoSrc ? <OffthreadVideo src={videoSrc} muted /> : null}
      {audioSrc ? <Audio src={audioSrc} /> : null}
      {musicSrc ? <Audio src={musicSrc} volume={0.18} /> : null}

      {/* Brand color bar — top safe-zone */}
      <AbsoluteFill style={{ pointerEvents: "none" }}>
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 8, background: brandColor }} />
      </AbsoluteFill>

      {/* Captions */}
      <CaptionOverlay captions={captions} brandColor={brandColor} fps={fps} style={captionStyle} />

      {/* CTA card — last 3 seconds */}
      <Sequence from={Math.max(0, durationFrames - fps * 3)} durationInFrames={fps * 3}>
        <CtaCard line={ctaLine} url={ctaUrl} brandColor={brandColor} />
      </Sequence>
    </AbsoluteFill>
  );
};

const CtaCard: React.FC<{ line: string; url: string; brandColor: string }> = ({ line, url, brandColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = spring({ frame, fps, config: { damping: 12 } });
  const y = interpolate(t, [0, 1], [60, 0]);
  const op = interpolate(t, [0, 1], [0, 1]);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-end", paddingBottom: 320 }}>
      <div
        style={{
          transform: `translateY(${y}px)`,
          opacity: op,
          background: "rgba(0,0,0,0.78)",
          padding: "40px 56px",
          borderRadius: 32,
          border: `4px solid ${brandColor}`,
          color: "white",
          fontFamily: "system-ui, -apple-system, Inter, sans-serif",
          textAlign: "center",
          maxWidth: "82%",
        }}
      >
        <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.05, marginBottom: 16 }}>{line}</div>
        <div style={{ fontSize: 36, opacity: 0.85 }}>{url}</div>
      </div>
    </AbsoluteFill>
  );
};
