/* Fastify server: SSE event stream, agent chat endpoint, transcribe, admin/runs, file serving. */

import Fastify from "fastify";
import cors from "@fastify/cors";
import staticPlugin from "@fastify/static";
import multipart from "@fastify/multipart";
import path from "node:path";
import fs from "node:fs";
import { env, ensureDirs } from "../config/env.js";
import { bus } from "../utils/events.js";
import { directorTurn } from "../agent/director.js";
import { listJobs, listOps, listProjects, getProject, jobCostRollup } from "../store/projects.js";
import { listBrandKits } from "../store/brand-kits.js";
import { whisperTranscribe } from "../lib/fal.js";
import { faceSidecarHealth } from "../lib/face.js";
import { rateLimitState } from "../lib/rate-limit.js";
import { slackConfigured } from "../lib/slack.js";
import { startScheduler, listScheduled } from "../publish/scheduler.js";
import { logger } from "../utils/log.js";

const log = logger("server");

async function main() {
  ensureDirs();
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });
  await app.register(multipart, { limits: { fileSize: 200 * 1024 * 1024 } });

  // Serve generated assets so the canvas can preview them.
  await app.register(staticPlugin, { root: path.resolve(env().OUTPUTS_DIR), prefix: "/files/outputs/", decorateReply: false });
  await app.register(staticPlugin, { root: path.resolve(env().ACTORS_DIR), prefix: "/files/actors/", decorateReply: false });
  await app.register(staticPlugin, { root: path.resolve(env().ASSETS_DIR), prefix: "/files/assets/", decorateReply: false });

  /* SSE event stream — fans the in-process bus out to web clients. */
  app.get("/api/events", async (req, reply) => {
    reply.raw.setHeader("Content-Type", "text/event-stream");
    reply.raw.setHeader("Cache-Control", "no-cache");
    reply.raw.setHeader("Connection", "keep-alive");
    reply.raw.setHeader("X-Accel-Buffering", "no");
    reply.raw.flushHeaders?.();

    const onOp = (op: any) => {
      try { reply.raw.write(`event: op\ndata: ${JSON.stringify(op)}\n\n`); } catch { /* */ }
    };
    bus.on("op", onOp);
    const heartbeat = setInterval(() => { try { reply.raw.write(`: hb\n\n`); } catch {} }, 15_000);
    req.raw.on("close", () => { bus.off("op", onOp); clearInterval(heartbeat); });
  });

  /* Agent chat — streams assistant text and tool events over SSE for one turn. */
  app.post("/api/chat", async (req, reply) => {
    const body = req.body as any;
    const prompt = String(body?.prompt ?? "").slice(0, 8000);
    const resumeSessionId = body?.session_id ? String(body.session_id) : undefined;
    if (!prompt) return reply.code(400).send({ error: "prompt required" });

    reply.raw.setHeader("Content-Type", "text/event-stream");
    reply.raw.setHeader("Cache-Control", "no-cache");
    reply.raw.setHeader("Connection", "keep-alive");
    reply.raw.flushHeaders?.();

    for await (const ev of directorTurn({ prompt, resumeSessionId })) {
      try { reply.raw.write(`data: ${JSON.stringify(ev)}\n\n`); } catch { break; }
    }
    reply.raw.write(`event: done\ndata: {}\n\n`);
    reply.raw.end();
  });

  /* Transcribe a recorded chunk → text (push-to-talk in the canvas). */
  app.post("/api/transcribe", async (req, reply) => {
    const file = await (req as any).file();
    if (!file) return reply.code(400).send({ error: "no file" });
    const tmp = path.resolve(env().DATA_DIR, `voice-${Date.now()}.webm`);
    await new Promise<void>((res, rej) => {
      const w = fs.createWriteStream(tmp);
      file.file.pipe(w).on("finish", () => res()).on("error", rej);
    });
    try {
      const r = await whisperTranscribe({ audioPath: tmp });
      return { text: r.text };
    } finally {
      fs.unlinkSync(tmp);
    }
  });

  /* Admin endpoints */
  app.get("/api/projects", async () => ({ projects: listProjects() }));
  app.get("/api/brand-kits", async () => ({ brand_kits: listBrandKits() }));
  app.get("/api/projects/:id", async (req) => {
    const id = (req.params as any).id;
    return { project: getProject(id), ops: listOps(id, 100), jobs: listJobs(id, 100), publications: listScheduled(id) };
  });
  app.get("/api/admin/runs", async (req) => {
    const q = (req.query as any) ?? {};
    const days = Math.max(1, Math.min(90, Number(q.days ?? 30)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    return { jobs: listJobs(undefined, 200), rollup: jobCostRollup({ sinceMs: since }) };
  });
  app.get("/api/health", async () => ({
    ok: true,
    ts: Date.now(),
    face_sidecar: await faceSidecarHealth(),
    rate_limits: rateLimitState(),
    slack_webhook: slackConfigured(),
    http_webhook: !!env().WEBHOOK_URL,
  }));

  startScheduler(); // poll publications every 60s

  const port = env().PORT;
  await app.listen({ port, host: "0.0.0.0" });
  log.info("listening", { port });
  console.log(`ai-ad-studio server on http://localhost:${port}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
