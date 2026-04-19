import { nanoid } from "nanoid";
import { db, nowMs } from "./db.js";
import { bus } from "../utils/events.js";

export type ProjectState = {
  id: string;
  name: string;
  brand_color: string;
  cta_url: string | null;
  actors: string[];                    // actor slugs
  scripts: Record<string, unknown>;    // ad_id -> script
  ads: Array<{ id: string; status: string; finalPath?: string; quality?: any }>;
  flags: Record<string, unknown>;
};

export function createProject(name: string, brand_color = "#FF3366", cta_url?: string): ProjectState {
  const id = `p_${nanoid(8)}`;
  const state: ProjectState = { id, name, brand_color, cta_url: cta_url ?? null, actors: [], scripts: {}, ads: [], flags: {} };
  db().prepare(
    `INSERT INTO projects (id, name, brand_color, cta_url, created_at, updated_at, state_json) VALUES (?,?,?,?,?,?,?)`,
  ).run(id, name, brand_color, cta_url ?? null, nowMs(), nowMs(), JSON.stringify(state));
  recordOp(id, "project.created", { name });
  return state;
}

export function getProject(id: string): ProjectState | null {
  const row: any = db().prepare(`SELECT state_json FROM projects WHERE id = ?`).get(id);
  if (!row) return null;
  return JSON.parse(row.state_json) as ProjectState;
}

export function listProjects(): Array<{ id: string; name: string; updated_at: number }> {
  return db().prepare(`SELECT id, name, updated_at FROM projects ORDER BY updated_at DESC`).all() as any;
}

export function updateProject(id: string, mut: (s: ProjectState) => void): ProjectState {
  const s = getProject(id);
  if (!s) throw new Error(`project ${id} not found`);
  mut(s);
  db().prepare(`UPDATE projects SET state_json = ?, updated_at = ? WHERE id = ?`)
    .run(JSON.stringify(s), nowMs(), id);
  return s;
}

export function recordOp(projectId: string, type: string, payload: Record<string, unknown>) {
  const id = `op_${nanoid(8)}`;
  db().prepare(`INSERT INTO ops_log (id, project_id, ts, type, payload_json, applied) VALUES (?,?,?,?,?,1)`)
    .run(id, projectId, nowMs(), type, JSON.stringify(payload));
  bus.emitOp({ projectId, type, payload });
  return id;
}

export function listOps(projectId: string, limit = 200) {
  return db().prepare(`SELECT id, ts, type, payload_json FROM ops_log WHERE project_id = ? ORDER BY ts DESC LIMIT ?`)
    .all(projectId, limit) as any[];
}

export function recordJob(j: { id?: string; projectId?: string; kind: string; status?: string; input?: any; output?: any; error?: string; latencyMs?: number; costCents?: number; }) {
  const id = j.id ?? `j_${nanoid(8)}`;
  const now = nowMs();
  db().prepare(
    `INSERT INTO jobs (id, project_id, kind, status, input_json, output_json, error, cost_cents, latency_ms, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       status = excluded.status,
       output_json = excluded.output_json,
       error = excluded.error,
       cost_cents = excluded.cost_cents,
       latency_ms = excluded.latency_ms,
       updated_at = excluded.updated_at`,
  ).run(
    id, j.projectId ?? null, j.kind, j.status ?? "pending",
    j.input ? JSON.stringify(j.input) : null,
    j.output ? JSON.stringify(j.output) : null,
    j.error ?? null, j.costCents ?? 0, j.latencyMs ?? null,
    now, now,
  );
  return id;
}

export function listJobs(projectId?: string, limit = 100) {
  if (projectId) return db().prepare(`SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`).all(projectId, limit) as any[];
  return db().prepare(`SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?`).all(limit) as any[];
}

export function markOpReverted(opId: string) {
  db().prepare(`UPDATE ops_log SET applied = 0 WHERE id = ?`).run(opId);
}

export function listAppliedOps(projectId: string, limit = 50) {
  return db().prepare(
    `SELECT id, ts, type, payload_json FROM ops_log WHERE project_id = ? AND applied = 1 ORDER BY ts DESC LIMIT ?`,
  ).all(projectId, limit) as any[];
}

export function deletePublication(id: string) {
  db().prepare(`DELETE FROM publications WHERE id = ? AND status = 'queued'`).run(id);
}

export function jobCostRollup(opts: { sinceMs?: number } = {}) {
  const since = opts.sinceMs ?? (nowMs() - 30 * 24 * 60 * 60 * 1000); // last 30d
  const byKind = db().prepare(
    `SELECT kind, COUNT(*) AS calls, SUM(cost_cents) AS cents, SUM(latency_ms) AS latency_total_ms
     FROM jobs WHERE created_at >= ? GROUP BY kind ORDER BY cents DESC`,
  ).all(since) as any[];
  const byDay = db().prepare(
    `SELECT date(created_at/1000, 'unixepoch') AS day, COUNT(*) AS calls, SUM(cost_cents) AS cents
     FROM jobs WHERE created_at >= ? GROUP BY day ORDER BY day DESC`,
  ).all(since) as any[];
  const totals = db().prepare(
    `SELECT COUNT(*) AS calls, SUM(cost_cents) AS cents,
            SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failures
     FROM jobs WHERE created_at >= ?`,
  ).get(since) as any;
  return { sinceMs: since, totals, byKind, byDay };
}

export function recordPreference(projectId: string, axis: string, winner: any, loser?: any) {
  db().prepare(`INSERT INTO preferences (project_id, axis, winner_json, loser_json, ts) VALUES (?,?,?,?,?)`)
    .run(projectId, axis, JSON.stringify(winner), loser ? JSON.stringify(loser) : null, nowMs());
}

/** Aggregate preferences for an axis. Returns winner samples ordered by recency,
    plus a tally of {key: wins} keyed by the supplied keyFn. */
export function listPreferences(opts: { projectId?: string; axis: string; limit?: number }) {
  const rows: any[] = opts.projectId
    ? db().prepare(`SELECT winner_json, loser_json, ts FROM preferences WHERE project_id = ? AND axis = ? ORDER BY ts DESC LIMIT ?`)
        .all(opts.projectId, opts.axis, opts.limit ?? 200)
    : db().prepare(`SELECT winner_json, loser_json, ts FROM preferences WHERE axis = ? ORDER BY ts DESC LIMIT ?`)
        .all(opts.axis, opts.limit ?? 200);
  return rows.map((r) => ({
    winner: r.winner_json ? JSON.parse(r.winner_json) : null,
    loser: r.loser_json ? JSON.parse(r.loser_json) : null,
    ts: r.ts as number,
  }));
}
