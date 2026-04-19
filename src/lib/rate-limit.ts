/* Per-provider concurrency caps. Each provider has its own queue so a slow
   Veo render doesn't block parallel ElevenLabs TTS calls.

   Tunables (override via env, e.g. RATE_VEO=2):
     veo=1, hedra=2, sync=4, kling=4, whisper=4, imagen=2, nanoBanana=4,
     gemini=4 (catch-all for vision-judge), anthropic=8, elevenlabs=8 */

import PQueue from "p-queue";

export type Provider =
  | "veo" | "hedra" | "sync" | "kling" | "whisper"
  | "imagen" | "nanoBanana" | "gemini"
  | "anthropic" | "elevenlabs";

const DEFAULTS: Record<Provider, number> = {
  veo: 1, hedra: 2, sync: 4, kling: 4, whisper: 4,
  imagen: 2, nanoBanana: 4, gemini: 4,
  anthropic: 8, elevenlabs: 8,
};

const queues: Partial<Record<Provider, PQueue>> = {};

function concurrencyFor(p: Provider): number {
  const envKey = `RATE_${p.toUpperCase()}`;
  const v = process.env[envKey];
  const n = v ? Number(v) : DEFAULTS[p];
  return Number.isFinite(n) && n > 0 ? n : DEFAULTS[p];
}

function queue(p: Provider): PQueue {
  let q = queues[p];
  if (!q) {
    q = new PQueue({ concurrency: concurrencyFor(p) });
    queues[p] = q;
  }
  return q;
}

export function withRateLimit<T>(p: Provider, fn: () => Promise<T>): Promise<T> {
  return queue(p).add(fn, { throwOnTimeout: true }) as Promise<T>;
}

/** Inspect current depth — used by /api/health and tests. */
export function rateLimitState(): Record<string, { size: number; pending: number; concurrency: number }> {
  const out: Record<string, { size: number; pending: number; concurrency: number }> = {};
  for (const [name, q] of Object.entries(queues)) {
    if (!q) continue;
    out[name] = { size: q.size, pending: q.pending, concurrency: q.concurrency };
  }
  return out;
}
