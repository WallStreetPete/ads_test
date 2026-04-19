/* Live smoke: tiny call to each provider. Costs <$0.01 total. */

import { complete } from "../src/lib/anthropic.js";
import { listVoices } from "../src/lib/elevenlabs.js";
import { gemini } from "../src/lib/gemini.js";
import { fal } from "@fal-ai/client";
import { env } from "../src/config/env.js";

async function main() {
  env(); // validate env first
  const a = await complete("Reply with the single word PONG.", { maxTokens: 8, temperature: 0 });
  console.log("anthropic:", a);

  const v = await listVoices();
  console.log("elevenlabs voices:", v.length);

  const g: any = await gemini().models.generateContent({
    model: "gemini-2.5-flash",
    contents: "Reply with the single word PONG.",
  });
  const text = g?.text ?? g?.candidates?.[0]?.content?.parts?.[0]?.text ?? "<no text>";
  console.log("gemini:", typeof text === "function" ? text() : text);

  fal.config({ credentials: process.env.FAL_KEY! });
  // The cheapest fal call we can make is `fal.queue.status` against a fake id which 404s — verifies auth headers.
  try {
    await fal.queue.status("fal-ai/whisper", { requestId: "0".repeat(36) });
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    const ok = msg.includes("404") || msg.includes("not_found") || msg.toLowerCase().includes("request");
    console.log("fal auth:", ok ? "ok (got expected 404 for fake id)" : `unexpected: ${msg.slice(0, 200)}`);
  }
}

main().catch((e) => { console.error("ERR", e?.message ?? e); process.exit(1); });
