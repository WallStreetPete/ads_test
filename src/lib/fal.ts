import { fal } from "@fal-ai/client";
import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { Models } from "../config/models.js";
import { logger } from "../utils/log.js";
import { downloadToFile, ensureDir } from "../utils/fs.js";
import { Pricing } from "./pricing.js";
import { addCost } from "./cost-meter.js";
import { probeDuration } from "../utils/video.js";
import { withRateLimit, type Provider } from "./rate-limit.js";

const log = logger("fal");

let _configured = false;
function ensureConfigured() {
  if (_configured) return;
  fal.config({ credentials: env().FAL_KEY });
  _configured = true;
}

async function uploadFile(filePath: string): Promise<string> {
  ensureConfigured();
  const buf = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase().replace(".", "") || "bin";
  const mime =
    ext === "png" ? "image/png" :
    ext === "jpg" || ext === "jpeg" ? "image/jpeg" :
    ext === "mp3" ? "audio/mpeg" :
    ext === "wav" ? "audio/wav" :
    ext === "mp4" ? "video/mp4" :
    "application/octet-stream";
  const blob = new Blob([buf], { type: mime });
  const file = new File([blob], path.basename(filePath), { type: mime });
  const url = await fal.storage.upload(file);
  log.debug("upload", { file: path.basename(filePath), url });
  return url;
}

function providerFor(model: string): Provider {
  if (model.includes("hedra")) return "hedra";
  if (model.includes("sync-lipsync")) return "sync";
  if (model.includes("kling")) return "kling";
  if (model.includes("whisper")) return "whisper";
  return "kling"; // default Fal pool
}

async function runModel<T = any>(model: string, input: Record<string, unknown>): Promise<T> {
  ensureConfigured();
  return withRateLimit(providerFor(model), async () => {
    log.info("subscribe", { model });
    const result: any = await fal.subscribe(model, { input, logs: false });
    return (result?.data ?? result) as T;
  });
}

/* --------------------------- Hedra Character-3 (talking head) ---------------------------
   Endpoint: fal-ai/hedra/character-3
   Required: image_url, audio_url
   Optional: prompt, aspect_ratio (16:9|9:16|1:1), resolution (540p|720p), duration (5|10) */

export async function hedraCharacter3(opts: {
  imagePath: string;
  audioPath: string;
  outPath: string;
  prompt?: string;
  aspectRatio?: "9:16" | "16:9" | "1:1";
  resolution?: "540p" | "720p";
  durationSec?: 5 | 10;
}): Promise<string> {
  const imageUrl = await uploadFile(opts.imagePath);
  const audioUrl = await uploadFile(opts.audioPath);
  const input: Record<string, unknown> = {
    image_url: imageUrl,
    audio_url: audioUrl,
    prompt: opts.prompt ?? "natural speaking, micro-expressions, realistic eye-line",
    aspect_ratio: opts.aspectRatio ?? "9:16",
    resolution: opts.resolution ?? "720p",
  };
  if (opts.durationSec) input.duration = String(opts.durationSec);
  const data: any = await runModel(Models.fal.hedra, input);
  const url = extractVideoUrl(data);
  if (!url) throw new Error(`Hedra: no video URL in response: ${JSON.stringify(data).slice(0, 300)}`);
  await downloadToFile(url, opts.outPath);
  const dur = opts.durationSec ?? (await probeDuration(opts.outPath).catch(() => 8));
  addCost("fal:hedra", Pricing.hedra({ durationSec: dur }));
  return opts.outPath;
}

/* --------------------------- Sync lip-sync post-pass ---------------------------
   Endpoint: fal-ai/sync-lipsync
   Required: video_url, audio_url
   Optional: model ("lipsync-1.6.0" | "lipsync-1.7.1" | "lipsync-1.8.0" | …)
             sync_mode ("cut_off" | "loop" | "bounce" | "silence" | "remap") */

export async function syncLipSync(opts: {
  videoPath: string;
  audioPath: string;
  outPath: string;
  model?: string;             // e.g. "lipsync-1.6.0"
  syncMode?: "cut_off" | "loop" | "bounce" | "silence" | "remap";
}): Promise<{ outPath: string; confidence?: number }> {
  const videoUrl = await uploadFile(opts.videoPath);
  const audioUrl = await uploadFile(opts.audioPath);
  const data: any = await runModel(Models.fal.syncLip, {
    video_url: videoUrl,
    audio_url: audioUrl,
    sync_mode: opts.syncMode ?? "cut_off",
    model: opts.model ?? "lipsync-1.6.0",
  });
  const url = extractVideoUrl(data);
  const confidence =
    data?.confidence ?? data?.score ?? data?.sync_score ?? data?.metrics?.confidence;
  if (!url) throw new Error(`Sync: no video URL in response: ${JSON.stringify(data).slice(0, 300)}`);
  await downloadToFile(url, opts.outPath);
  const dur = await probeDuration(opts.outPath).catch(() => 8);
  addCost("fal:sync-lipsync", Pricing.syncLip({ durationSec: dur }));
  return { outPath: opts.outPath, confidence };
}

function extractVideoUrl(data: any): string | undefined {
  return (
    data?.video?.url ??
    data?.video_url ??
    data?.output?.video?.url ??
    data?.output?.url ??
    data?.url
  );
}

/* --------------------------- Kling 2.1 Pro image-to-video (b-roll) --------------------------- */

export async function klingImageToVideo(opts: {
  imagePath: string;
  prompt: string;
  outPath: string;
  durationSec?: 5 | 10;
  aspectRatio?: "9:16" | "16:9" | "1:1";
  negativePrompt?: string;
}): Promise<string> {
  const imageUrl = await uploadFile(opts.imagePath);
  const data: any = await runModel(Models.fal.klingI2V, {
    image_url: imageUrl,
    prompt: opts.prompt,
    duration: String(opts.durationSec ?? 5),
    aspect_ratio: opts.aspectRatio ?? "9:16",
    ...(opts.negativePrompt ? { negative_prompt: opts.negativePrompt } : {}),
  });
  const url = extractVideoUrl(data);
  if (!url) throw new Error(`Kling: no video URL in response: ${JSON.stringify(data).slice(0, 300)}`);
  await downloadToFile(url, opts.outPath);
  addCost("fal:kling-i2v", Pricing.kling({ durationSec: opts.durationSec ?? 5 }));
  return opts.outPath;
}

/* --------------------------- Whisper (word-level transcripts for captions) --------------------------- */

export type WhisperWord = { text: string; start: number; end: number };
export type WhisperResult = { text: string; chunks?: WhisperWord[]; words?: WhisperWord[] };

export async function whisperTranscribe(opts: {
  audioPath: string;
}): Promise<WhisperResult> {
  const audioUrl = await uploadFile(opts.audioPath);
  const data: any = await runModel(Models.fal.whisper, {
    audio_url: audioUrl,
    task: "transcribe",
    chunk_level: "word",
    version: "3",
  });
  const dur = await probeDuration(opts.audioPath).catch(() => 0);
  if (dur > 0) addCost("fal:whisper", Pricing.whisper({ audioSec: dur }));
  return {
    text: data?.text ?? "",
    chunks: data?.chunks ?? data?.words,
    words: data?.words ?? data?.chunks,
  };
}

export const _falInternal = { uploadFile, runModel };
