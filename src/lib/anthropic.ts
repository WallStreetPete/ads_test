import Anthropic from "@anthropic-ai/sdk";
import { env } from "../config/env.js";
import { Models } from "../config/models.js";
import { logger } from "../utils/log.js";
import { Pricing } from "./pricing.js";
import { addCost } from "./cost-meter.js";
import { withRateLimit } from "./rate-limit.js";

const log = logger("anthropic");

let _client: Anthropic | null = null;
export function anthropic(): Anthropic {
  if (_client) return _client;
  _client = new Anthropic({ apiKey: env().ANTHROPIC_API_KEY });
  return _client;
}

export type ClaudeOpts = {
  model?: string;
  system?: string;
  maxTokens?: number;
  temperature?: number;
};

export async function complete(prompt: string, opts: ClaudeOpts = {}): Promise<string> {
  return withRateLimit("anthropic", () => _complete(prompt, opts));
}

async function _complete(prompt: string, opts: ClaudeOpts = {}): Promise<string> {
  const model = opts.model ?? Models.claude.worker();
  const res = await anthropic().messages.create({
    model,
    max_tokens: opts.maxTokens ?? 2048,
    temperature: opts.temperature ?? 0.7,
    system: opts.system,
    messages: [{ role: "user", content: prompt }],
  });
  const text = res.content
    .map((c: any) => (c.type === "text" ? c.text : ""))
    .join("")
    .trim();
  const usage: any = (res as any).usage ?? {};
  const cents = Pricing.anthropic({
    model,
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
  });
  addCost(`anthropic:${model}`, cents);
  log.debug("complete", { model, in: prompt.length, out: text.length, cents });
  return text;
}

export async function completeJSON<T = unknown>(prompt: string, opts: ClaudeOpts = {}): Promise<T> {
  const wrapped =
    prompt +
    `\n\nRespond ONLY with valid minified JSON. No markdown fences. No prose before or after.`;
  const raw = await complete(wrapped, { ...opts, temperature: opts.temperature ?? 0.4 });
  const cleaned = raw
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch (err) {
    // Best-effort: extract first {...} or [...] block
    const m = cleaned.match(/[{\[][\s\S]*[}\]]/);
    if (m) return JSON.parse(m[0]) as T;
    throw new Error(`Claude returned non-JSON:\n${raw.slice(0, 600)}`);
  }
}
