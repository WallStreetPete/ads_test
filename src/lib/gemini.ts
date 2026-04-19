import { GoogleGenAI } from "@google/genai";
import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { Models } from "../config/models.js";
import { logger } from "../utils/log.js";
import { ensureDir } from "../utils/fs.js";
import { Pricing } from "./pricing.js";
import { addCost } from "./cost-meter.js";
import { withRateLimit } from "./rate-limit.js";

const log = logger("gemini");

let _client: GoogleGenAI | null = null;
export function gemini(): GoogleGenAI {
  if (_client) return _client;
  _client = new GoogleGenAI({ apiKey: env().GEMINI_API_KEY });
  return _client;
}

/* --------------------------- Imagen 4 --------------------------- */

export type ImagenOpts = {
  prompt: string;
  outPath: string;
  aspectRatio?: "1:1" | "9:16" | "16:9" | "3:4" | "4:3";
  numberOfImages?: number;
  negativePrompt?: string;
};

export async function imagenGenerate(opts: ImagenOpts): Promise<string[]> {
  return withRateLimit("imagen", () => _imagenGenerate(opts));
}

async function _imagenGenerate(opts: ImagenOpts): Promise<string[]> {
  const res: any = await gemini().models.generateImages({
    model: Models.gemini.image(),
    prompt: opts.prompt,
    config: {
      numberOfImages: opts.numberOfImages ?? 1,
      aspectRatio: opts.aspectRatio ?? "9:16",
      ...(opts.negativePrompt ? { negativePrompt: opts.negativePrompt } : {}),
    },
  });
  const files: string[] = [];
  const base = opts.outPath.replace(/\.png$/i, "");
  const items: any[] = res.generatedImages ?? [];
  for (let i = 0; i < items.length; i++) {
    const img = items[i];
    const b64 = img?.image?.imageBytes;
    if (!b64) continue;
    const file = items.length === 1 ? `${base}.png` : `${base}-${i + 1}.png`;
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, Buffer.from(b64, "base64"));
    files.push(file);
  }
  addCost("gemini:imagen", Pricing.imagen({ images: files.length }));
  log.info("imagen", { n: files.length, model: Models.gemini.image() });
  return files;
}

/* --------------------------- Nano Banana (gemini-2.5-flash-image) ---------------------------
   The identity-preserving editor. Pass reference image(s) + edit prompt. */

export type NanoBananaOpts = {
  prompt: string;
  referenceImages: string[]; // file paths (PNG/JPG)
  outPath: string;
  numberOfImages?: number;
};

export async function nanoBananaEdit(opts: NanoBananaOpts): Promise<string[]> {
  return withRateLimit("nanoBanana", () => _nanoBananaEdit(opts));
}

async function _nanoBananaEdit(opts: NanoBananaOpts): Promise<string[]> {
  const parts: any[] = [];
  parts.push({ text: opts.prompt });
  for (const ref of opts.referenceImages) {
    const buf = fs.readFileSync(ref);
    parts.push({
      inlineData: {
        mimeType: ref.toLowerCase().endsWith(".jpg") || ref.toLowerCase().endsWith(".jpeg") ? "image/jpeg" : "image/png",
        data: buf.toString("base64"),
      },
    });
  }
  const res: any = await gemini().models.generateContent({
    model: Models.gemini.nanoBanana(),
    contents: [{ role: "user", parts }],
  });
  const out: string[] = [];
  const candidates = res?.candidates ?? [];
  let idx = 0;
  const base = opts.outPath.replace(/\.png$/i, "");
  for (const cand of candidates) {
    const cparts = cand?.content?.parts ?? [];
    for (const p of cparts) {
      const data = p?.inlineData?.data ?? p?.inline_data?.data;
      if (data) {
        const file = (opts.numberOfImages ?? 1) === 1 && out.length === 0 ? `${base}.png` : `${base}-${idx + 1}.png`;
        ensureDir(path.dirname(file));
        fs.writeFileSync(file, Buffer.from(data, "base64"));
        out.push(file);
        idx++;
      }
    }
  }
  addCost("gemini:nano-banana", Pricing.nanoBanana({ images: Math.max(1, out.length) }));
  log.info("nano-banana", { n: out.length, refs: opts.referenceImages.length });
  return out;
}

/* --------------------------- Veo 3.1 (image-to-video) --------------------------- */

export type VeoOpts = {
  prompt: string;
  imagePath: string;        // first frame
  outPath: string;
  durationSec?: number;     // 4–8 typical, plan can stitch
  aspectRatio?: "9:16" | "16:9" | "1:1";
  negativePrompt?: string;
};

/**
 * Image-to-video via Veo 3.1. This SDK exposes long-running operations; we poll until done,
 * then write the resulting MP4 to opts.outPath.
 */
export async function veoImageToVideo(opts: VeoOpts): Promise<string> {
  return withRateLimit("veo", () => _veoImageToVideo(opts));
}

async function _veoImageToVideo(opts: VeoOpts): Promise<string> {
  const client = gemini();
  const buf = fs.readFileSync(opts.imagePath);
  const isJpg = /\.(jpe?g)$/i.test(opts.imagePath);

  // The Gemini JS SDK exposes models.generateVideos for Veo. The shape is similar across versions.
  const startReq: any = {
    model: Models.gemini.veo(),
    prompt: opts.prompt,
    image: {
      imageBytes: buf.toString("base64"),
      mimeType: isJpg ? "image/jpeg" : "image/png",
    },
    config: {
      aspectRatio: opts.aspectRatio ?? "9:16",
      ...(opts.negativePrompt ? { negativePrompt: opts.negativePrompt } : {}),
      ...(opts.durationSec ? { durationSeconds: opts.durationSec } : {}),
    },
  };

  log.info("veo.start", { model: startReq.model, dur: opts.durationSec });
  let op: any = await (client.models as any).generateVideos(startReq);

  // Poll until done. The current @google/genai SDK accepts the whole operation object
  // and returns a refreshed one. Older revisions used `{ name }` — handle both.
  const start = Date.now();
  while (op && op.done !== true) {
    await new Promise((r) => setTimeout(r, 5000));
    try {
      op = await (client.operations as any).getVideosOperation({ operation: op });
    } catch {
      op = await (client.operations as any).getVideosOperation({ name: op?.name });
    }
    if (Date.now() - start > 10 * 60_000) throw new Error("Veo timeout (>10m)");
  }

  // Response shape varies across SDK revisions: try the common paths.
  const generated =
    op?.response?.generatedVideos?.[0]?.video ??
    op?.response?.generated_videos?.[0]?.video ??
    op?.result?.generatedVideos?.[0]?.video ??
    op?.response?.videos?.[0];
  if (!generated) throw new Error(`Veo: no video in response: ${JSON.stringify(op).slice(0, 300)}`);

  ensureDir(path.dirname(opts.outPath));
  const inlineBytes = generated.videoBytes ?? generated.video_bytes ?? generated.bytesBase64Encoded;
  const downloadUri = generated.uri ?? generated.gcsUri ?? generated.url;

  if (inlineBytes) {
    fs.writeFileSync(opts.outPath, Buffer.from(inlineBytes, "base64"));
  } else if (downloadUri) {
    // Prefer the SDK's files.download (handles auth headers) when available.
    const filesApi: any = (client as any).files;
    if (filesApi?.download) {
      try {
        await filesApi.download({ file: generated, downloadPath: opts.outPath });
      } catch {
        await downloadVeoUri(downloadUri, opts.outPath);
      }
    } else {
      await downloadVeoUri(downloadUri, opts.outPath);
    }
  } else {
    throw new Error("Veo: response missing both videoBytes and uri");
  }
  addCost("gemini:veo", Pricing.veo({ durationSec: opts.durationSec ?? 8 }));
  log.info("veo.done", { out: opts.outPath });
  return opts.outPath;
}

async function downloadVeoUri(uri: string, outPath: string): Promise<void> {
  const key = env().GEMINI_API_KEY;
  // Gemini Files API expects the API key in a header OR as a query param. Try header first.
  let res = await fetch(uri, { headers: { "x-goog-api-key": key } });
  if (!res.ok) {
    const url = uri.includes("?") ? `${uri}&key=${key}` : `${uri}?key=${key}`;
    res = await fetch(url);
  }
  if (!res.ok) throw new Error(`Veo download failed (${res.status})`);
  fs.writeFileSync(outPath, Buffer.from(await res.arrayBuffer()));
}

/* --------------------------- Vision judge --------------------------- */

export async function visionJudge(question: string, imagePaths: string[]): Promise<string> {
  return withRateLimit("gemini", () => _visionJudge(question, imagePaths));
}

async function _visionJudge(question: string, imagePaths: string[]): Promise<string> {
  const parts: any[] = [{ text: question }];
  for (const p of imagePaths) {
    const buf = fs.readFileSync(p);
    parts.push({
      inlineData: {
        mimeType: /\.(jpe?g)$/i.test(p) ? "image/jpeg" : "image/png",
        data: buf.toString("base64"),
      },
    });
  }
  const res: any = await gemini().models.generateContent({
    model: Models.gemini.visionJudge(),
    contents: [{ role: "user", parts }],
  });
  const text =
    res?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text ?? "").join("") ??
    res?.text ??
    "";
  const um: any = (res as any).usageMetadata ?? {};
  addCost("gemini:vision-judge", Pricing.visionJudge({
    inputTokens: um.promptTokenCount ?? 1500,
    outputTokens: um.candidatesTokenCount ?? text.length / 4,
  }));
  return text.trim();
}
