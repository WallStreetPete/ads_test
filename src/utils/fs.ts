import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function actorDir(slug: string): string {
  return path.resolve(env().ACTORS_DIR, slug);
}
export function actorVariantsDir(slug: string): string {
  return path.join(actorDir(slug), "variants");
}
export function outputDir(campaign: string, adId: string): string {
  return path.resolve(env().OUTPUTS_DIR, campaign, adId);
}

export function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

export function writeJson(p: string, data: unknown) {
  ensureDir(path.dirname(p));
  fs.writeFileSync(p, JSON.stringify(data, null, 2));
}
export function readJson<T = unknown>(p: string): T {
  return JSON.parse(fs.readFileSync(p, "utf-8")) as T;
}
export function exists(p: string): boolean {
  return fs.existsSync(p);
}

export function writeBuffer(p: string, buf: Buffer) {
  ensureDir(path.dirname(p));
  fs.writeFileSync(p, buf);
}

export async function downloadToFile(url: string, dest: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed (${res.status}) ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  ensureDir(path.dirname(dest));
  fs.writeFileSync(dest, buf);
  return dest;
}
