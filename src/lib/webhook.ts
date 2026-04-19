/* Outbound webhook fan-out. Fire-and-forget — never throws.

   Set WEBHOOK_URL in .env. Optional WEBHOOK_SECRET is sent as
   `X-Studio-Signature: sha256=<hex>` so receivers can verify authenticity.

   Event shapes (versioned):
     { v: 1, type: "ad.completed",       project_id, ad_id, final_path, quality, cost_cents }
     { v: 1, type: "publication.posted", project_id, ad_id, platform, external_id, url }
     { v: 1, type: "publication.failed", project_id, ad_id, platform, error }
*/

import { createHmac } from "node:crypto";
import { env } from "../config/env.js";
import { logger } from "../utils/log.js";
import { postSlack } from "./slack.js";

const log = logger("webhook");

export type WebhookEvent =
  | { type: "ad.completed"; project_id: string; ad_id: string; final_path: string; quality?: any; cost_cents?: number }
  | { type: "publication.posted"; project_id: string; ad_id: string; platform: string; external_id?: string; url?: string }
  | { type: "publication.failed"; project_id: string; ad_id: string; platform: string; error: string };

export function postWebhook(event: WebhookEvent): void {
  // Fan-out #1: Slack (Block Kit).
  postSlack(event);

  // Fan-out #2: raw HTTP webhook with optional HMAC sig.
  const url = env().WEBHOOK_URL;
  if (!url) return;
  const body = JSON.stringify({ v: 1, ts: Date.now(), ...event });
  const headers: Record<string, string> = { "content-type": "application/json", "user-agent": "ai-ad-studio/0.1" };
  const secret = env().WEBHOOK_SECRET;
  if (secret) headers["x-studio-signature"] = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

  // Fire-and-forget. Don't await; never throw.
  fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(10_000) })
    .then((r) => { if (!r.ok) log.warn("webhook.http", { status: r.status, type: event.type }); })
    .catch((e) => log.warn("webhook.fail", { err: e?.message, type: event.type }));
}
