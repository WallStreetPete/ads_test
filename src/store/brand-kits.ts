/* Brand kits — reusable bundles of brand color, accent, font, logo, tone-of-voice,
   default CTA. The agent references a kit by id rather than plumbing hex per call. */

import { nanoid } from "nanoid";
import { db, nowMs } from "./db.js";

export type BrandKit = {
  id: string;
  name: string;
  brand_color: string;
  accent_color?: string | null;
  font_family?: string | null;
  logo_path?: string | null;
  tone_of_voice?: string | null;
  cta_url?: string | null;
  created_at: number;
  updated_at: number;
};

export function createBrandKit(input: Omit<BrandKit, "id" | "created_at" | "updated_at">): BrandKit {
  const id = `bk_${nanoid(8)}`;
  const now = nowMs();
  db().prepare(
    `INSERT INTO brand_kits (id, name, brand_color, accent_color, font_family, logo_path, tone_of_voice, cta_url, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id, input.name, input.brand_color,
    input.accent_color ?? null, input.font_family ?? null, input.logo_path ?? null,
    input.tone_of_voice ?? null, input.cta_url ?? null,
    now, now,
  );
  return { id, ...input, created_at: now, updated_at: now };
}

export function getBrandKit(id: string): BrandKit | null {
  return (db().prepare(`SELECT * FROM brand_kits WHERE id = ?`).get(id) as BrandKit | undefined) ?? null;
}

export function listBrandKits(): BrandKit[] {
  return db().prepare(`SELECT * FROM brand_kits ORDER BY updated_at DESC`).all() as BrandKit[];
}

export function updateBrandKit(id: string, patch: Partial<Omit<BrandKit, "id" | "created_at">>): BrandKit | null {
  const cur = getBrandKit(id);
  if (!cur) return null;
  const next = { ...cur, ...patch, updated_at: nowMs() };
  db().prepare(
    `UPDATE brand_kits SET name=?, brand_color=?, accent_color=?, font_family=?, logo_path=?, tone_of_voice=?, cta_url=?, updated_at=? WHERE id=?`,
  ).run(
    next.name, next.brand_color, next.accent_color ?? null, next.font_family ?? null,
    next.logo_path ?? null, next.tone_of_voice ?? null, next.cta_url ?? null,
    next.updated_at, id,
  );
  return next;
}

export function attachBrandKitToProject(projectId: string, brandKitId: string | null) {
  db().prepare(`UPDATE projects SET brand_kit_id = ?, updated_at = ? WHERE id = ?`)
    .run(brandKitId, nowMs(), projectId);
}

export function projectBrandKitId(projectId: string): string | null {
  const row: any = db().prepare(`SELECT brand_kit_id FROM projects WHERE id = ?`).get(projectId);
  return row?.brand_kit_id ?? null;
}
