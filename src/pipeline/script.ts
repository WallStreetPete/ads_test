/* Product URL → structured brief → hooks → 20s script with beats. */

import { complete, completeJSON } from "../lib/anthropic.js";
import { scrapeUrl } from "../lib/scrape.js";
import { Models } from "../config/models.js";
import { logger } from "../utils/log.js";
import { summarizeHookPreferences } from "./preferences.js";

const log = logger("script");

export type ProductBrief = {
  url: string;
  product_name: string;
  one_liner: string;
  audience: string;
  problems: string[];        // pains the product solves
  benefits: string[];        // outcomes
  proof_points: string[];    // social proof, stats, integrations
  features_visible_in_demo: string[];
  brand_tone: string;        // "playful", "authoritative", etc
};

export type Hook = {
  id: string;
  format: "PAS" | "AIDA" | "stat" | "question" | "callout" | "story";
  line: string;
  rationale: string;
};

export type ScriptBeat = {
  beat: "hook" | "problem" | "solution" | "proof" | "cta";
  voiceover: string;          // exact words the actor says (with [emotion] tags inline)
  on_screen: string;          // what we see (talking-head OR product clip + caption)
  duration_sec: number;
  emotion: string;
  camera_direction?: string;
};

export type AdScript = {
  hook: Hook;
  beats: ScriptBeat[];
  cta: { line: string; url?: string };
  total_duration_sec: number;
  caption_style: "popping-word" | "karaoke" | "static-line";
};

/* ---------------- Brief ---------------- */

export async function ingestUrl(url: string): Promise<ProductBrief> {
  const scraped = await scrapeUrl(url);
  log.info("scraped", { url, chars: scraped.text.length });
  const brief = await completeJSON<ProductBrief>(
    `Extract a structured product brief from this landing-page text.
URL: ${url}
TEXT (truncated):
${scraped.text.slice(0, 6000)}

Return JSON exactly matching this shape:
{
  "url": "${url}",
  "product_name": "...",
  "one_liner": "12-word value prop",
  "audience": "who this is for",
  "problems": ["pain1", "pain2", "pain3"],
  "benefits": ["outcome1", "outcome2", "outcome3"],
  "proof_points": ["...","..."],
  "features_visible_in_demo": ["thing the user can SEE on screen", "..."],
  "brand_tone": "casual / authoritative / playful / etc"
}`,
    { model: Models.claude.worker(), maxTokens: 1500 },
  );
  return brief;
}

/* ---------------- Hooks ---------------- */

export async function generateHooks(brief: ProductBrief, opts: { count?: number; format?: "PAS" | "mixed"; projectId?: string } = {}): Promise<Hook[]> {
  const count = opts.count ?? 10;
  const format = opts.format ?? "mixed";
  const prefs = summarizeHookPreferences(opts.projectId);
  const j = await completeJSON<{ hooks: Hook[] }>(
    `Write ${count} 1-sentence TikTok-style hooks for this product. Each ≤15 words, scroll-stopping, written for a creator on-camera (NOT a voice-of-god ad). Mix formats unless told otherwise.

Format hint: ${format}
Brand tone: ${brief.brand_tone}
Audience: ${brief.audience}
Pains: ${brief.problems.join("; ")}
Benefits: ${brief.benefits.join("; ")}${prefs.promptHint}

Return JSON: { "hooks": [ { "id":"h1", "format":"PAS|AIDA|stat|question|callout|story", "line":"...", "rationale":"why this works" } ] }`,
    { model: Models.claude.worker(), maxTokens: 2000 },
  );
  if (prefs.topFormats.length) log.info("hooks.biased", { topFormats: prefs.topFormats, n: j.hooks?.length });
  return j.hooks;
}

/* ---------------- Beat-by-beat script ---------------- */

export async function expandToScript(brief: ProductBrief, hook: Hook, opts: { durationSec?: number; ctaUrl?: string } = {}): Promise<AdScript> {
  const dur = opts.durationSec ?? 20;
  const j = await completeJSON<AdScript>(
    `Write a ${dur}-second short-form video ad script for the chosen hook. Format: vertical 9:16, founder-led creator style (NOT corporate VO).

Hook: "${hook.line}" (${hook.format})
Brand: ${brief.product_name} — ${brief.one_liner}
Audience: ${brief.audience}
Pains: ${brief.problems.join("; ")}
Benefits: ${brief.benefits.join("; ")}
Demo features visible on screen: ${brief.features_visible_in_demo.join("; ")}
Tone: ${brief.brand_tone}
${opts.ctaUrl ? `CTA URL: ${opts.ctaUrl}` : ""}

Constraints:
- First word of voiceover MUST land in the first 1.5s.
- Beats: hook (0-3s, talking-head), problem (3-6s, talking-head), solution (6-13s, PRODUCT-CLIP w/ continuous VO), proof (13-17s, talking-head), cta (17-${dur}s, CTA card or talking-head).
- Voiceover lines: real spoken English, not slogans. Include ElevenLabs v3 emotion tags inline like [excited], [whisper], [thoughtful].
- on_screen: short, concrete description ("close-up of dashboard, mouse hovers Add Integration button").
- camera_direction: optional, only when meaningful ("slow dolly in", "snap-zoom on cursor").
- caption_style: "popping-word".

Return JSON exactly:
{
  "hook": ${JSON.stringify(hook)},
  "beats": [
    { "beat":"hook", "voiceover":"...", "on_screen":"...", "duration_sec":3, "emotion":"surprised", "camera_direction":"..." },
    { "beat":"problem", "voiceover":"...", "on_screen":"...", "duration_sec":3, "emotion":"frustrated" },
    { "beat":"solution", "voiceover":"...", "on_screen":"product clip showing X", "duration_sec":7, "emotion":"confident" },
    { "beat":"proof", "voiceover":"...", "on_screen":"...", "duration_sec":4, "emotion":"warm" },
    { "beat":"cta", "voiceover":"...", "on_screen":"CTA card with logo + url", "duration_sec":3, "emotion":"upbeat" }
  ],
  "cta": { "line":"...", "url":"${opts.ctaUrl ?? ""}" },
  "total_duration_sec": ${dur},
  "caption_style": "popping-word"
}`,
    { model: Models.claude.director(), maxTokens: 2500, temperature: 0.85 },
  );
  return j;
}

/* ---------------- Convenience: brief → N scripts ---------------- */

export async function generateScripts(brief: ProductBrief, opts: { count?: number; durationSec?: number; ctaUrl?: string } = {}): Promise<AdScript[]> {
  const hooks = await generateHooks(brief, { count: opts.count ?? 5 });
  const out: AdScript[] = [];
  for (const h of hooks) {
    try {
      out.push(await expandToScript(brief, h, { durationSec: opts.durationSec, ctaUrl: opts.ctaUrl }));
    } catch (e: any) {
      log.warn("script.expand.fail", { hook: h.line, err: e?.message });
    }
  }
  return out;
}
