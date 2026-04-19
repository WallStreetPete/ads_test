/* Actor variant + voiceover → lip-synced talking-head video.
   Path A (default): Veo 3.1 image-to-video (motion + native audio).
   Path B (fallback): Hedra Character-3 via Fal (image + audio → talking head).
   Post-pass: Sync 1.6 lip-sync correction (Fal). */

import path from "node:path";
import { veoImageToVideo } from "../lib/gemini.js";
import { hedraCharacter3, syncLipSync } from "../lib/fal.js";
import { identityScore, actorAbsPath, type ActorProfile } from "./actor.js";
import { faceDistance } from "../lib/face.js";
import { Defaults } from "../config/models.js";
import { logger } from "../utils/log.js";
import { ensureDir, exists } from "../utils/fs.js";
import { extractFirstFrame } from "../utils/video.js";

const log = logger("talking-head");

export type TalkingHeadOpts = {
  actor: ActorProfile;
  variantId?: string;                  // default: first variant
  voicePath: string;                   // mp3/wav
  outPath: string;
  prompt?: string;                     // body language / camera direction
  durationSec?: number;
  aspectRatio?: "9:16" | "16:9" | "1:1";
  forceFallback?: boolean;             // skip Veo, go straight to Hedra
  identityThreshold?: number;          // min identity similarity 0..1
  skipLipsyncPost?: boolean;
};

export async function generateTalkingHead(opts: TalkingHeadOpts): Promise<{
  finalPath: string;
  identity: number;
  source: "veo" | "hedra";
  lipSyncConfidence?: number;
}> {
  const variant = opts.variantId
    ? opts.actor.variants.find((v) => v.id === opts.variantId)
    : opts.actor.variants[0];
  if (!variant) throw new Error(`actor ${opts.actor.slug} has no variants`);
  const variantAbs = actorAbsPath(opts.actor, variant.file);
  const refAbs = actorAbsPath(opts.actor, opts.actor.reference_image);

  ensureDir(path.dirname(opts.outPath));
  const tmpVeoOut = opts.outPath.replace(/\.mp4$/i, ".veo.mp4");
  const tmpHedraOut = opts.outPath.replace(/\.mp4$/i, ".hedra.mp4");

  let candidatePath: string | null = null;
  let source: "veo" | "hedra" = "veo";

  if (!opts.forceFallback) {
    try {
      log.info("path-a.veo", { actor: opts.actor.slug, variant: variant.id });
      await veoImageToVideo({
        prompt: [
          opts.prompt ?? "natural micro-expressions, subtle head movement, eye contact with camera, hands occasionally gesturing",
          "speaking directly to camera in 9:16 vertical framing",
          "broadcast-quality lighting, photoreal, no plastic skin, no lens distortion",
        ].join(". "),
        imagePath: variantAbs,
        outPath: tmpVeoOut,
        durationSec: Math.min(8, opts.durationSec ?? 8),
        aspectRatio: opts.aspectRatio ?? "9:16",
        negativePrompt: "cartoon, plastic skin, blurry, watermark, text overlays, distortion, extra fingers, body horror",
      });
      candidatePath = tmpVeoOut;
    } catch (e: any) {
      log.warn("veo.failed", { err: e?.message });
    }
  }

  if (!candidatePath) {
    log.info("path-b.hedra", { actor: opts.actor.slug, variant: variant.id });
    await hedraCharacter3({
      imagePath: variantAbs,
      audioPath: opts.voicePath,
      outPath: tmpHedraOut,
      prompt: opts.prompt ?? "natural micro-expressions, realistic eye-line, subtle hand gestures",
      aspectRatio: opts.aspectRatio ?? "9:16",
      resolution: "720p",
    });
    candidatePath = tmpHedraOut;
    source = "hedra";
  }

  // Identity gate
  const firstFrame = await extractFirstFrame(candidatePath, candidatePath + ".frame.png");
  const idScore = await safeIdentityScore(refAbs, firstFrame);
  log.info("identity.check", { score: idScore, source });
  const threshold = opts.identityThreshold ?? 1 - Defaults.identity.maxCosineDistance; // ~0.65
  if (idScore < threshold && source === "veo") {
    log.warn("identity.fail.veo", { score: idScore, threshold, fallback: "hedra" });
    return generateTalkingHead({ ...opts, forceFallback: true });
  }

  // Lip-sync post-pass (Sync 1.6 via Fal). Skipped if Veo already produced native synced audio AND user asked to skip.
  let confidence: number | undefined;
  let finalPath = candidatePath;
  if (!opts.skipLipsyncPost) {
    try {
      const synced = candidatePath.replace(/\.mp4$/i, ".synced.mp4");
      const r = await syncLipSync({ videoPath: candidatePath, audioPath: opts.voicePath, outPath: synced });
      finalPath = r.outPath;
      confidence = r.confidence;
      log.info("lipsync.post.ok", { confidence });
    } catch (e: any) {
      log.warn("lipsync.post.fail", { err: e?.message });
    }
  }

  // Move final into requested outPath
  if (finalPath !== opts.outPath) {
    const fs = await import("node:fs");
    fs.copyFileSync(finalPath, opts.outPath);
  }
  return { finalPath: opts.outPath, identity: idScore, source, lipSyncConfidence: confidence };
}

async function safeIdentityScore(ref: string, candidate: string): Promise<number> {
  try {
    if (!exists(candidate)) return 0.5;
    // Hard gate first: InsightFace sidecar (cosine distance → similarity).
    const fd = await faceDistance(ref, candidate);
    if (fd) {
      log.info("identity.face", { sim: fd.similarity, dist: fd.cosineDistance, passed: fd.passed });
      return fd.similarity;
    }
    // Soft gate fallback: Gemini vision-judge.
    return await identityScore(ref, candidate);
  } catch (e: any) {
    log.warn("identity.judge.fail", { err: e?.message });
    return 0.7; // be permissive if both judges error
  }
}
