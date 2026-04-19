/* Lightweight publication scheduler: rows in `publications`, polled every 60s. */

import { nanoid } from "nanoid";
import { db, nowMs } from "../store/db.js";
import { POSTERS, type Platform } from "./platforms.js";
import { logger } from "../utils/log.js";
import { bus } from "../utils/events.js";
import { postWebhook } from "../lib/webhook.js";

const log = logger("scheduler");

let _started = false;

export function schedulePublication(opts: {
  projectId: string;
  adId: string;
  platform: Platform;
  scheduledAt: number;        // ms epoch
  finalPath: string;
  caption?: string;
}): string {
  const id = `pub_${nanoid(8)}`;
  db().prepare(`INSERT INTO publications (id, project_id, ad_id, platform, status, scheduled_at, meta_json, created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(id, opts.projectId, opts.adId, opts.platform, "queued", opts.scheduledAt, JSON.stringify({ finalPath: opts.finalPath, caption: opts.caption }), nowMs());
  bus.emitOp({ type: "publish.queued", projectId: opts.projectId, payload: { id, platform: opts.platform, when: new Date(opts.scheduledAt).toISOString() } });
  return id;
}

export function listScheduled(projectId?: string) {
  if (projectId) return db().prepare(`SELECT * FROM publications WHERE project_id = ? ORDER BY scheduled_at ASC`).all(projectId) as any[];
  return db().prepare(`SELECT * FROM publications ORDER BY scheduled_at ASC`).all() as any[];
}

export async function runDuePublications(): Promise<number> {
  const due: any[] = db().prepare(`SELECT * FROM publications WHERE status = 'queued' AND scheduled_at <= ?`).all(nowMs());
  let ran = 0;
  for (const row of due) {
    const meta = JSON.parse(row.meta_json ?? "{}");
    const fn = POSTERS[row.platform as Platform];
    if (!fn) {
      db().prepare(`UPDATE publications SET status = 'failed', meta_json = ? WHERE id = ?`)
        .run(JSON.stringify({ ...meta, error: "unknown platform" }), row.id);
      continue;
    }
    try {
      const r = await fn(meta.finalPath, meta.caption);
      if (r.skipped) {
        db().prepare(`UPDATE publications SET status = 'failed', meta_json = ? WHERE id = ?`)
          .run(JSON.stringify({ ...meta, error: r.error, skipped: true }), row.id);
      } else if (r.ok) {
        db().prepare(`UPDATE publications SET status = 'posted', external_id = ?, meta_json = ? WHERE id = ?`)
          .run(r.external_id ?? null, JSON.stringify({ ...meta, url: r.url }), row.id);
        bus.emitOp({ type: "publish.posted", projectId: row.project_id, payload: { id: row.id, platform: row.platform, external_id: r.external_id, url: r.url } });
        postWebhook({ type: "publication.posted", project_id: row.project_id, ad_id: row.ad_id, platform: row.platform, external_id: r.external_id, url: r.url });
      } else {
        db().prepare(`UPDATE publications SET status = 'failed', meta_json = ? WHERE id = ?`)
          .run(JSON.stringify({ ...meta, error: r.error }), row.id);
        bus.emitOp({ type: "publish.failed", projectId: row.project_id, payload: { id: row.id, platform: row.platform, error: r.error } });
        postWebhook({ type: "publication.failed", project_id: row.project_id, ad_id: row.ad_id, platform: row.platform, error: r.error ?? "unknown" });
      }
      ran++;
    } catch (e: any) {
      db().prepare(`UPDATE publications SET status = 'failed', meta_json = ? WHERE id = ?`)
        .run(JSON.stringify({ ...meta, error: e?.message }), row.id);
      log.error("publication.fail", { id: row.id, err: e?.message });
    }
  }
  return ran;
}

export function startScheduler() {
  if (_started) return;
  _started = true;
  setInterval(() => runDuePublications().catch((e) => log.error("scheduler.tick.err", { err: e?.message })), 60_000);
  log.info("scheduler.started", { intervalSec: 60 });
}
