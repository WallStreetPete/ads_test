/* Tool-use eval harness. Given a user utterance + project state, score the agent's tool-call sequence
   against an expected sequence (sequence match + tool name match + key argument presence). */

import { directorTurn } from "../src/agent/director.js";
import { ensureDirs } from "../src/config/env.js";

type Eval = {
  id: string;
  prompt: string;
  expected_tool_sequence: string[];   // ordered tool names (without mcp__... prefix)
  required_args?: Record<string, string[]>; // tool name -> list of arg keys that must be present
};

const EVALS: Eval[] = [
  {
    id: "e-create-actor",
    prompt: "Create a new project called 'Smoke' and then build an actor named Maya — 29, Latina, curly dark hair, indie-dev vibe. Generate 12 variants.",
    expected_tool_sequence: ["project_create", "actor_create"],
    required_args: { actor_create: ["name", "spec", "variant_count"] },
  },
  {
    id: "e-ingest-and-hooks",
    prompt: "Active project_id is __PID__. Ingest https://example.com and generate 5 hooks.",
    expected_tool_sequence: ["script_ingest_url", "script_generate_hooks"],
  },
];

function strip(name: string) { return name.replace(/^mcp__ai-ad-studio__/, ""); }

async function runOne(ev: Eval): Promise<{ id: string; score: number; calls: string[] }> {
  const calls: string[] = [];
  const argsByTool: Record<string, any> = {};
  for await (const e of directorTurn({ prompt: ev.prompt })) {
    if (e.type === "tool_use") {
      calls.push(strip(e.name));
      argsByTool[strip(e.name)] = e.input;
    } else if (e.type === "result") break;
  }
  const seq = ev.expected_tool_sequence;
  let seqHits = 0; let i = 0;
  for (const c of calls) { if (i < seq.length && c === seq[i]) { seqHits++; i++; } }
  const seqScore = seqHits / Math.max(1, seq.length);

  let argScore = 1;
  if (ev.required_args) {
    let total = 0; let hit = 0;
    for (const [tool, keys] of Object.entries(ev.required_args)) {
      const got = argsByTool[tool] ?? {};
      for (const k of keys) { total++; if (k in got) hit++; }
    }
    argScore = total ? hit / total : 1;
  }
  return { id: ev.id, score: 0.7 * seqScore + 0.3 * argScore, calls };
}

async function main() {
  ensureDirs();
  const results = [];
  for (const ev of EVALS) {
    const r = await runOne(ev).catch((e) => ({ id: ev.id, score: 0, calls: [], error: e?.message }));
    results.push(r);
    console.log(`${r.id.padEnd(24)} score=${(r as any).score.toFixed(2)}  calls=${(r as any).calls.join(",")}`);
  }
  const avg = results.reduce((a, r) => a + (r as any).score, 0) / results.length;
  console.log(`\navg=${avg.toFixed(2)}  target=0.95`);
  if (avg < 0.95) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
