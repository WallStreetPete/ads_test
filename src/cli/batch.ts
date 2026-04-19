#!/usr/bin/env node
import { Command } from "commander";
import path from "node:path";
import { nanoid } from "nanoid";
import PQueue from "p-queue";
import { ensureDirs } from "../config/env.js";
import { ingestUrl, generateHooks, expandToScript, type AdScript } from "../pipeline/script.js";
import { loadActor, pickVariantForScene } from "../pipeline/actor.js";
import { generateVoiceover } from "../pipeline/voice.js";
import { generateTalkingHead } from "../pipeline/talking-head.js";
import { planBroll } from "../pipeline/broll.js";
import { transcribeForCaptions } from "../pipeline/captions.js";
import { generateAdMusic } from "../pipeline/music.js";
import { composeAd } from "../pipeline/compose.js";
import { runQualityGates, type QualityReport } from "../pipeline/quality.js";
import { writeJson, ensureDir, outputDir } from "../utils/fs.js";
import { logger } from "../utils/log.js";
import { Pricing, fmtCents } from "../lib/pricing.js";

const log = logger("cli.batch");

const program = new Command()
  .name("batch")
  .description("Generate N ad variants from one product/actor.")
  .requiredOption("--product <url>", "product landing-page URL")
  .requiredOption("--actor <slug>", "actor bible slug")
  .option("--campaign <name>", "campaign id", () => `c-${nanoid(6)}`, `c-${nanoid(6)}`)
  .option("--count <n>", "how many ads to make", (v) => parseInt(v, 10), 10)
  .option("--duration <sec>", "ad length", (v) => parseInt(v, 10), 20)
  .option("--cta-url <url>", "CTA URL", "")
  .option("--brand-color <hex>", "brand color", "#FF3366")
  .option("--concurrency <n>", "parallel jobs", (v) => parseInt(v, 10), 2)
  .option("--dry-run", "estimate $/tokens and print hooks without firing video gen", false)
  .option("--print-script", "in dry-run, also expand hooks → full beat-by-beat scripts and print them (uses Claude; ~$0.005/script)", false);

program.action(async (opts) => {
  ensureDirs();
  const brief = await ingestUrl(opts.product);
  log.info("brief", { name: brief.product_name });

  const actor = loadActor(opts.actor);
  if (!actor.voice_id) throw new Error(`actor ${actor.slug} has no voice_id`);

  const hooks = await generateHooks(brief, { count: opts.count, format: "mixed" });
  log.info("hooks", { n: hooks.length });

  if (opts.dryRun) {
    const perAd = estimatePerAdCents({ durationSec: opts.duration });
    const total = perAd.cents * Math.min(opts.count, hooks.length);
    console.log(`\n— DRY RUN — no provider calls were billed beyond the brief + hooks generation above.\n`);
    console.log(`Plan:`);
    console.log(`  product:        ${brief.product_name}`);
    console.log(`  actor:          ${actor.slug}`);
    console.log(`  duration:       ${opts.duration}s × ${Math.min(opts.count, hooks.length)} ads`);
    console.log(`  concurrency:    ${opts.concurrency} parallel`);
    console.log(`\nEstimated cost per ad (order-of-magnitude):`);
    for (const line of perAd.lines) console.log(`  ${line.label.padEnd(28)} ${fmtCents(line.cents)}`);
    console.log(`  ${"PER-AD TOTAL".padEnd(28)} ${fmtCents(perAd.cents)}`);
    console.log(`\nEstimated batch total: ${fmtCents(total)}`);
    console.log(`\nHooks (${hooks.length}):`);
    for (const h of hooks) console.log(`  [${h.format}] ${h.line}`);

    if (opts.printScript) {
      console.log(`\nExpanded scripts (--print-script — used Claude, no video gen):`);
      for (const h of hooks.slice(0, opts.count)) {
        try {
          const s = await expandToScript(brief, h, { durationSec: opts.duration, ctaUrl: opts.ctaUrl });
          console.log(`\n  ── ${h.format}: ${h.line}`);
          for (const b of s.beats) {
            console.log(`     [${b.beat} · ${b.duration_sec}s · ${b.emotion}] ${b.voiceover}`);
            if (b.on_screen) console.log(`        on-screen: ${b.on_screen}`);
          }
          console.log(`     CTA → ${s.cta.line}`);
        } catch (e: any) {
          console.log(`     (script expansion failed: ${e?.message ?? e})`);
        }
      }
    }
    console.log(`\nRe-run without --dry-run to actually generate.`);
    return;
  }

  const queue = new PQueue({ concurrency: Math.max(1, opts.concurrency) });
  const manifest: Array<{ adId: string; hook: string; quality?: QualityReport; finalPath?: string; error?: string }> = [];
  const campDir = outputDir(opts.campaign, ".");
  ensureDir(campDir);

  await Promise.all(
    hooks.slice(0, opts.count).map((hook, idx) =>
      queue.add(async () => {
        const adId = `${String(idx + 1).padStart(2, "0")}-${nanoid(5)}`;
        const dir = outputDir(opts.campaign, adId);
        ensureDir(dir);
        try {
          const script: AdScript = await expandToScript(brief, hook, { durationSec: opts.duration, ctaUrl: opts.ctaUrl });
          writeJson(path.join(dir, "config.json"), { adId, brief, script, hook });
          const variant = await pickVariantForScene(actor, `${script.beats[0]!.on_screen}; ${script.beats[0]!.emotion}`);
          const voice = await generateVoiceover({ script, voiceId: actor.voice_id!, outDir: dir });
          const thPath = path.join(dir, "talking-head.mp4");
          const th = await generateTalkingHead({
            actor, variantId: variant.id, voicePath: voice.mp3Path, outPath: thPath,
            durationSec: opts.duration,
          });
          const broll = await planBroll({ script, brief, outDir: dir });
          const caps = await transcribeForCaptions({ audioPath: voice.mp3Path, outDir: dir });
          const musicPath = await generateAdMusic({
            brandTone: brief.brand_tone, durationSec: opts.duration, outDir: dir,
          }).catch(() => undefined);
          const final = await composeAd({
            script, talkingHeadPath: thPath, voicePath: voice.mp3Path, musicPath,
            brollChoices: broll, outDir: dir,
            brand: { color: opts.brandColor, ctaUrl: opts.ctaUrl || brief.url },
            captions: caps.words,
          });
          const quality = await runQualityGates({
            finalPath: final.finalPath, voicePath: voice.mp3Path, captionsPath: caps.jsonPath,
            identityScore: th.identity, lipSyncConfidence: th.lipSyncConfidence,
            targetDurationSec: opts.duration,
          });
          writeJson(path.join(dir, "quality.json"), quality);
          manifest.push({ adId, hook: hook.line, quality, finalPath: final.finalPath });
          log.info("ad.done", { adId, pass: quality.passed });
        } catch (e: any) {
          manifest.push({ adId, hook: hook.line, error: e?.message ?? String(e) });
          log.error("ad.fail", { adId, err: e?.message });
        }
      }),
    ),
  );

  writeJson(path.join(campDir, "manifest.json"), { campaign: opts.campaign, count: manifest.length, ads: manifest });
  const passed = manifest.filter((m) => m.quality?.passed).length;
  console.log(`\n✅ Batch complete: ${passed}/${manifest.length} passed quality.`);
  console.log(`   Manifest: ${path.join(campDir, "manifest.json")}`);
});

function estimatePerAdCents(opts: { durationSec: number }): { cents: number; lines: Array<{ label: string; cents: number }> } {
  const dur = opts.durationSec;
  // Rough characters-per-second of voiceover (~16) → ElevenLabs char count.
  const chars = dur * 16;
  const lines: Array<{ label: string; cents: number }> = [
    { label: "claude (script expand)",   cents: Pricing.anthropic({ model: "claude-opus-4-7", inputTokens: 1500, outputTokens: 1200 }) },
    { label: "elevenlabs tts",           cents: Pricing.elevenlabsTts({ characters: chars }) },
    { label: "veo 3.1 (talking-head)",   cents: Pricing.veo({ durationSec: Math.min(8, dur) }) },
    { label: "fal hedra (fallback est)", cents: Math.ceil(Pricing.hedra({ durationSec: Math.min(8, dur) }) * 0.25) }, // ~25% of ads need fallback
    { label: "fal sync 1.6 lipsync",     cents: Pricing.syncLip({ durationSec: Math.min(8, dur) }) },
    { label: "fal kling b-roll (×2)",    cents: Pricing.kling({ durationSec: 5 }) * 2 },
    { label: "elevenlabs music",         cents: Pricing.elevenlabsMusic({ durationSec: dur }) },
    { label: "fal whisper captions",     cents: Pricing.whisper({ audioSec: dur }) },
    { label: "gemini vision-judge",      cents: Pricing.visionJudge({ inputTokens: 1500, outputTokens: 80 }) },
  ];
  const cents = lines.reduce((s, l) => s + l.cents, 0);
  return { cents, lines };
}

program.parseAsync(process.argv);
