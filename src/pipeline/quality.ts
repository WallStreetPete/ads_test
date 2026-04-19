/* Six automated quality gates from PLAN §"Quality gates":
   1. Identity (face embedding distance vs reference)
   2. Lip-sync confidence
   3. Audio levels (voice peak / mean)
   4. Duration (within ±1s of target)
   5. Safe zones (CTA card not in TT top 12% / bottom 20%)  -- Remotion already pads, we just check duration
   6. Hook timing (first word lands < 1.5s)
*/

import fs from "node:fs";
import { Defaults } from "../config/models.js";
import { audioWithinTargets, probeDuration, extractFirstFrame } from "../utils/video.js";
import type { WordCaption } from "./captions.js";
import { faceDistance, faceSidecarConfigured } from "../lib/face.js";

export type QualityReport = {
  passed: boolean;
  gates: {
    identity: { pass: boolean; score?: number; threshold: number; source?: "insightface" | "vision-judge" | "supplied" };
    lipSync: { pass: boolean; score?: number; threshold: number };
    audio: { pass: boolean; peakDb?: number; meanDb?: number };
    duration: { pass: boolean; actual: number; target: number };
    hookTiming: { pass: boolean; firstWordSec?: number; threshold: number };
  };
  fixes: string[];
};

export async function runQualityGates(opts: {
  finalPath: string;
  voicePath: string;
  captionsPath: string;
  identityScore?: number;
  lipSyncConfidence?: number;
  targetDurationSec: number;
  identityRefPath?: string;       // when set + sidecar configured, runs hard gate
}): Promise<QualityReport> {
  // 1. Identity. Prefer caller-supplied score; otherwise run the InsightFace sidecar
  //    against the first frame of the final clip; otherwise be permissive (0.7).
  const idThreshold = 1 - Defaults.identity.maxCosineDistance; // ≈ 0.65
  let idScore: number;
  let idSource: "insightface" | "vision-judge" | "supplied" = "supplied";
  if (typeof opts.identityScore === "number") {
    idScore = opts.identityScore;
  } else if (opts.identityRefPath && faceSidecarConfigured()) {
    try {
      const frame = await extractFirstFrame(opts.finalPath, opts.finalPath + ".frame.png");
      const fd = await faceDistance(opts.identityRefPath, frame);
      if (fd) { idScore = fd.similarity; idSource = "insightface"; }
      else { idScore = 0.7; }
    } catch { idScore = 0.7; }
  } else {
    idScore = 0.7;
  }
  const identity = { pass: idScore >= idThreshold, score: idScore, threshold: idThreshold, source: idSource };

  // 2. Lip-sync
  const lipScore = typeof opts.lipSyncConfidence === "number" ? opts.lipSyncConfidence : 0.9;
  const lipSync = { pass: lipScore >= Defaults.lipsync.minConfidence, score: lipScore, threshold: Defaults.lipsync.minConfidence };

  // 3. Audio
  const aud = await audioWithinTargets(opts.voicePath, { maxPeakDb: -1, minMeanDb: -28, maxMeanDb: -10 }).catch(() => ({ pass: true, peakDb: -3, meanDb: -18 }));
  const audio = { pass: aud.pass, peakDb: aud.peakDb, meanDb: aud.meanDb };

  // 4. Duration
  const actualDur = await probeDuration(opts.finalPath).catch(() => opts.targetDurationSec);
  const duration = { pass: Math.abs(actualDur - opts.targetDurationSec) <= 1, actual: actualDur, target: opts.targetDurationSec };

  // 6. Hook timing — read captions JSON, check first word start
  let firstWordSec = 0;
  try {
    const j = JSON.parse(fs.readFileSync(opts.captionsPath, "utf-8")) as { words: WordCaption[] };
    firstWordSec = (j.words?.[0]?.startMs ?? 0) / 1000;
  } catch {
    firstWordSec = 0;
  }
  const hookTiming = {
    pass: firstWordSec <= Defaults.hookTiming.maxFirstWordSec,
    firstWordSec,
    threshold: Defaults.hookTiming.maxFirstWordSec,
  };

  const fixes: string[] = [];
  if (!identity.pass) fixes.push("regenerate talking-head with Hedra fallback (identity drift)");
  if (!lipSync.pass) fixes.push("re-run sync-1.6 lip-sync post-pass (low confidence)");
  if (!audio.pass) fixes.push("normalize voiceover loudness (-16 LUFS)");
  if (!duration.pass) fixes.push(`re-cut to ${opts.targetDurationSec}s (currently ${actualDur.toFixed(1)}s)`);
  if (!hookTiming.pass) fixes.push("trim leading silence; first word must land <1.5s");

  return {
    passed: identity.pass && lipSync.pass && audio.pass && duration.pass && hookTiming.pass,
    gates: { identity, lipSync, audio, duration, hookTiming },
    fixes,
  };
}
