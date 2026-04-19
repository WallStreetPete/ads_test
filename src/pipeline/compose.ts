/* Stitch talking-head + b-roll into one video, mix voice + music, then render Remotion overlay (captions + CTA). */

import path from "node:path";
import fs from "node:fs";
import { renderMedia, selectComposition } from "@remotion/renderer";
import type { AdScript } from "./script.js";
import type { BrollChoice } from "./broll.js";
import { concatVideos, mixAudio, probeDuration, trimVideo } from "../utils/video.js";
import { ensureDir } from "../utils/fs.js";
import { Defaults } from "../config/models.js";
import { logger } from "../utils/log.js";

const log = logger("compose");

export type ComposeInput = {
  script: AdScript;
  talkingHeadPath: string;        // single talking-head clip covering the WHOLE voiceover
  voicePath: string;
  musicPath?: string;
  brollChoices: BrollChoice[];    // one per beat (some may be source: "none")
  outDir: string;
  brand: { color: string; ctaUrl: string };
  captions: Array<{ text: string; startMs: number; endMs: number }>;
  captionStyle?: "popping" | "karaoke" | "static";
};

export async function composeAd(input: ComposeInput): Promise<{ finalPath: string }> {
  ensureDir(input.outDir);

  // 1. Build a video timeline from per-beat segments.
  // Strategy: take talking-head video & cut beat-aligned segments; replace "solution"/"proof" beats with b-roll clips.
  const segments: string[] = [];
  let cursorSec = 0;
  const totalSec = input.script.beats.reduce((acc, b) => acc + b.duration_sec, 0);
  const thDur = await probeDuration(input.talkingHeadPath);

  for (let i = 0; i < input.script.beats.length; i++) {
    const beat = input.script.beats[i]!;
    const choice = input.brollChoices[i];
    const segPath = path.join(input.outDir, `seg-${String(i).padStart(2, "0")}-${beat.beat}.mp4`);

    if (choice && choice.source !== "none" && choice.path) {
      // Use the b-roll clip; trim to beat duration if longer.
      const cd = await probeDuration(choice.path).catch(() => beat.duration_sec);
      if (cd > beat.duration_sec + 0.2) {
        await trimVideo(choice.path, segPath, 0, beat.duration_sec);
      } else {
        fs.copyFileSync(choice.path, segPath);
      }
    } else {
      // Take a slice of the talking head, looping back to start if we've used it all.
      const start = Math.min(cursorSec, Math.max(0, thDur - beat.duration_sec));
      await trimVideo(input.talkingHeadPath, segPath, start, Math.min(beat.duration_sec, thDur - start));
      cursorSec += beat.duration_sec;
    }
    segments.push(segPath);
  }

  // 2. Concat segments to one continuous video (without final audio yet).
  const stitchedPath = path.join(input.outDir, "stitched.mp4");
  if (segments.length === 1) {
    fs.copyFileSync(segments[0]!, stitchedPath);
  } else {
    await concatVideos(segments, stitchedPath);
  }

  // 3. Mix the voiceover + (optional) music bed onto the stitched video.
  const mixedPath = path.join(input.outDir, "mixed.mp4");
  await mixAudio({
    videoPath: stitchedPath,
    voicePath: input.voicePath,
    musicPath: input.musicPath,
    outPath: mixedPath,
    voiceGainDb: 0,
    musicGainDb: -18,
  });

  // 4. Render Remotion overlay (captions + CTA) on top of mixedPath.
  const finalPath = path.join(input.outDir, "final.mp4");
  const w = Defaults.ad.width;
  const h = Defaults.ad.height;
  const fps = Defaults.ad.fps;
  const durationFrames = Math.max(1, Math.round(totalSec * fps));
  const entryPoint = path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), "../remotion/Root.tsx");

  // Build a bundle on the fly via @remotion/bundler (lazy import to keep bundle size sane).
  const { bundle } = await import("@remotion/bundler");
  log.info("remotion.bundle", { entryPoint });
  const serveUrl = await bundle({ entryPoint });

  const compositions = await selectComposition({
    serveUrl,
    id: "AdV1",
    inputProps: {
      videoSrc: `file://${mixedPath.replace(/\\/g, "/")}`,
      audioSrc: "",   // audio already baked into mixedPath
      musicSrc: undefined,
      ctaLine: input.script.cta.line,
      ctaUrl: input.brand.ctaUrl,
      brandColor: input.brand.color,
      captions: input.captions,
      captionStyle: input.captionStyle ?? "popping",
      width: w,
      height: h,
      durationFrames,
      fps,
    },
  });

  log.info("remotion.render", { out: finalPath, durationFrames });
  await renderMedia({
    composition: { ...compositions, durationInFrames: durationFrames, width: w, height: h, fps },
    serveUrl,
    codec: "h264",
    outputLocation: finalPath,
    inputProps: {
      videoSrc: `file://${mixedPath.replace(/\\/g, "/")}`,
      audioSrc: "",
      musicSrc: undefined,
      ctaLine: input.script.cta.line,
      ctaUrl: input.brand.ctaUrl,
      brandColor: input.brand.color,
      captions: input.captions,
      captionStyle: input.captionStyle ?? "popping",
      width: w,
      height: h,
      durationFrames,
      fps,
    },
    crf: 20,
    pixelFormat: "yuv420p",
  });

  return { finalPath };
}
