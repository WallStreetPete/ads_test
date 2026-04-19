/* SQLite-backed project store. Event-sourced ops log enables undo/redo and observability. */

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import { env } from "../config/env.js";

let _db: Database.Database | null = null;

export function db(): Database.Database {
  if (_db) return _db;
  fs.mkdirSync(path.resolve(env().DATA_DIR), { recursive: true });
  const file = path.resolve(env().DATA_DIR, "studio.db");
  _db = new Database(file);
  _db.pragma("journal_mode = WAL");
  _db.exec(SCHEMA);
  // Lightweight idempotent migrations for columns added after v0.1.
  for (const stmt of MIGRATIONS) {
    try { _db.exec(stmt); } catch { /* column already exists, ignore */ }
  }
  return _db;
}

const MIGRATIONS = [
  `ALTER TABLE projects ADD COLUMN brand_kit_id TEXT`,
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand_color TEXT DEFAULT '#FF3366',
  cta_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  state_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS ops_log (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  applied INTEGER DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_ops_project ON ops_log(project_id, ts);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,            -- pending|running|done|failed
  input_json TEXT,
  output_json TEXT,
  error TEXT,
  cost_cents INTEGER DEFAULT 0,
  latency_ms INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id, created_at);

CREATE TABLE IF NOT EXISTS publications (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  ad_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL,            -- queued|posted|failed
  scheduled_at INTEGER NOT NULL,
  external_id TEXT,
  meta_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pub_sched ON publications(status, scheduled_at);

CREATE TABLE IF NOT EXISTS brand_kits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand_color TEXT NOT NULL DEFAULT '#FF3366',
  accent_color TEXT,
  font_family TEXT,
  logo_path TEXT,
  tone_of_voice TEXT,
  cta_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS preferences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  axis TEXT NOT NULL,              -- e.g. "hook", "music", "actor"
  winner_json TEXT NOT NULL,
  loser_json TEXT,
  ts INTEGER NOT NULL
);
`;

export function nowMs() { return Date.now(); }
