/* Tool surface for the director agent.
   We define every tool with Zod schemas and expose them via createSdkMcpServer.
   Tools mutate the project state, emit events, and record ops. */

import { z } from "zod";
import path from "node:path";
import fs from "node:fs";
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { createProject, getProject, listProjects, listOps, listJobs, recordOp, recordJob, recordPreference, updateProject, listAppliedOps, markOpReverted, deletePublication } from "../store/projects.js";
import { buildActorBible, loadActor, regenerateVariants, pickVariantForScene } from "../pipeline/actor.js";
import { generateVoiceover } from "../pipeline/voice.js";
import { ingestUrl, generateHooks, expandToScript } from "../pipeline/script.js";
import { generateTalkingHead } from "../pipeline/talking-head.js";
import { planBroll, listUserClips } from "../pipeline/broll.js";
import { transcribeForCaptions } from "../pipeline/captions.js";
import { generateAdMusic } from "../pipeline/music.js";
import { composeAd } from "../pipeline/compose.js";
import { runQualityGates } from "../pipeline/quality.js";
import { tts, cloneVoice, listVoices } from "../lib/elevenlabs.js";
import { ensureDir, outputDir, writeJson } from "../utils/fs.js";
import { schedulePublication, listScheduled, runDuePublications } from "../publish/scheduler.js";
import { logger } from "../utils/log.js";
import { nanoid } from "nanoid";
import { withCostBucket } from "../lib/cost-meter.js";
import { postWebhook } from "../lib/webhook.js";
import { createBrandKit, getBrandKit, listBrandKits, updateBrandKit, attachBrandKitToProject, projectBrandKitId } from "../store/brand-kits.js";

const log = logger("agent.tools");

const ok = (data: any) => ({ content: [{ type: "text" as const, text: JSON.stringify({ ok: true, ...data }) }] });
const fail = (msg: string) => ({ content: [{ type: "text" as const, text: JSON.stringify({ ok: false, error: msg }) }] });

async function runJob<T>(kind: string, projectId: string | undefined, input: any, fn: () => Promise<T>): Promise<T> {
  const id = `j_${nanoid(8)}`;
  const t0 = Date.now();
  recordJob({ id, projectId, kind, status: "running", input });
  try {
    const { result, cents } = await withCostBucket(fn);
    recordJob({ id, projectId, kind, status: "done", input, output: result, latencyMs: Date.now() - t0, costCents: cents });
    return result;
  } catch (e: any) {
    recordJob({ id, projectId, kind, status: "failed", input, error: e?.message ?? String(e), latencyMs: Date.now() - t0 });
    throw e;
  }
}

/* --------- Project --------- */

const projectCreate = tool(
  "project_create",
  "Create a new project. Use at the start of a session if no project is open.",
  { name: z.string(), brand_color: z.string().optional(), cta_url: z.string().optional() },
  async (args) => {
    const p = createProject(args.name, args.brand_color ?? "#FF3366", args.cta_url);
    return ok({ project: p });
  },
);

const projectState = tool(
  "project_state",
  "Get current project state (actors, ads, scripts, flags). Call at the start of any non-trivial request.",
  { project_id: z.string() },
  async (args) => {
    const p = getProject(args.project_id);
    if (!p) return fail("project not found");
    return ok({ project: p, ops_recent: listOps(args.project_id, 30) });
  },
);

const projectList = tool(
  "project_list",
  "List all projects.",
  {},
  async () => ok({ projects: listProjects() }),
);

/* --------- Actor --------- */

const actorCreate = tool(
  "actor_create",
  "Build a full actor bible: 1 reference portrait + N identity-preserving variants (Imagen + Nano Banana). Optionally clones a voice if voice_sample_paths provided. Long-running (60-120s).",
  {
    project_id: z.string(),
    name: z.string(),
    spec: z.string().describe("Free-form actor description, e.g. '28yo female, soft features, brown hair, coffee-shop vibe'"),
    variant_count: z.number().int().min(1).max(40).default(15),
    voice_sample_paths: z.array(z.string()).optional(),
    voice_name: z.string().optional(),
  },
  async (args) =>
    runJob("actor.create", args.project_id, args, async () => {
      const profile = await buildActorBible({
        name: args.name, spec: args.spec, variantCount: args.variant_count,
        voiceSamplePaths: args.voice_sample_paths, voiceName: args.voice_name,
      });
      updateProject(args.project_id, (s) => {
        if (!s.actors.includes(profile.slug)) s.actors.push(profile.slug);
      });
      recordOp(args.project_id, "actor.created", { slug: profile.slug, variants: profile.variants.length });
      return ok({ actor: profile });
    }),
);

const actorRegenerateVariants = tool(
  "actor_regenerate_variants",
  "Replace specific variant slots with fresh Nano Banana edits.",
  { project_id: z.string(), actor_slug: z.string(), variant_ids: z.array(z.string()) },
  async (args) =>
    runJob("actor.regen", args.project_id, args, async () => {
      const p = await regenerateVariants(args.actor_slug, args.variant_ids);
      recordOp(args.project_id, "actor.variants.regenerated", { slug: args.actor_slug, ids: args.variant_ids });
      return ok({ actor: p });
    }),
);

const actorList = tool(
  "actor_list",
  "List actors registered in this project.",
  { project_id: z.string() },
  async (args) => {
    const p = getProject(args.project_id);
    if (!p) return fail("project not found");
    const actors = p.actors.map((slug) => {
      try { return loadActor(slug); } catch { return null; }
    }).filter(Boolean);
    return ok({ actors });
  },
);

/* --------- Brand kits --------- */

const brandKitCreate = tool(
  "brand_kit_create",
  "Create a reusable brand kit (color, accent, font, logo, tone, CTA). Returns the brand_kit_id.",
  {
    name: z.string(),
    brand_color: z.string(),
    accent_color: z.string().optional(),
    font_family: z.string().optional(),
    logo_path: z.string().optional(),
    tone_of_voice: z.string().optional(),
    cta_url: z.string().optional(),
  },
  async (args) => ok({ brand_kit: createBrandKit(args) }),
);

const brandKitList = tool(
  "brand_kit_list",
  "List all brand kits.",
  {},
  async () => ok({ brand_kits: listBrandKits() }),
);

const brandKitGet = tool(
  "brand_kit_get",
  "Get a brand kit by id.",
  { brand_kit_id: z.string() },
  async (args) => {
    const bk = getBrandKit(args.brand_kit_id);
    if (!bk) return fail("brand kit not found");
    return ok({ brand_kit: bk });
  },
);

const brandKitUpdate = tool(
  "brand_kit_update",
  "Patch a brand kit's fields.",
  {
    brand_kit_id: z.string(),
    name: z.string().optional(),
    brand_color: z.string().optional(),
    accent_color: z.string().optional(),
    font_family: z.string().optional(),
    logo_path: z.string().optional(),
    tone_of_voice: z.string().optional(),
    cta_url: z.string().optional(),
  },
  async (args) => {
    const { brand_kit_id, ...patch } = args;
    const bk = updateBrandKit(brand_kit_id, patch);
    if (!bk) return fail("brand kit not found");
    return ok({ brand_kit: bk });
  },
);

const projectAttachBrandKit = tool(
  "project_attach_brand_kit",
  "Attach a brand kit to a project. Subsequent renders/scripts can resolve brand fields by id instead of plumbing hex per call.",
  { project_id: z.string(), brand_kit_id: z.string().nullable() },
  async (args) => {
    if (args.brand_kit_id && !getBrandKit(args.brand_kit_id)) return fail("brand kit not found");
    attachBrandKitToProject(args.project_id, args.brand_kit_id);
    if (args.brand_kit_id) {
      const bk = getBrandKit(args.brand_kit_id)!;
      updateProject(args.project_id, (s) => {
        s.brand_color = bk.brand_color;
        if (bk.cta_url) s.cta_url = bk.cta_url;
        (s.flags as any).brand_kit_id = bk.id;
      });
    }
    recordOp(args.project_id, "project.brand_kit.attached", { brand_kit_id: args.brand_kit_id });
    return ok({ brand_kit_id: args.brand_kit_id });
  },
);

/* --------- Voice --------- */

const voiceClone = tool(
  "voice_clone",
  "Clone a voice from one or more local audio samples. Returns voice_id.",
  { name: z.string(), file_paths: z.array(z.string()).min(1), description: z.string().optional() },
  async (args) =>
    runJob("voice.clone", undefined, args, async () => {
      const v = await cloneVoice({ name: args.name, filePaths: args.file_paths, description: args.description });
      return ok(v);
    }),
);

const voicePreview = tool(
  "voice_preview",
  "TTS a short test phrase with a given voice_id. Returns the file path.",
  { voice_id: z.string(), text: z.string(), out_path: z.string() },
  async (args) =>
    runJob("voice.preview", undefined, args, async () => {
      await tts({ voiceId: args.voice_id, text: args.text, outPath: args.out_path });
      return ok({ path: args.out_path });
    }),
);

const voiceListAll = tool(
  "voice_list",
  "List all voices on the ElevenLabs account.",
  {},
  async () => ok({ voices: await listVoices() }),
);

/* --------- Script --------- */

const scriptIngestUrl = tool(
  "script_ingest_url",
  "Scrape a landing page and extract a structured product brief.",
  { project_id: z.string(), url: z.string().url() },
  async (args) =>
    runJob("script.ingest", args.project_id, args, async () => {
      const brief = await ingestUrl(args.url);
      updateProject(args.project_id, (s) => { (s.flags as any).brief = brief; });
      recordOp(args.project_id, "script.brief.ingested", { url: args.url });
      return ok({ brief });
    }),
);

const scriptHooks = tool(
  "script_generate_hooks",
  "Generate N short-form hooks from the project brief.",
  { project_id: z.string(), count: z.number().int().default(5), format: z.enum(["PAS","mixed"]).default("mixed") },
  async (args) =>
    runJob("script.hooks", args.project_id, args, async () => {
      const p = getProject(args.project_id); if (!p) return fail("project not found");
      const brief = (p.flags as any).brief;
      if (!brief) return fail("no brief — run script_ingest_url first");
      const hooks = await generateHooks(brief, { count: args.count, format: args.format, projectId: args.project_id });
      return ok({ hooks });
    }),
);

const scriptExpand = tool(
  "script_expand_beats",
  "Expand a hook into a full beat-by-beat script.",
  {
    project_id: z.string(),
    hook: z.object({ id: z.string(), format: z.string(), line: z.string(), rationale: z.string().optional() }),
    duration_sec: z.number().int().default(20),
    cta_url: z.string().optional(),
  },
  async (args) =>
    runJob("script.expand", args.project_id, args, async () => {
      const p = getProject(args.project_id); if (!p) return fail("project not found");
      const brief = (p.flags as any).brief; if (!brief) return fail("no brief");
      const script = await expandToScript(brief, args.hook as any, { durationSec: args.duration_sec, ctaUrl: args.cta_url });
      return ok({ script });
    }),
);

/* --------- Scene / talking-head / broll --------- */

const sceneTalkingHead = tool(
  "scene_generate_talking_head",
  "Generate a talking-head clip via Veo 3.1 (fallback Hedra) + sync 1.6 lip-sync. Long-running.",
  {
    project_id: z.string(),
    actor_slug: z.string(),
    variant_id: z.string().optional(),
    voice_path: z.string(),
    out_path: z.string(),
    duration_sec: z.number().int().default(8),
    prompt: z.string().optional(),
    force_fallback: z.boolean().default(false),
  },
  async (args) =>
    runJob("scene.talking_head", args.project_id, args, async () => {
      const actor = loadActor(args.actor_slug);
      const r = await generateTalkingHead({
        actor, variantId: args.variant_id, voicePath: args.voice_path, outPath: args.out_path,
        prompt: args.prompt, durationSec: args.duration_sec, forceFallback: args.force_fallback,
      });
      return ok(r);
    }),
);

const sceneBrollPlan = tool(
  "scene_plan_broll",
  "Choose a b-roll clip per beat — prefer user-uploaded clips, fall back to Kling generations.",
  {
    project_id: z.string(),
    script_json: z.string().describe("Full ad script JSON (output of script_expand_beats)"),
    out_dir: z.string(),
  },
  async (args) =>
    runJob("scene.broll", args.project_id, args, async () => {
      const script = JSON.parse(args.script_json);
      const p = getProject(args.project_id); if (!p) return fail("project not found");
      const brief = (p.flags as any).brief; if (!brief) return fail("no brief");
      const broll = await planBroll({ script, brief, outDir: args.out_dir });
      return ok({ broll });
    }),
);

const sceneListUserClips = tool(
  "scene_list_user_clips",
  "List clips the user dropped into assets/product-clips/.",
  {},
  async () => ok({ clips: listUserClips() }),
);

/* --------- Render / quality --------- */

const renderAd = tool(
  "render_ad",
  "Compose talking-head + b-roll + captions + music + CTA into a final 9:16 H.264 MP4.",
  {
    project_id: z.string(),
    script_json: z.string(),
    talking_head_path: z.string(),
    voice_path: z.string(),
    music_path: z.string().optional(),
    broll_choices_json: z.string(),
    captions_json_path: z.string(),
    out_dir: z.string(),
    brand_color: z.string().optional(),
    cta_url: z.string().optional(),
    brand_kit_id: z.string().optional().describe("Resolves brand_color + cta_url from the kit if provided."),
    caption_style: z.enum(["popping", "karaoke", "static"]).optional().describe("popping = word pops in brand color (default); karaoke = sentence-line, words flip color as spoken; static = single legible line, no animation."),
  },
  async (args) =>
    runJob("render.ad", args.project_id, args, async () => {
      const script = JSON.parse(args.script_json);
      const broll = JSON.parse(args.broll_choices_json);
      const captions = JSON.parse(fs.readFileSync(args.captions_json_path, "utf-8")).words;

      // Resolve brand: explicit args > brand_kit_id > project's attached kit > defaults.
      const resolvedKitId = args.brand_kit_id ?? projectBrandKitId(args.project_id);
      const kit = resolvedKitId ? getBrandKit(resolvedKitId) : null;
      const brandColor = args.brand_color ?? kit?.brand_color ?? "#FF3366";
      const ctaUrl = args.cta_url ?? kit?.cta_url ?? "";
      if (!ctaUrl) return fail("cta_url required (pass directly or attach a brand kit with one)");

      const r = await composeAd({
        script, talkingHeadPath: args.talking_head_path, voicePath: args.voice_path,
        musicPath: args.music_path, brollChoices: broll, outDir: args.out_dir,
        brand: { color: brandColor, ctaUrl },
        captions, captionStyle: args.caption_style,
      });
      const adId = `ad_${nanoid(8)}`;
      recordOp(args.project_id, "ad.completed", { ad_id: adId, final_path: r.finalPath });
      postWebhook({ type: "ad.completed", project_id: args.project_id, ad_id: adId, final_path: r.finalPath });
      return ok({ ...r, ad_id: adId });
    }),
);

const qualityCheck = tool(
  "quality_check",
  "Run all six quality gates on a finished ad.",
  {
    project_id: z.string(),
    final_path: z.string(),
    voice_path: z.string(),
    captions_json_path: z.string(),
    identity_score: z.number().optional(),
    identity_ref_path: z.string().optional(),
    lipsync_confidence: z.number().optional(),
    target_duration_sec: z.number().int(),
  },
  async (args) => {
    const r = await runQualityGates({
      finalPath: args.final_path, voicePath: args.voice_path, captionsPath: args.captions_json_path,
      identityScore: args.identity_score, identityRefPath: args.identity_ref_path,
      lipSyncConfidence: args.lipsync_confidence,
      targetDurationSec: args.target_duration_sec,
    });
    return ok(r);
  },
);

/* --------- Music + captions --------- */

const musicGenerate = tool(
  "music_generate",
  "Generate a music bed sized to the ad duration (ElevenLabs Music).",
  { project_id: z.string(), brand_tone: z.string(), duration_sec: z.number().int(), out_dir: z.string(), prompt: z.string().optional() },
  async (args) => runJob("music.generate", args.project_id, args, async () => ({ ok: true, path: await generateAdMusic({ brandTone: args.brand_tone, durationSec: args.duration_sec, outDir: args.out_dir, prompt: args.prompt }) })),
);

const captionsTranscribe = tool(
  "captions_transcribe",
  "Run Whisper on a voiceover MP3 → word-level SRT + JSON for caption overlays.",
  { project_id: z.string(), audio_path: z.string(), out_dir: z.string() },
  async (args) => runJob("captions.transcribe", args.project_id, args, async () => ok(await transcribeForCaptions({ audioPath: args.audio_path, outDir: args.out_dir }))),
);

/* --------- Publishing --------- */

const publishSchedule = tool(
  "publish_schedule",
  "Schedule an already-rendered ad to one or more platforms. ALWAYS confirm with the user before calling.",
  {
    project_id: z.string(),
    ad_id: z.string(),
    final_path: z.string(),
    platforms: z.array(z.enum(["tiktok","reels","shorts","x","linkedin"])),
    scheduled_at_iso: z.string(),
    caption: z.string().optional(),
  },
  async (args) => {
    const ids: string[] = [];
    for (const platform of args.platforms) {
      const id = schedulePublication({
        projectId: args.project_id, adId: args.ad_id, platform,
        scheduledAt: new Date(args.scheduled_at_iso).getTime(),
        finalPath: args.final_path, caption: args.caption,
      });
      ids.push(id);
    }
    recordOp(args.project_id, "publish.scheduled", { ad_id: args.ad_id, platforms: args.platforms, when: args.scheduled_at_iso, publication_ids: ids });
    return ok({ publication_ids: ids });
  },
);

const publishStatus = tool(
  "publish_status",
  "List scheduled / posted / failed publications for a project.",
  { project_id: z.string() },
  async (args) => ok({ scheduled: listScheduled(args.project_id) }),
);

const publishRunDue = tool(
  "publish_run_due",
  "Force-run any due publications now (manual trigger; the worker also runs every minute).",
  {},
  async () => ok({ ran: await runDuePublications() }),
);

/* --------- Memory / preference --------- */

const memoryRecall = tool(
  "memory_recall",
  "Query recent ops in the project ops log.",
  { project_id: z.string(), limit: z.number().int().default(50) },
  async (args) => ok({ ops: listOps(args.project_id, args.limit) }),
);

const memoryUndo = tool(
  "memory_undo",
  "Walk the project ops log and revert the latest reversible operation. Returns what was reverted and what could not be (with reason). Use sparingly — destructive ops (file generation, billed renders) cannot be reversed.",
  { project_id: z.string(), steps: z.number().int().min(1).max(20).default(1) },
  async (args) => {
    const ops = listAppliedOps(args.project_id, 100);
    if (ops.length === 0) return ok({ reverted: [], skipped: [] });
    const reverted: Array<{ id: string; type: string }> = [];
    const skipped: Array<{ id: string; type: string; reason: string }> = [];
    let remaining = args.steps;
    for (const op of ops) {
      if (remaining <= 0) break;
      const payload = JSON.parse(op.payload_json ?? "{}");
      let did = false;
      switch (op.type) {
        case "project.created":
          skipped.push({ id: op.id, type: op.type, reason: "cannot delete the root project op via undo" });
          break;
        case "actor.created": {
          const slug = payload.slug;
          updateProject(args.project_id, (s) => { s.actors = s.actors.filter((a) => a !== slug); });
          markOpReverted(op.id);
          recordOp(args.project_id, "memory.undo", { undone: op.id, type: op.type, slug });
          did = true;
          break;
        }
        case "script.brief.ingested": {
          updateProject(args.project_id, (s) => { delete (s.flags as any).brief; });
          markOpReverted(op.id);
          recordOp(args.project_id, "memory.undo", { undone: op.id, type: op.type });
          did = true;
          break;
        }
        case "publish.scheduled": {
          for (const pid of (payload.publication_ids ?? [])) deletePublication(pid);
          markOpReverted(op.id);
          recordOp(args.project_id, "memory.undo", { undone: op.id, type: op.type });
          did = true;
          break;
        }
        case "actor.variants.regenerated":
          skipped.push({ id: op.id, type: op.type, reason: "regenerated images not snapshotted; manually delete files if needed" });
          break;
        default:
          skipped.push({ id: op.id, type: op.type, reason: "no inverse defined" });
      }
      if (did) { reverted.push({ id: op.id, type: op.type }); remaining--; }
    }
    return ok({ reverted, skipped });
  },
);

const memoryPreference = tool(
  "memory_record_preference",
  "Record a user preference between two options (winner vs loser) for batch A/B learning.",
  { project_id: z.string(), axis: z.string(), winner: z.any(), loser: z.any().optional() },
  async (args) => { recordPreference(args.project_id, args.axis, args.winner, args.loser); return ok({}); },
);

/* --------- Jobs / observability --------- */

const jobsList = tool(
  "jobs_list",
  "List recent jobs (tool calls, costs, latencies). Use to debug or inspect cost.",
  { project_id: z.string().optional(), limit: z.number().int().default(50) },
  async (args) => ok({ jobs: listJobs(args.project_id, args.limit) }),
);

/* --------- Server --------- */

export const studioMcp = createSdkMcpServer({
  name: "ai-ad-studio",
  version: "0.1.0",
  tools: [
    projectCreate, projectState, projectList,
    brandKitCreate, brandKitList, brandKitGet, brandKitUpdate, projectAttachBrandKit,
    actorCreate, actorRegenerateVariants, actorList,
    voiceClone, voicePreview, voiceListAll,
    scriptIngestUrl, scriptHooks, scriptExpand,
    sceneTalkingHead, sceneBrollPlan, sceneListUserClips,
    musicGenerate, captionsTranscribe,
    renderAd, qualityCheck,
    publishSchedule, publishStatus, publishRunDue,
    memoryRecall, memoryUndo, memoryPreference,
    jobsList,
  ],
});
