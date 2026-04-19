/* Generate a music bed via ElevenLabs Music API. */

import path from "node:path";
import { generateMusic } from "../lib/elevenlabs.js";
import { ensureDir } from "../utils/fs.js";

export async function generateAdMusic(opts: {
  brandTone: string;
  durationSec: number;
  outDir: string;
  filename?: string;
  prompt?: string;
}): Promise<string> {
  ensureDir(opts.outDir);
  const out = path.join(opts.outDir, opts.filename ?? "music.mp3");
  const prompt =
    opts.prompt ??
    `${opts.brandTone} short-form ad bed: minimal percussion, sub-bass pulse, no vocals, builds gently, ends on a clean down-beat. Modern indie pop production.`;
  await generateMusic({ prompt, outPath: out, durationMs: Math.round(opts.durationSec * 1000) });
  return out;
}
