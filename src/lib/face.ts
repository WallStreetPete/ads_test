/* InsightFace sidecar client. Falls back to null when FACE_SIDECAR_URL is unset
   or the service is unreachable; callers should treat null as "use vision-judge". */

import { env } from "../config/env.js";
import { logger } from "../utils/log.js";

const log = logger("face");

export type FaceDistance = {
  cosineDistance: number;
  similarity: number;
  passed: boolean;
  threshold: number;
  source: "insightface";
};

export function faceSidecarConfigured(): boolean {
  return !!env().FACE_SIDECAR_URL;
}

export async function faceDistance(refPath: string, candidatePath: string, threshold?: number): Promise<FaceDistance | null> {
  const base = env().FACE_SIDECAR_URL;
  if (!base) return null;
  try {
    const r = await fetch(`${base.replace(/\/$/, "")}/distance`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ref_path: refPath,
        candidate_path: candidatePath,
        threshold: threshold ?? env().FACE_MAX_COSINE_DISTANCE,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) {
      log.warn("face.distance.http", { status: r.status });
      return null;
    }
    const j: any = await r.json();
    return {
      cosineDistance: j.cosine_distance,
      similarity: j.similarity,
      passed: j.passed,
      threshold: j.threshold,
      source: "insightface",
    };
  } catch (e: any) {
    log.warn("face.distance.fail", { err: e?.message });
    return null;
  }
}

export async function faceSidecarHealth(): Promise<{ ok: boolean; model?: string; insightface?: boolean } | null> {
  const base = env().FACE_SIDECAR_URL;
  if (!base) return null;
  try {
    const r = await fetch(`${base.replace(/\/$/, "")}/healthz`, { signal: AbortSignal.timeout(5_000) });
    if (!r.ok) return { ok: false };
    return await r.json();
  } catch {
    return { ok: false };
  }
}
