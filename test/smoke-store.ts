/* Verify the project store + ops log + jobs + scheduler tables initialize and accept a write. */

import { createProject, recordOp, recordJob, listProjects, listOps, listJobs } from "../src/store/projects.js";
import { schedulePublication, listScheduled } from "../src/publish/scheduler.js";
import { ensureDirs } from "../src/config/env.js";

async function main() {
  ensureDirs();
  const p = createProject("smoke", "#FF3366", "https://example.com");
  console.log("project:", p.id);
  recordOp(p.id, "smoke.test", { hello: "world" });
  recordJob({ projectId: p.id, kind: "smoke.test", status: "done", input: { x: 1 }, output: { y: 2 }, latencyMs: 42 });
  const id = schedulePublication({
    projectId: p.id, adId: "ad-test", platform: "shorts",
    scheduledAt: Date.now() + 60_000, finalPath: "C:/tmp/fake.mp4", caption: "test",
  });
  console.log("publication queued:", id);
  console.log("projects:", listProjects().length, "ops:", listOps(p.id).length, "jobs:", listJobs(p.id).length, "scheduled:", listScheduled(p.id).length);
}
main().catch((e) => { console.error(e); process.exit(1); });
