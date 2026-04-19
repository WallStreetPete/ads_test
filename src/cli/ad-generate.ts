#!/usr/bin/env node
import { Command } from "commander";
import path from "node:path";
import fs from "node:fs";
import { nanoid } from "nanoid";
import { ensureDirs, env } from "../config/env.js";
import { ingestUrl, generateHooks, expandToScript } from "../pipeline/script.js";
import { loadActor, pickVariantForScene } from "../pipeline/actor.js";
import { generateVoiceover } from "../pipeline/voice.js";
import { generateTalkingHead } from "../pipeline/talking-head.js";
import { planBroll } from "../pipeline/broll.js";
import { transcribeForCaptions } from "../pipeline/captions.js";
import { generateAdMusic } from "../pipeline/music.js";
import { composeAd } from "../pipeline/compose.js";
import { runQualityGates } from "../pipeline/quality.js";
import { writeJson, ensureDir, outputDir, slugify } from "../utils/fs.js";
import { logger } from "../utils/log.js";

const log = logger("cli.ad-generate");

const program = new Command()
  .name("ad-generate")
  .description("Generate one end-to-end short-form video ad.")
  .requiredOption("--product <url>", "product landing-page URL")
  .requiredOption("--actor <slug>", "actor bible slug (must already exist)")
  .option("--campaign <name>", "campaign id (folder under outputs/)", "default")
  .option("--format <kind>", "hook format: PAS|AIDA|stat|question|callout|story|mixed", "mixed")
  .option("--duration <sec>", "total ad length", (v) => parseInt(v, 10), 20)
  .option("--cta-url <url>", "CTA URL printed on the closing card", "")
  .option("--brand-color <hex>", "brand color for captions/CTA", "#FF3366")
  .option("--variant <id>", "force a specific actor variant (default: best match)")
  .option("--no-music", "skip music bed")
  .option("--no-quality", "skip quality gates")
  .option("--hook <line>", "force a specific hook line instead of generating");

program.action(async (opts) => {
  ensureDirs();
  const adId = nanoid(8);
  const dir = outputDir(opts.campaign, adId);
  ensureDir(dir);
  log.info("ad.start", { adId, campaign: opts.campaign });

  // 1. Brief + hook
  const brief = await ingestUrl(opts.product);
  writeJson(path.join(dir, "brief.json"), brief);
  let hook = opts.hook
    ? { id: "h-user", format: "callout" as const, line: opts.hook, rationale: "user-provided" }
    : (await generateHooks(brief, { count: 5, format: opts.format === "mixed" ? "mixed" : (opts.format as any) }))[0];
  if (!hook) throw new Error("no hook generated");
  log.info("hook", { line: hook.line });

  // 2. Script
  const script = await expandToScript(brief, hook, { durationSec: opts.duration, ctaUrl: opts.ctaUrl });
  writeJson(path.join(dir, "config.json"), {
    adId, campaign: opts.campaign, brief, script, options: opts,
  });
  fs.writeFileSync(
    path.join(dir, "script.md"),
    `# ${brief.product_name} — ${hook.line}\n\n${script.beats.map((b) => `## ${b.beat} (${b.duration_sec}s, ${b.emotion})\n**On-screen**: ${b.on_screen}\n**VO**: ${b.voiceover}\n`).join("\n")}\n\n**CTA**: ${script.cta.line}`,
  );

  // 3. Actor variant
  const actor = loadActor(opts.actor);
  if (!actor.voice_id) throw new Error(`actor ${actor.slug} has no voice_id; clone a voice first`);
  const variant = opts.variant
    ? actor.variants.find((v) => v.id === opts.variant)!
    : await pickVariantForScene(actor, `${script.beats[0]!.on_screen}; ${script.beats[0]!.emotion}`);
  log.info("variant", { id: variant.id, setting: variant.setting });

  // 4. Voiceover
  const voice = await generateVoiceover({ script, voiceId: actor.voice_id, outDir: dir });

  // 5. Talking head
  const thPath = path.join(dir, "talking-head.mp4");
  const th = await generateTalkingHead({
    actor,
    variantId: variant.id,
    voicePath: voice.mp3Path,
    outPath: thPath,
    prompt: `${script.beats[0]!.emotion} delivery; ${script.beats[0]!.camera_direction ?? "natural framing"}`,
    durationSec: opts.duration,
  });
  log.info("talking-head.ok", { source: th.source, identity: th.identity });

  // 6. B-roll
  const broll = await planBroll({ script, brief, outDir: dir });
  log.info("broll", { count: broll.filter((b) => b.source !== "none").length });

  // 7. Captions
  const caps = await transcribeForCaptions({ audioPath: voice.mp3Path, outDir: dir });

  // 8. Music
  let musicPath: string | undefined;
  if (opts.music !== false) {
    try {
      musicPath = await generateAdMusic({ brandTone: brief.brand_tone, durationSec: opts.duration, outDir: dir });
    } catch (e: any) {
      log.warn("music.skip", { err: e?.message });
    }
  }

  // 9. Compose
  const final = await composeAd({
    script, talkingHeadPath: thPath, voicePath: voice.mp3Path, musicPath,
    brollChoices: broll, outDir: dir,
    brand: { color: opts.brandColor, ctaUrl: opts.ctaUrl || brief.url },
    captions: caps.words,
  });

  // 10. Quality gates
  let quality: any;
  if (opts.quality !== false) {
    quality = await runQualityGates({
      finalPath: final.finalPath, voicePath: voice.mp3Path, captionsPath: caps.jsonPath,
      identityScore: th.identity, lipSyncConfidence: th.lipSyncConfidence,
      targetDurationSec: opts.duration,
    });
    writeJson(path.join(dir, "quality.json"), quality);
  }

  console.log(`\n✅ Ad generated`);
  console.log(`   id:       ${adId}`);
  console.log(`   final:    ${final.finalPath}`);
  if (quality) console.log(`   quality:  ${quality.passed ? "PASS" : "FAIL"} — ${JSON.stringify(quality.gates)}`);
});

program.parseAsync(process.argv);
