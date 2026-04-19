/* Per-platform posters. Each takes (finalPath, caption) and returns an external_id when posted.
   These are best-effort wrappers around documented APIs; many require manual OAuth + sandbox approval first.
   When tokens are missing, the call returns { skipped: true } — the worker logs and moves on. */

import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { logger } from "../utils/log.js";

const log = logger("publish");

export type PublishResult = { ok: boolean; skipped?: boolean; external_id?: string; url?: string; error?: string };

/* -------- TikTok Content Posting API (PULL_FROM_URL flow requires public URL; FILE_UPLOAD shown here) -------- */
export async function postToTikTok(finalPath: string, caption?: string): Promise<PublishResult> {
  const token = env().TIKTOK_ACCESS_TOKEN;
  if (!token) return { ok: false, skipped: true, error: "TIKTOK_ACCESS_TOKEN not set" };

  // 1. INIT (file upload mode)
  const stat = fs.statSync(finalPath);
  const init = await fetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      post_info: { title: caption?.slice(0, 150) ?? "" , privacy_level: "MUTUAL_FOLLOW_FRIENDS", disable_comment: false, disable_duet: false, disable_stitch: false },
      source_info: { source: "FILE_UPLOAD", video_size: stat.size, chunk_size: stat.size, total_chunk_count: 1 },
    }),
  });
  if (!init.ok) return { ok: false, error: `tiktok init ${init.status}` };
  const initJson: any = await init.json();
  const uploadUrl = initJson?.data?.upload_url;
  const publishId = initJson?.data?.publish_id;
  if (!uploadUrl) return { ok: false, error: "tiktok: no upload_url" };

  // 2. PUT video bytes
  const buf = fs.readFileSync(finalPath);
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Range": `bytes 0-${stat.size - 1}/${stat.size}` }, body: buf });
  if (!put.ok) return { ok: false, error: `tiktok put ${put.status}` };

  return { ok: true, external_id: publishId };
}

/* -------- Instagram Reels (Graph API, requires public URL) -------- */
export async function postToInstagram(finalPath: string, caption?: string): Promise<PublishResult> {
  const token = env().INSTAGRAM_ACCESS_TOKEN;
  const igId = env().INSTAGRAM_BUSINESS_ID;
  if (!token || !igId) return { ok: false, skipped: true, error: "INSTAGRAM_ACCESS_TOKEN/BUSINESS_ID missing" };
  // The video must be at a publicly reachable URL. We assume the caller serves /files/outputs/... via a tunnel/CDN.
  const publicUrl = `${process.env.PUBLIC_BASE_URL ?? ""}/files/outputs/${path.relative(env().OUTPUTS_DIR, finalPath).replace(/\\/g, "/")}`;
  if (!publicUrl.startsWith("http")) return { ok: false, error: "PUBLIC_BASE_URL not set; cannot post to IG without public URL" };

  const create = await fetch(`https://graph.facebook.com/v20.0/${igId}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ media_type: "REELS", video_url: publicUrl, caption, access_token: token }),
  });
  if (!create.ok) return { ok: false, error: `ig create ${create.status}` };
  const cj: any = await create.json();
  const containerId = cj?.id;
  // Poll until ready
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const st = await fetch(`https://graph.facebook.com/v20.0/${containerId}?fields=status_code&access_token=${token}`);
    const sj: any = await st.json();
    if (sj?.status_code === "FINISHED") break;
    if (sj?.status_code === "ERROR") return { ok: false, error: "ig media error" };
  }
  const pub = await fetch(`https://graph.facebook.com/v20.0/${igId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ creation_id: containerId, access_token: token }),
  });
  if (!pub.ok) return { ok: false, error: `ig publish ${pub.status}` };
  const pj: any = await pub.json();
  return { ok: true, external_id: pj?.id };
}

/* -------- YouTube Shorts (videos.insert via OAuth refresh token) -------- */
export async function postToYouTubeShort(finalPath: string, caption?: string): Promise<PublishResult> {
  const cid = env().YOUTUBE_CLIENT_ID;
  const cs = env().YOUTUBE_CLIENT_SECRET;
  const rt = env().YOUTUBE_REFRESH_TOKEN;
  if (!cid || !cs || !rt) return { ok: false, skipped: true, error: "YOUTUBE_* envs missing" };
  // 1. Exchange refresh token for access token
  const tokRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cid, client_secret: cs, refresh_token: rt, grant_type: "refresh_token" }),
  });
  if (!tokRes.ok) return { ok: false, error: `yt token ${tokRes.status}` };
  const tj: any = await tokRes.json();
  const at = tj.access_token;

  const meta = {
    snippet: { title: (caption ?? "Short").slice(0, 95) + " #Shorts", description: caption ?? "", categoryId: "22" },
    status: { privacyStatus: "private", selfDeclaredMadeForKids: false },
  };
  // multipart/related upload
  const boundary = "----yt" + Math.random().toString(36).slice(2);
  const buf = fs.readFileSync(finalPath);
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: video/mp4\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([head, buf, tail]);
  const up = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=multipart", {
    method: "POST",
    headers: { Authorization: `Bearer ${at}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!up.ok) return { ok: false, error: `yt upload ${up.status}: ${(await up.text()).slice(0, 200)}` };
  const uj: any = await up.json();
  return { ok: true, external_id: uj.id, url: `https://youtube.com/shorts/${uj.id}` };
}

/* -------- X (Twitter) Media + Post via v2 (paid tier required) -------- */
export async function postToX(finalPath: string, caption?: string): Promise<PublishResult> {
  const tok = env().X_BEARER_TOKEN;
  if (!tok) return { ok: false, skipped: true, error: "X_BEARER_TOKEN missing" };
  // X media upload requires app-only OAuth with v1.1 endpoint; bearer alone is insufficient.
  // We return skipped here with guidance.
  return { ok: false, skipped: true, error: "X needs OAuth1 user-context tokens; not implemented in v0" };
}

/* -------- LinkedIn (org page; requires manual asset register flow) -------- */
export async function postToLinkedIn(finalPath: string, caption?: string): Promise<PublishResult> {
  const tok = env().LINKEDIN_ACCESS_TOKEN;
  const org = env().LINKEDIN_ORG_URN;
  if (!tok || !org) return { ok: false, skipped: true, error: "LINKEDIN_* envs missing" };
  log.warn("linkedin.todo", { msg: "implement asset register + UPLOAD + share" });
  return { ok: false, skipped: true, error: "LinkedIn: register-upload-share flow not yet implemented" };
}

export const POSTERS = {
  tiktok: postToTikTok,
  reels: postToInstagram,
  shorts: postToYouTubeShort,
  x: postToX,
  linkedin: postToLinkedIn,
} as const;

export type Platform = keyof typeof POSTERS;
