/* Realistic per-call unit costs in USD cents. Approximate; tune as provider
   pricing shifts. The goal is "right order of magnitude" so /admin/runs and the
   cost meter give users useful signal — not invoice-grade accounting. */

export type CostInput = {
  // Anthropic
  inputTokens?: number;
  outputTokens?: number;
  model?: string;
  // ElevenLabs
  characters?: number;
  // Image / video
  images?: number;
  durationSec?: number;
  // Audio (whisper, music)
  audioSec?: number;
};

const ANTHROPIC_PER_MTOK = {
  // $/1M tokens
  "claude-opus-4-7":   { in: 1500, out: 7500 },   // $15 in / $75 out
  "claude-sonnet-4-6": {  in: 300, out: 1500 },   //  $3 in / $15 out
  "claude-haiku-4-5":  {   in: 80, out:  400 },   // $0.80 in / $4 out
};

function modelTier(model?: string): keyof typeof ANTHROPIC_PER_MTOK {
  if (!model) return "claude-sonnet-4-6";
  if (model.includes("opus")) return "claude-opus-4-7";
  if (model.includes("haiku")) return "claude-haiku-4-5";
  return "claude-sonnet-4-6";
}

export const Pricing = {
  // Anthropic completions — bills $/Mtok; we store cents.
  anthropic(input: CostInput): number {
    const t = ANTHROPIC_PER_MTOK[modelTier(input.model)];
    const inCents = ((input.inputTokens ?? 0) / 1_000_000) * t.in;
    const outCents = ((input.outputTokens ?? 0) / 1_000_000) * t.out;
    return Math.ceil(inCents + outCents);
  },

  // ElevenLabs — Multilingual v2 / eleven_v3: ~$0.30 per 1k chars at the
  // Creator tier; we round to a defensive 33¢.
  elevenlabsTts(input: CostInput): number {
    return Math.ceil(((input.characters ?? 0) / 1000) * 33);
  },
  // Music: ~30¢ for a 30s bed.
  elevenlabsMusic(input: CostInput): number {
    return Math.ceil(((input.durationSec ?? 0) / 30) * 30);
  },

  // Imagen 4 — ~$0.04 / image (Standard).
  imagen(input: CostInput): number {
    return Math.ceil((input.images ?? 1) * 4);
  },
  // Nano Banana edits — ~$0.039 / image.
  nanoBanana(input: CostInput): number {
    return Math.ceil((input.images ?? 1) * 4);
  },
  // Veo 3.1 image-to-video — ~$0.40 per second.
  veo(input: CostInput): number {
    return Math.ceil((input.durationSec ?? 8) * 40);
  },

  // Hedra Character-3 — ~$0.10/s of output (varies by resolution).
  hedra(input: CostInput): number {
    return Math.ceil((input.durationSec ?? 8) * 10);
  },
  // Sync 1.6 — ~$0.05/s of input video.
  syncLip(input: CostInput): number {
    return Math.ceil((input.durationSec ?? 8) * 5);
  },
  // Kling 2.1 Pro — ~$0.42 per 5s clip.
  kling(input: CostInput): number {
    const sec = input.durationSec ?? 5;
    return Math.ceil((sec / 5) * 42);
  },
  // Whisper v3 (Fal) — ~$0.00075/s.
  whisper(input: CostInput): number {
    return Math.ceil((input.audioSec ?? 0) * 0.075);
  },

  // Gemini vision-judge (2.5 flash) — tiny.
  visionJudge(input: CostInput): number {
    const inMtok = ((input.inputTokens ?? 1500) / 1_000_000) * 30;  // $0.30/Mtok in
    const outMtok = ((input.outputTokens ?? 80) / 1_000_000) * 250; // $2.50/Mtok out
    return Math.max(1, Math.ceil(inMtok + outMtok));
  },
};

/** Pretty-format cents for logs. */
export function fmtCents(c: number): string {
  if (c < 100) return `${c}¢`;
  return `$${(c / 100).toFixed(2)}`;
}
