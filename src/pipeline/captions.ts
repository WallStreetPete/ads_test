/* Voiceover MP3 → word-level transcript via Fal Whisper → SRT + JSON. */

import path from "node:path";
import fs from "node:fs";
import { whisperTranscribe, type WhisperWord } from "../lib/fal.js";
import { ensureDir } from "../utils/fs.js";

export type WordCaption = { text: string; startMs: number; endMs: number };

export async function transcribeForCaptions(opts: { audioPath: string; outDir: string }): Promise<{
  words: WordCaption[];
  srtPath: string;
  jsonPath: string;
}> {
  ensureDir(opts.outDir);
  const tr = await whisperTranscribe({ audioPath: opts.audioPath });
  const raw: WhisperWord[] = tr.words ?? tr.chunks ?? [];
  const words: WordCaption[] = raw.map((w) => ({
    text: (w.text ?? "").trim(),
    startMs: Math.round((w.start ?? 0) * 1000),
    endMs: Math.round((w.end ?? 0) * 1000),
  }));
  const srt = wordsToSrt(words);
  const srtPath = path.join(opts.outDir, "final.srt");
  const jsonPath = path.join(opts.outDir, "captions.json");
  fs.writeFileSync(srtPath, srt);
  fs.writeFileSync(jsonPath, JSON.stringify({ text: tr.text, words }, null, 2));
  return { words, srtPath, jsonPath };
}

function fmtTime(ms: number) {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const cs = ms % 1000;
  const pad = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(cs, 3)}`;
}

function wordsToSrt(words: WordCaption[]): string {
  // Group ~3 words per caption for readability
  const groups: WordCaption[][] = [];
  let buf: WordCaption[] = [];
  for (const w of words) {
    buf.push(w);
    if (buf.length >= 3) {
      groups.push(buf);
      buf = [];
    }
  }
  if (buf.length) groups.push(buf);
  return groups
    .map((g, i) => {
      const start = g[0]!.startMs;
      const end = g[g.length - 1]!.endMs;
      return `${i + 1}\n${fmtTime(start)} --> ${fmtTime(end)}\n${g.map((w) => w.text).join(" ")}\n`;
    })
    .join("\n");
}
