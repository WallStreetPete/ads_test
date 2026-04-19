#!/usr/bin/env node
import { Command } from "commander";
import path from "node:path";
import fs from "node:fs";
import { ensureDirs } from "../config/env.js";
import { schedulePublication, runDuePublications, listScheduled } from "../publish/scheduler.js";
import type { Platform } from "../publish/platforms.js";

const program = new Command()
  .name("post")
  .description("Schedule rendered ads to social platforms.");

program
  .command("schedule")
  .requiredOption("--project <id>", "project id")
  .requiredOption("--ad <id>", "ad id (folder under outputs/<campaign>/<adId>/)")
  .requiredOption("--final <path>", "path to final.mp4")
  .requiredOption("--platforms <list>", "comma-separated: tiktok,reels,shorts,x,linkedin")
  .requiredOption("--at <iso>", "ISO timestamp (UTC)")
  .option("--caption <text>", "post caption", "")
  .action((opts) => {
    ensureDirs();
    const finalAbs = path.resolve(opts.final);
    if (!fs.existsSync(finalAbs)) throw new Error(`not found: ${finalAbs}`);
    const platforms = String(opts.platforms).split(",").map((s) => s.trim()) as Platform[];
    for (const p of platforms) {
      const id = schedulePublication({
        projectId: opts.project, adId: opts.ad, platform: p,
        scheduledAt: new Date(opts.at).getTime(),
        finalPath: finalAbs, caption: opts.caption,
      });
      console.log(`queued ${p} ${id}`);
    }
  });

program
  .command("run-due")
  .description("Force-run any due publications now.")
  .action(async () => {
    ensureDirs();
    const n = await runDuePublications();
    console.log(`ran ${n} publication(s)`);
  });

program
  .command("list")
  .option("--project <id>", "filter by project id")
  .action((opts) => {
    ensureDirs();
    const rows = listScheduled(opts.project);
    for (const r of rows) {
      console.log(`${r.id}  ${r.platform.padEnd(8)} ${r.status.padEnd(8)} ${new Date(r.scheduled_at).toISOString()}`);
    }
  });

program.parseAsync(process.argv);
