/* Script → voiceover MP3 (one continuous read). */

import path from "node:path";
import { tts } from "../lib/elevenlabs.js";
import type { AdScript } from "./script.js";
import { ensureDir } from "../utils/fs.js";

export type VoiceoverResult = {
  mp3Path: string;
  fullText: string;
  perBeat: Array<{ beat: AdScript["beats"][number]["beat"]; text: string }>;
};

/** Concatenate all beat voiceovers into one read for tightest delivery + sync. */
export async function generateVoiceover(opts: {
  script: AdScript;
  voiceId: string;
  outDir: string;
  filename?: string;
}): Promise<VoiceoverResult> {
  ensureDir(opts.outDir);
  const out = path.join(opts.outDir, opts.filename ?? "voice.mp3");
  const perBeat = opts.script.beats.map((b) => ({ beat: b.beat, text: b.voiceover.trim() }));
  // Insert subtle pauses between beats; ElevenLabs honors `<break time="..." />` tags
  const full = perBeat.map((b) => b.text).join(' <break time="0.18s" /> ');
  await tts({
    voiceId: opts.voiceId,
    text: full,
    outPath: out,
    stability: 0.45,
    similarityBoost: 0.9,
    style: 0.55,
  });
  return { mp3Path: out, fullText: full, perBeat };
}

/** Per-beat clips when we need exact start times for assembly. Slightly slower / more API calls. */
export async function generateVoiceoverPerBeat(opts: {
  script: AdScript;
  voiceId: string;
  outDir: string;
}): Promise<Array<{ beat: AdScript["beats"][number]["beat"]; mp3Path: string; text: string }>> {
  ensureDir(opts.outDir);
  const out: Array<{ beat: AdScript["beats"][number]["beat"]; mp3Path: string; text: string }> = [];
  let i = 0;
  for (const b of opts.script.beats) {
    const file = path.join(opts.outDir, `voice-${String(i).padStart(2, "0")}-${b.beat}.mp3`);
    await tts({ voiceId: opts.voiceId, text: b.voiceover, outPath: file });
    out.push({ beat: b.beat, mp3Path: file, text: b.voiceover });
    i++;
  }
  return out;
}
