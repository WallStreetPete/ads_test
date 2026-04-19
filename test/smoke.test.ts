/* Sanity checks for each SDK wrapper. Network-light: only one tiny call per provider. */

import { describe, it, expect } from "vitest";
import { env, ensureDirs } from "../src/config/env.js";
import { complete } from "../src/lib/anthropic.js";
import { listVoices } from "../src/lib/elevenlabs.js";

describe("env", () => {
  it("loads required keys", () => {
    expect(() => env()).not.toThrow();
    ensureDirs();
  });
});

describe("anthropic", () => {
  it("completes a tiny prompt", async () => {
    const r = await complete("Reply with the single word PONG.", { maxTokens: 8, temperature: 0 });
    expect(r.toUpperCase()).toContain("PONG");
  }, 30_000);
});

describe("elevenlabs", () => {
  it("lists voices", async () => {
    const v = await listVoices();
    expect(Array.isArray(v)).toBe(true);
  }, 30_000);
});
