/* B-roll: pick user clips OR generate Kling 2.1 Pro cutaways from product stills (Nano Banana). */

import path from "node:path";
import fs from "node:fs";
import { klingImageToVideo } from "../lib/fal.js";
import { nanoBananaEdit, imagenGenerate } from "../lib/gemini.js";
import { completeJSON } from "../lib/anthropic.js";
import type { AdScript, ProductBrief } from "./script.js";
import { ensureDir, exists } from "../utils/fs.js";
import { logger } from "../utils/log.js";
import { Models } from "../config/models.js";
import { env } from "../config/env.js";

const log = logger("broll");

export type BrollChoice = {
  beat: AdScript["beats"][number]["beat"];
  source: "user" | "kling" | "none";
  path?: string;
  prompt?: string;
};

/** Find any user-supplied clips dropped in assets/product-clips/. */
export function listUserClips(): string[] {
  const dir = path.resolve(env().ASSETS_DIR, "product-clips");
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(mp4|mov|webm|m4v)$/i.test(f))
    .map((f) => path.join(dir, f));
}

/** Ask Claude to map each "solution" beat to the best user clip (by filename heuristic). */
export async function matchUserClips(beats: AdScript["beats"], userClips: string[]): Promise<Record<number, string>> {
  if (!userClips.length) return {};
  const j = await completeJSON<{ matches: Array<{ beat_index: number; clip: string }> }>(
    `For each beat that needs a product/demo cutaway, pick the BEST user-provided clip filename (or "none"). Only the "solution" beat (and optionally "proof") needs a clip.

Beats:
${beats.map((b, i) => `${i}: [${b.beat}] ${b.on_screen}`).join("\n")}

Available clip filenames:
${userClips.map((c) => path.basename(c)).join("\n")}

Return JSON: { "matches": [ { "beat_index": <int>, "clip": "<filename or 'none'>" } ] }`,
    { model: Models.claude.worker(), maxTokens: 800 },
  );
  const out: Record<number, string> = {};
  for (const m of j.matches) {
    if (m.clip && m.clip !== "none") {
      const full = userClips.find((c) => path.basename(c) === m.clip);
      if (full) out[m.beat_index] = full;
    }
  }
  return out;
}

/** Generate a Kling cutaway from a Nano-Banana / Imagen-generated still. */
export async function generateKlingBroll(opts: {
  beat: AdScript["beats"][number];
  brief: ProductBrief;
  outDir: string;
  index: number;
}): Promise<string> {
  ensureDir(opts.outDir);
  const stillPath = path.join(opts.outDir, `still-${opts.index}.png`);
  const videoPath = path.join(opts.outDir, `broll-${String(opts.index).padStart(2, "0")}.mp4`);

  // Generate a vertical cinematic still from the on-screen description.
  const stillPrompt = `Cinematic 9:16 vertical product still illustrating: ${opts.beat.on_screen}. Product: ${opts.brief.product_name} — ${opts.brief.one_liner}. Photorealistic, shallow depth of field, broadcast lighting, no text, no watermark.`;
  try {
    await imagenGenerate({ prompt: stillPrompt, outPath: stillPath, aspectRatio: "9:16", numberOfImages: 1 });
  } catch (e: any) {
    log.warn("imagen.fail.broll", { err: e?.message });
    // Fall back to Nano Banana edit on a blank if needed
    throw e;
  }

  await klingImageToVideo({
    imagePath: stillPath,
    prompt: `${opts.beat.camera_direction ? opts.beat.camera_direction + ". " : ""}${opts.beat.on_screen}. Cinematic, smooth motion, no text overlays.`,
    outPath: videoPath,
    durationSec: 5,
    aspectRatio: "9:16",
    negativePrompt: "text, watermark, logo, blurry, distorted hands",
  });
  return videoPath;
}

/** Resolve b-roll for an entire script. Prefers user clips; falls back to Kling. */
export async function planBroll(opts: {
  script: AdScript;
  brief: ProductBrief;
  outDir: string;
}): Promise<BrollChoice[]> {
  const userClips = listUserClips();
  const matches = await matchUserClips(opts.script.beats, userClips);
  const choices: BrollChoice[] = [];
  let i = 0;
  for (const beat of opts.script.beats) {
    const needsClip = beat.beat === "solution" || beat.beat === "proof";
    if (!needsClip) {
      choices.push({ beat: beat.beat, source: "none" });
      i++;
      continue;
    }
    if (matches[i]) {
      choices.push({ beat: beat.beat, source: "user", path: matches[i] });
      i++;
      continue;
    }
    try {
      const p = await generateKlingBroll({ beat, brief: opts.brief, outDir: opts.outDir, index: i });
      choices.push({ beat: beat.beat, source: "kling", path: p, prompt: beat.on_screen });
    } catch (e: any) {
      log.warn("broll.skip", { idx: i, err: e?.message });
      choices.push({ beat: beat.beat, source: "none" });
    }
    i++;
  }
  return choices;
}
