/* Actor bible — generate the canonical reference + N identity-preserving variants. */

import path from "node:path";
import fs from "node:fs";
import { imagenGenerate, nanoBananaEdit, visionJudge } from "../lib/gemini.js";
import { cloneVoice } from "../lib/elevenlabs.js";
import { completeJSON } from "../lib/anthropic.js";
import { Models, Defaults } from "../config/models.js";
import { actorDir, actorVariantsDir, ensureDir, exists, slugify, writeJson, readJson } from "../utils/fs.js";
import { logger } from "../utils/log.js";
import { bus } from "../utils/events.js";
import { summarizeVariantPreferences } from "./preferences.js";

const log = logger("actor");

export type ActorProfile = {
  slug: string;
  name: string;
  spec: string;                  // free-form description ("28yo female, soft features, brown hair…")
  reference_prompt: string;      // exact prompt used for the canonical portrait
  reference_image: string;       // relative path to reference.png
  variants: Array<{
    id: string;
    file: string;                // relative path to variant png
    wardrobe: string;
    setting: string;
    lighting: string;
    angle: string;
    expression: string;
    prompt: string;
  }>;
  voice_id?: string;
  voice_name?: string;
  tone?: string;
  created_at: number;
};

const ENV_AXES = {
  wardrobes: ["casual t-shirt + jeans", "business-casual blazer", "athleisure hoodie", "soft loungewear", "knit cardigan over tee", "denim jacket"],
  settings: ["modern home office with plants", "indie coffee shop", "sun-lit bedroom", "outdoor city sidewalk", "bright kitchen counter", "rooftop golden hour"],
  lighting: ["natural window light", "warm golden hour", "cool office daylight", "soft overhead studio", "warm evening lamp", "diffuse cloudy daylight"],
  angles: ["straight-on eye level", "3/4 angle from left", "3/4 angle from right", "slight low angle hero", "slight high angle"],
  expressions: ["neutral confident", "warm smile", "thoughtful, eyebrow raised", "subtle laugh", "surprised, eyes wide", "approving nod"],
};

function sampleAxes(seed: number) {
  const pick = <T,>(arr: T[]) => arr[seed % arr.length]!;
  return {
    wardrobe: pick(ENV_AXES.wardrobes),
    setting: pick(ENV_AXES.settings.slice().sort(() => 0.5 - Math.random())),
    lighting: pick(ENV_AXES.lighting),
    angle: pick(ENV_AXES.angles),
    expression: pick(ENV_AXES.expressions),
  };
}

const PRESERVE_CLAUSE =
  "Keep the same person's exact face, identity, jawline, eye color, hair texture, skin tone, freckles, micro-features, and proportions identical to the reference. Change only the listed attributes. Photorealistic, 35mm, sharp focus, natural skin texture (no plastic skin), subtle imperfections (slight flyaway hair, real pores).";

export type CreateActorOpts = {
  name: string;
  spec: string;                       // user description
  variantCount?: number;
  voiceSamplePaths?: string[];        // optional, will clone voice
  voiceName?: string;
  tone?: string;
};

export async function buildActorBible(opts: CreateActorOpts): Promise<ActorProfile> {
  const slug = slugify(opts.name);
  const dir = actorDir(slug);
  const variantsDir = actorVariantsDir(slug);
  ensureDir(dir);
  ensureDir(variantsDir);

  bus.emitOp({ type: "actor.create.start", payload: { slug, name: opts.name } });

  // 1. Build reference prompt with Claude (turn user spec into a vivid, repeatable description)
  log.info("plan.reference", { slug });
  const planned = await completeJSON<{ reference_prompt: string; tone: string; signature_features: string[] }>(
    `You are a casting director. Turn this informal actor spec into ONE vivid 60-90 word photorealistic portrait prompt for Imagen 4. Include 3-5 SPECIFIC, REPEATABLE features (a small mole, freckle pattern, distinctive nose bridge, hair part, eye shape) so future edits can preserve identity. No camera trickery. Natural lighting. Avoid AI buzzwords. Avoid mentioning age explicitly.

Spec: ${opts.spec}

Return: { "reference_prompt": "...", "tone": "casual/authoritative/playful/etc", "signature_features": ["...","..."] }`,
    { model: Models.claude.worker(), maxTokens: 600 },
  );

  // 2. Imagen 4 reference portrait (9:16 so it composes nicely later)
  const refPath = path.join(dir, "reference.png");
  log.info("imagen.reference", { slug });
  await imagenGenerate({
    prompt: planned.reference_prompt + " 9:16 portrait, head and shoulders centered, medium-tight crop, photorealistic.",
    outPath: refPath,
    aspectRatio: "9:16",
    numberOfImages: 1,
  });
  bus.emitOp({ type: "actor.reference.ready", payload: { slug, file: refPath } });

  // 3. Nano Banana variants
  const N = opts.variantCount ?? Defaults.actor.variantCount;
  const variants: ActorProfile["variants"] = [];
  for (let i = 0; i < N; i++) {
    const ax = sampleAxes(i + 7);
    const id = `v${String(i + 1).padStart(2, "0")}`;
    const file = path.join(variantsDir, `${id}.png`);
    const editPrompt = [
      `${PRESERVE_CLAUSE}`,
      `Place the SAME person in: ${ax.setting}.`,
      `Wardrobe: ${ax.wardrobe}.`,
      `Lighting: ${ax.lighting}.`,
      `Camera angle: ${ax.angle}.`,
      `Expression: ${ax.expression}.`,
      `Vertical 9:16 framing, head + upper body, looking toward camera.`,
    ].join(" ");
    log.info("nano-banana.variant", { slug, id, ax });
    try {
      await nanoBananaEdit({
        prompt: editPrompt,
        referenceImages: [refPath],
        outPath: file,
      });
      variants.push({
        id, file,
        wardrobe: ax.wardrobe,
        setting: ax.setting,
        lighting: ax.lighting,
        angle: ax.angle,
        expression: ax.expression,
        prompt: editPrompt,
      });
      bus.emitOp({ type: "actor.variant.added", payload: { slug, id, file } });
    } catch (e: any) {
      log.warn("variant.fail", { id, err: e?.message });
    }
  }

  // 4. Voice clone (optional)
  let voice_id: string | undefined;
  if (opts.voiceSamplePaths?.length) {
    log.info("voice.clone", { name: opts.voiceName ?? opts.name });
    const v = await cloneVoice({
      name: opts.voiceName ?? opts.name,
      filePaths: opts.voiceSamplePaths,
      description: `AI ad actor voice for ${opts.name}. Tone: ${planned.tone}.`,
    });
    voice_id = v.voice_id;
    bus.emitOp({ type: "actor.voice.cloned", payload: { slug, voice_id } });
  }

  const profile: ActorProfile = {
    slug,
    name: opts.name,
    spec: opts.spec,
    reference_prompt: planned.reference_prompt,
    reference_image: path.relative(dir, refPath),
    variants: variants.map((v) => ({ ...v, file: path.relative(dir, v.file) })),
    voice_id,
    voice_name: opts.voiceName,
    tone: planned.tone ?? opts.tone,
    created_at: Date.now(),
  };
  writeJson(path.join(dir, "profile.json"), profile);
  bus.emitOp({ type: "actor.create.done", payload: { slug, variants: variants.length } });
  return profile;
}

/* --------- Loaders / queries used by the rest of the pipeline --------- */

export function loadActor(slug: string): ActorProfile {
  const p = path.join(actorDir(slug), "profile.json");
  if (!exists(p)) throw new Error(`actor not found: ${slug} (no ${p})`);
  return readJson<ActorProfile>(p);
}

export function actorAbsPath(actor: ActorProfile, rel: string): string {
  return path.resolve(actorDir(actor.slug), rel);
}

/** Pick the variant that best matches a target scene description. Uses Claude for soft matching. */
export async function pickVariantForScene(actor: ActorProfile, sceneHint: string, opts: { projectId?: string } = {}): Promise<ActorProfile["variants"][number]> {
  const prefs = summarizeVariantPreferences(opts.projectId, actor.slug);
  const prompt = `Pick the ONE variant index whose tags best match this scene: "${sceneHint}".${prefs.promptHint}\n\nVariants:\n${actor.variants
    .map((v, i) => `${i}: ${v.setting} | ${v.wardrobe} | ${v.lighting} | ${v.angle} | ${v.expression}`)
    .join("\n")}\n\nRespond JSON: { "index": <number>, "why": "<short>" }`;
  const j = await completeJSON<{ index: number; why: string }>(prompt, { model: Models.claude.worker(), maxTokens: 200 });
  const v = actor.variants[Math.max(0, Math.min(actor.variants.length - 1, j.index))];
  if (!v) throw new Error("no variants in actor");
  log.info("variant.picked", { slug: actor.slug, id: v.id, why: j.why, biased: !!prefs.promptHint });
  return v;
}

/** Quick identity check via vision judge. Returns rough similarity score 0..1. */
export async function identityScore(referencePath: string, candidatePath: string): Promise<number> {
  const ans = await visionJudge(
    `Compare these two images of a face. Reply ONLY with a number 0.00-1.00 representing how likely they are the SAME person (1.00 = certainly same, 0.00 = certainly different). No words.`,
    [referencePath, candidatePath],
  );
  const m = ans.match(/0?\.\d+|1\.0+|0|1/);
  const n = m ? parseFloat(m[0]) : 0.5;
  return isFinite(n) ? n : 0.5;
}

/** Regenerate specific variant slots (used after manual QA). */
export async function regenerateVariants(slug: string, ids: string[]): Promise<ActorProfile> {
  const profile = loadActor(slug);
  const dir = actorDir(slug);
  const refAbs = path.resolve(dir, profile.reference_image);
  for (const id of ids) {
    const idx = profile.variants.findIndex((v) => v.id === id);
    if (idx < 0) continue;
    const ax = sampleAxes(idx + Math.floor(Math.random() * 100));
    const file = path.join(actorVariantsDir(slug), `${id}.png`);
    const prompt = [
      PRESERVE_CLAUSE,
      `Place the SAME person in: ${ax.setting}.`,
      `Wardrobe: ${ax.wardrobe}. Lighting: ${ax.lighting}. Angle: ${ax.angle}. Expression: ${ax.expression}.`,
      `Vertical 9:16, head + upper body.`,
    ].join(" ");
    await nanoBananaEdit({ prompt, referenceImages: [refAbs], outPath: file });
    profile.variants[idx] = {
      id, file: path.relative(dir, file),
      wardrobe: ax.wardrobe, setting: ax.setting, lighting: ax.lighting, angle: ax.angle, expression: ax.expression, prompt,
    };
  }
  writeJson(path.join(dir, "profile.json"), profile);
  return profile;
}
