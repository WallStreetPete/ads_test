/* End-to-end smoke: ingest a real URL → generate one micro-actor (3 variants) → render a 6-second test ad.
   This is destructive of API budget; gate it behind RUN_E2E=1. */

import { ensureDirs } from "../src/config/env.js";
import { buildActorBible } from "../src/pipeline/actor.js";
import { ingestUrl, generateHooks, expandToScript } from "../src/pipeline/script.js";
import { generateVoiceover } from "../src/pipeline/voice.js";
import { generateTalkingHead } from "../src/pipeline/talking-head.js";
import { transcribeForCaptions } from "../src/pipeline/captions.js";
import { composeAd } from "../src/pipeline/compose.js";
import { runQualityGates } from "../src/pipeline/quality.js";
import path from "node:path";

async function main() {
  if (process.env.RUN_E2E !== "1") {
    console.log("set RUN_E2E=1 to run end-to-end smoke (uses real API budget).");
    return;
  }
  ensureDirs();
  const url = process.env.E2E_URL ?? "https://example.com";

  const actor = await buildActorBible({
    name: "Smoke Actor",
    spec: "30yo female, neutral expression, brown hair, plain background, indie creator vibe",
    variantCount: 3,
  });
  if (!actor.voice_id) throw new Error("attach voice samples or set actor.voice_id manually for e2e");

  const brief = await ingestUrl(url);
  const hooks = await generateHooks(brief, { count: 1 });
  const script = await expandToScript(brief, hooks[0]!, { durationSec: 12 });

  const dir = path.resolve(process.cwd(), "outputs/e2e/smoke");
  const voice = await generateVoiceover({ script, voiceId: actor.voice_id, outDir: dir });
  const thPath = path.join(dir, "talking-head.mp4");
  const th = await generateTalkingHead({ actor, voicePath: voice.mp3Path, outPath: thPath, durationSec: 8 });
  const caps = await transcribeForCaptions({ audioPath: voice.mp3Path, outDir: dir });
  const final = await composeAd({
    script, talkingHeadPath: thPath, voicePath: voice.mp3Path,
    brollChoices: script.beats.map((b) => ({ beat: b.beat, source: "none" as const })),
    outDir: dir, brand: { color: "#FF3366", ctaUrl: brief.url }, captions: caps.words,
  });
  const q = await runQualityGates({
    finalPath: final.finalPath, voicePath: voice.mp3Path, captionsPath: caps.jsonPath,
    identityScore: th.identity, lipSyncConfidence: th.lipSyncConfidence, targetDurationSec: 12,
  });
  console.log("E2E result:", { final: final.finalPath, quality: q });
}

main().catch((e) => { console.error(e); process.exit(1); });
