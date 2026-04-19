/* Terminal client for the director agent — useful for sanity-checking before the canvas exists. */

import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { ensureDirs } from "../config/env.js";
import { directorTurn } from "./director.js";

async function main() {
  ensureDirs();
  const rl = readline.createInterface({ input, output });
  console.log("ai-ad-studio director — type a request (Ctrl-C to quit)\n");
  while (true) {
    const prompt = await rl.question("you ▸ ");
    if (!prompt.trim()) continue;
    if (prompt.trim() === "/quit") break;
    for await (const ev of directorTurn({ prompt })) {
      if (ev.type === "assistant_text") process.stdout.write(`\nclaude ▸ ${ev.text}\n`);
      else if (ev.type === "tool_use") process.stdout.write(`  ⟶ ${ev.name} ${JSON.stringify(ev.input).slice(0, 200)}\n`);
      else if (ev.type === "tool_result") process.stdout.write(`  ⟵ ${ev.ok ? "ok" : "ERR"} ${ev.preview.slice(0, 160)}\n`);
      else if (ev.type === "result") process.stdout.write(`\n— turn done (${ev.turns} turns, $${(ev.cost_usd ?? 0).toFixed(3)}) —\n`);
      else if (ev.type === "error") process.stdout.write(`\n[error] ${ev.message}\n`);
    }
  }
  rl.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
