/* Tiny ffmpeg helpers via fluent-ffmpeg. Assumes ffmpeg is on PATH. */

import ffmpeg from "fluent-ffmpeg";
import { ensureDir } from "./fs.js";
import path from "node:path";

export function probeDuration(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, data) => {
      if (err) return reject(err);
      const dur = data?.format?.duration ?? 0;
      resolve(typeof dur === "number" ? dur : parseFloat(String(dur)) || 0);
    });
  });
}

export function extractFirstFrame(videoPath: string, outPng: string): Promise<string> {
  ensureDir(path.dirname(outPng));
  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .frames(1)
      .outputOptions(["-q:v", "2"])
      .save(outPng)
      .on("end", () => resolve(outPng))
      .on("error", reject);
  });
}

export function trimVideo(input: string, output: string, startSec: number, durationSec: number): Promise<string> {
  ensureDir(path.dirname(output));
  return new Promise((resolve, reject) => {
    ffmpeg(input)
      .setStartTime(startSec)
      .setDuration(durationSec)
      .outputOptions(["-c", "copy"])
      .save(output)
      .on("end", () => resolve(output))
      .on("error", reject);
  });
}

export function audioPeakDb(input: string): Promise<{ peakDb: number; meanDb: number }> {
  return new Promise((resolve, reject) => {
    let stderr = "";
    ffmpeg(input)
      .audioFilters("volumedetect")
      .format("null")
      .output("-")
      .on("stderr", (l) => (stderr += l + "\n"))
      .on("end", () => {
        const peak = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
        const mean = stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
        resolve({
          peakDb: peak ? parseFloat(peak[1]!) : 0,
          meanDb: mean ? parseFloat(mean[1]!) : 0,
        });
      })
      .on("error", reject)
      .run();
  });
}

export function mixAudio(opts: {
  videoPath: string;
  voicePath: string;
  musicPath?: string;
  outPath: string;
  voiceGainDb?: number;     // default 0
  musicGainDb?: number;     // default -18 (relative to voice)
}): Promise<string> {
  ensureDir(path.dirname(opts.outPath));
  return new Promise((resolve, reject) => {
    const cmd = ffmpeg();
    cmd.input(opts.videoPath);
    cmd.input(opts.voicePath);
    if (opts.musicPath) cmd.input(opts.musicPath);
    const vg = opts.voiceGainDb ?? 0;
    const mg = opts.musicGainDb ?? -18;
    const filter = opts.musicPath
      ? `[1:a]volume=${vg}dB[v];[2:a]volume=${mg}dB,aloop=loop=-1:size=2e9[m];[v][m]amix=inputs=2:duration=first:dropout_transition=0[a]`
      : `[1:a]volume=${vg}dB[a]`;
    cmd
      .complexFilter(filter)
      .outputOptions([
        "-map", "0:v:0",
        "-map", "[a]",
        "-c:v", "copy",
        "-c:a", "aac",
        "-b:a", "192k",
        "-shortest",
      ])
      .save(opts.outPath)
      .on("end", () => resolve(opts.outPath))
      .on("error", reject);
  });
}

export function concatVideos(inputs: string[], outPath: string): Promise<string> {
  ensureDir(path.dirname(outPath));
  return new Promise((resolve, reject) => {
    const cmd = ffmpeg();
    for (const i of inputs) cmd.input(i);
    const n = inputs.length;
    const inLabels = inputs.map((_, i) => `[${i}:v:0][${i}:a:0]`).join("");
    cmd
      .complexFilter(`${inLabels}concat=n=${n}:v=1:a=1[v][a]`)
      .outputOptions(["-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-c:a", "aac", "-pix_fmt", "yuv420p"])
      .save(outPath)
      .on("end", () => resolve(outPath))
      .on("error", reject);
  });
}

/** Simple "loudness gate": return true if peak <= maxPeak and mean within range. */
export async function audioWithinTargets(input: string, opts: { maxPeakDb?: number; minMeanDb?: number; maxMeanDb?: number } = {}) {
  const { peakDb, meanDb } = await audioPeakDb(input);
  return {
    pass:
      peakDb <= (opts.maxPeakDb ?? -1) &&
      meanDb >= (opts.minMeanDb ?? -30) &&
      meanDb <= (opts.maxMeanDb ?? -10),
    peakDb,
    meanDb,
  };
}
