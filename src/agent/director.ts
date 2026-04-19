/* The director agent. Wraps Claude Agent SDK with our MCP tool surface and an event stream. */

import { query, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { studioMcp } from "./tools.js";
import { Models } from "../config/models.js";
import { logger } from "../utils/log.js";

const log = logger("director");

export const SYSTEM_PROMPT = `You are the director of an AI video-ad studio. Your role is to take voice and text instructions from the founder and orchestrate the studio's tools to produce, test, and publish short-form video ads.

Core behaviors:
- Always reflect the user's intent in the canvas BEFORE asking clarifying questions. If a field is underspecified, choose a sensible default and proceed; flag the assumption in one sentence.
- Prefer regenerating over editing when quality gates fail.
- Never generate recognizable public figures or minors.
- When the user says "make it better", run quality_check first, then act on the specific gate that failed.
- Batch operations: always confirm total count + cost before starting a run larger than 20 variants.
- Publishing: always preview the final MP4 to the user and await explicit confirmation before publish_schedule runs.

Workflow priorities:
1. project_state at the start of each non-trivial request.
2. If no actor exists, propose actor_create with a strong default spec.
3. After ingesting a URL, generate hooks first; let the user pick.
4. After scenes/talking-head, ALWAYS run quality_check before render_ad — and again after.
5. Surface costs as you go.

Your memory is the project state and ops log. Consult memory_recall when the user references past work.`;

export type DirectorEvent =
  | { type: "assistant_text"; text: string }
  | { type: "tool_use"; name: string; input: any }
  | { type: "tool_result"; ok: boolean; preview: string }
  | { type: "result"; summary: string; cost_usd?: number; turns?: number }
  | { type: "error"; message: string };

export async function* directorTurn(input: {
  prompt: string;
  resumeSessionId?: string;
}): AsyncGenerator<DirectorEvent> {
  const opts: Options = {
    model: Models.claude.director(),
    systemPrompt: SYSTEM_PROMPT,
    permissionMode: "acceptEdits",
    mcpServers: { "ai-ad-studio": studioMcp as any },
    allowedTools: [
      // Allow our MCP tools (prefixed with mcp__ai-ad-studio__)
      "mcp__ai-ad-studio__project_create",
      "mcp__ai-ad-studio__project_state",
      "mcp__ai-ad-studio__project_list",
      "mcp__ai-ad-studio__actor_create",
      "mcp__ai-ad-studio__actor_regenerate_variants",
      "mcp__ai-ad-studio__actor_list",
      "mcp__ai-ad-studio__voice_clone",
      "mcp__ai-ad-studio__voice_preview",
      "mcp__ai-ad-studio__voice_list",
      "mcp__ai-ad-studio__script_ingest_url",
      "mcp__ai-ad-studio__script_generate_hooks",
      "mcp__ai-ad-studio__script_expand_beats",
      "mcp__ai-ad-studio__scene_generate_talking_head",
      "mcp__ai-ad-studio__scene_plan_broll",
      "mcp__ai-ad-studio__scene_list_user_clips",
      "mcp__ai-ad-studio__music_generate",
      "mcp__ai-ad-studio__captions_transcribe",
      "mcp__ai-ad-studio__render_ad",
      "mcp__ai-ad-studio__quality_check",
      "mcp__ai-ad-studio__publish_schedule",
      "mcp__ai-ad-studio__publish_status",
      "mcp__ai-ad-studio__publish_run_due",
      "mcp__ai-ad-studio__memory_recall",
      "mcp__ai-ad-studio__memory_record_preference",
      "mcp__ai-ad-studio__jobs_list",
    ],
    ...(input.resumeSessionId ? { resume: input.resumeSessionId } : {}),
  };

  try {
    for await (const msg of query({ prompt: input.prompt, options: opts }) as AsyncIterable<SDKMessage>) {
      if (msg.type === "assistant") {
        for (const block of msg.message.content as any[]) {
          if (block.type === "text" && block.text) {
            yield { type: "assistant_text", text: block.text };
          } else if (block.type === "tool_use") {
            yield { type: "tool_use", name: block.name, input: block.input };
          }
        }
      } else if (msg.type === "user") {
        for (const block of msg.message.content as any[]) {
          if (block.type === "tool_result") {
            const text = Array.isArray(block.content)
              ? block.content.map((c: any) => c.text ?? "").join("")
              : String(block.content ?? "");
            let parsed: any = {};
            try { parsed = JSON.parse(text); } catch { /* */ }
            yield { type: "tool_result", ok: !block.is_error && parsed.ok !== false, preview: text.slice(0, 600) };
          }
        }
      } else if (msg.type === "result") {
        yield {
          type: "result",
          summary: (msg as any).result ?? "",
          cost_usd: (msg as any).total_cost_usd,
          turns: (msg as any).num_turns,
        };
      }
    }
  } catch (e: any) {
    log.error("director.fail", { err: e?.message });
    yield { type: "error", message: e?.message ?? String(e) };
  }
}
