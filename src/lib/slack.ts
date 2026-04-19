/* Slack-app shell: post WebhookEvent payloads as Block Kit messages to a
   Slack incoming webhook. Fire-and-forget — never throws.

   Set SLACK_WEBHOOK_URL in .env (Slack incoming-webhook URL from a custom app).
   Wired as a side-fanout inside src/lib/webhook.ts.postWebhook so users get
   the same event over both raw HTTP webhook and Slack without double-posting. */

import { env } from "../config/env.js";
import { logger } from "../utils/log.js";
import type { WebhookEvent } from "./webhook.js";

const log = logger("slack");

export function slackConfigured(): boolean {
  return !!env().SLACK_WEBHOOK_URL;
}

export function postSlack(event: WebhookEvent): void {
  const url = env().SLACK_WEBHOOK_URL;
  if (!url) return;
  const payload = renderSlack(event);
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  })
    .then((r) => { if (!r.ok) log.warn("slack.http", { status: r.status, type: event.type }); })
    .catch((e) => log.warn("slack.fail", { err: e?.message, type: event.type }));
}

function fmtCents(c?: number): string {
  if (typeof c !== "number" || !isFinite(c)) return "—";
  return `$${(c / 100).toFixed(2)}`;
}

type SlackBlock = Record<string, any>;
type SlackPayload = { text: string; blocks: SlackBlock[] };

function renderSlack(event: WebhookEvent): SlackPayload {
  switch (event.type) {
    case "ad.completed": {
      const passed = event.quality?.passed;
      const status = passed === true ? "✅ passed" : passed === false ? "⚠️ failed gates" : "ℹ️ rendered";
      const text = `Ad ${event.ad_id} ${status} — ${fmtCents(event.cost_cents)}`;
      return {
        text,
        blocks: [
          { type: "header", text: { type: "plain_text", text: "🎬 Ad rendered", emoji: true } },
          {
            type: "section",
            fields: [
              { type: "mrkdwn", text: `*Ad*\n\`${event.ad_id}\`` },
              { type: "mrkdwn", text: `*Project*\n\`${event.project_id}\`` },
              { type: "mrkdwn", text: `*Quality*\n${status}` },
              { type: "mrkdwn", text: `*Cost*\n${fmtCents(event.cost_cents)}` },
            ],
          },
          { type: "context", elements: [{ type: "mrkdwn", text: `📁 ${event.final_path}` }] },
        ],
      };
    }
    case "publication.posted": {
      const text = `Posted to ${event.platform} — ${event.url ?? event.external_id ?? event.ad_id}`;
      const blocks: SlackBlock[] = [
        { type: "header", text: { type: "plain_text", text: `📤 Published to ${event.platform}`, emoji: true } },
        {
          type: "section",
          fields: [
            { type: "mrkdwn", text: `*Ad*\n\`${event.ad_id}\`` },
            { type: "mrkdwn", text: `*Platform*\n${event.platform}` },
          ],
        },
      ];
      if (event.url) {
        blocks.push({ type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Open post" }, url: event.url }] });
      } else if (event.external_id) {
        blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: `external_id: \`${event.external_id}\`` }] });
      }
      return { text, blocks };
    }
    case "publication.failed": {
      const text = `❌ ${event.platform} publish failed for ${event.ad_id}: ${event.error}`;
      return {
        text,
        blocks: [
          { type: "header", text: { type: "plain_text", text: `❌ Publish failed (${event.platform})`, emoji: true } },
          {
            type: "section",
            fields: [
              { type: "mrkdwn", text: `*Ad*\n\`${event.ad_id}\`` },
              { type: "mrkdwn", text: `*Platform*\n${event.platform}` },
            ],
          },
          { type: "section", text: { type: "mrkdwn", text: `\`\`\`${event.error}\`\`\`` } },
        ],
      };
    }
  }
}
