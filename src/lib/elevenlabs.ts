import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { Models } from "../config/models.js";
import { logger } from "../utils/log.js";
import { ensureDir } from "../utils/fs.js";
import { Pricing } from "./pricing.js";
import { addCost } from "./cost-meter.js";
import { withRateLimit } from "./rate-limit.js";

const log = logger("11labs");
const BASE = "https://api.elevenlabs.io/v1";

function headers(json = false): Record<string, string> {
  const h: Record<string, string> = { "xi-api-key": env().ELEVENLABS_API_KEY };
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function elFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return withRateLimit("elevenlabs", async () => {
    const res = await fetch(url, init);
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`ElevenLabs ${res.status} ${url}\n${txt.slice(0, 400)}`);
    }
    return res;
  });
}

/* --------------------------- TTS --------------------------- */

export async function tts(opts: {
  voiceId: string;
  text: string;            // may include emotion tags like [excited]
  outPath: string;
  modelId?: string;
  stability?: number;
  similarityBoost?: number;
  style?: number;
  format?: "mp3_44100_128" | "mp3_44100_192" | "pcm_44100" | "pcm_24000";
}): Promise<string> {
  const body = {
    text: opts.text,
    model_id: opts.modelId ?? Models.elevenlabs.tts(),
    voice_settings: {
      stability: opts.stability ?? 0.5,
      similarity_boost: opts.similarityBoost ?? 0.85,
      style: opts.style ?? 0.4,
      use_speaker_boost: true,
    },
  };
  const fmt = opts.format ?? "mp3_44100_192";
  const url = `${BASE}/text-to-speech/${opts.voiceId}?output_format=${fmt}`;
  const res = await elFetch(url, {
    method: "POST",
    headers: headers(true),
    body: JSON.stringify(body),
  });
  ensureDir(path.dirname(opts.outPath));
  fs.writeFileSync(opts.outPath, Buffer.from(await res.arrayBuffer()));
  addCost("elevenlabs:tts", Pricing.elevenlabsTts({ characters: opts.text.length }));
  log.info("tts", { voiceId: opts.voiceId, chars: opts.text.length, out: opts.outPath });
  return opts.outPath;
}

/* --------------------------- Voice cloning (Instant Voice Clone) --------------------------- */

export async function cloneVoice(opts: {
  name: string;
  filePaths: string[];   // 1-3 minute samples
  description?: string;
  labels?: Record<string, string>;
}): Promise<{ voice_id: string }> {
  const fd = new FormData();
  fd.set("name", opts.name);
  if (opts.description) fd.set("description", opts.description);
  if (opts.labels) fd.set("labels", JSON.stringify(opts.labels));
  for (const p of opts.filePaths) {
    const buf = fs.readFileSync(p);
    const blob = new Blob([buf], { type: "audio/mpeg" });
    fd.append("files", blob, path.basename(p));
  }
  const res = await elFetch(`${BASE}/voices/add`, {
    method: "POST",
    headers: headers(false),
    body: fd as any,
  });
  const json: any = await res.json();
  log.info("voice.clone.ok", { voice_id: json.voice_id, name: opts.name });
  return { voice_id: json.voice_id };
}

export async function listVoices(): Promise<Array<{ voice_id: string; name: string }>> {
  const res = await elFetch(`${BASE}/voices`, { headers: headers() });
  const json: any = await res.json();
  return (json.voices ?? []).map((v: any) => ({ voice_id: v.voice_id, name: v.name }));
}

/* --------------------------- Music --------------------------- */

export async function generateMusic(opts: {
  prompt: string;
  outPath: string;
  durationMs?: number;
  format?: "mp3_44100_128";
}): Promise<string> {
  const body = {
    prompt: opts.prompt,
    music_length_ms: opts.durationMs ?? 30_000,
    output_format: opts.format ?? "mp3_44100_128",
  };
  const res = await elFetch(`${BASE}/music`, {
    method: "POST",
    headers: headers(true),
    body: JSON.stringify(body),
  });
  ensureDir(path.dirname(opts.outPath));
  fs.writeFileSync(opts.outPath, Buffer.from(await res.arrayBuffer()));
  addCost("elevenlabs:music", Pricing.elevenlabsMusic({ durationSec: (body.music_length_ms ?? 30000) / 1000 }));
  log.info("music.ok", { out: opts.outPath, ms: body.music_length_ms });
  return opts.outPath;
}

/* --------------------------- Sound effects --------------------------- */

export async function sfx(opts: {
  prompt: string;
  outPath: string;
  durationSec?: number;
}): Promise<string> {
  const body: any = { text: opts.prompt };
  if (opts.durationSec) body.duration_seconds = opts.durationSec;
  const res = await elFetch(`${BASE}/sound-generation`, {
    method: "POST",
    headers: headers(true),
    body: JSON.stringify(body),
  });
  ensureDir(path.dirname(opts.outPath));
  fs.writeFileSync(opts.outPath, Buffer.from(await res.arrayBuffer()));
  log.info("sfx.ok", { out: opts.outPath });
  return opts.outPath;
}
