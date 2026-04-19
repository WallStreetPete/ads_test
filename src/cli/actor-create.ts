#!/usr/bin/env node
import { Command } from "commander";
import path from "node:path";
import fs from "node:fs";
import { ensureDirs } from "../config/env.js";
import { buildActorBible, regenerateVariants } from "../pipeline/actor.js";

const program = new Command();
program
  .name("actor-create")
  .description("Build an actor bible: 1 reference portrait + N identity-preserving variants (+ optional voice clone).")
  .requiredOption("-n, --name <name>", "actor display name (e.g. 'Sarah Tech')")
  .requiredOption("-p, --prompt <spec>", "free-form actor description (e.g. '28yo female, soft features, brown hair, coffee-shop vibe')")
  .option("-c, --count <n>", "number of variants to generate", (s) => parseInt(s, 10), 15)
  .option("-v, --voice-sample <files...>", "one or more audio sample paths for voice clone")
  .option("--voice-name <name>", "name for the cloned voice")
  .option("--regen <ids...>", "regenerate specific variant ids (e.g. v03 v07)");

program.action(async (opts) => {
  ensureDirs();
  if (opts.regen) {
    const slug = opts.name.toLowerCase().replace(/\s+/g, "-");
    console.log(`Regenerating variants ${opts.regen.join(",")} for ${slug}…`);
    const p = await regenerateVariants(slug, opts.regen);
    console.log(`OK: ${p.variants.length} variants total.`);
    return;
  }
  const samples = opts.voiceSample
    ?.map((p: string) => path.resolve(p))
    .filter((p: string) => {
      if (!fs.existsSync(p)) {
        console.warn(`voice sample missing, skipping: ${p}`);
        return false;
      }
      return true;
    });
  const prof = await buildActorBible({
    name: opts.name,
    spec: opts.prompt,
    variantCount: opts.count,
    voiceSamplePaths: samples,
    voiceName: opts.voiceName,
  });
  console.log("\n✅ Actor bible created");
  console.log(`   slug:      ${prof.slug}`);
  console.log(`   reference: actors/${prof.slug}/${prof.reference_image}`);
  console.log(`   variants:  ${prof.variants.length}`);
  if (prof.voice_id) console.log(`   voice_id:  ${prof.voice_id}`);
  console.log(`\nReview the variants in actors/${prof.slug}/variants/.`);
  console.log(`Regenerate any bad ones with:\n  pnpm actor:create -n "${prof.name}" --regen v03 v07`);
});

program.parseAsync(process.argv);
