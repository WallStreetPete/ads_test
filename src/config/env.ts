import { config as loadDotenv } from "dotenv";
import { z } from "zod";
import path from "node:path";
import fs from "node:fs";

// Walk up from cwd looking for .env in this project, then the parent SoftwareDistribution .env
const candidates = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../.env"),
  path.resolve(process.cwd(), "../../.env"),
];
for (const p of candidates) {
  if (fs.existsSync(p)) loadDotenv({ path: p, override: false });
}

// Map alternate env var names from the parent .env (Gemini_AI_STUDIO_API_KEY, Fal_API_KEY)
process.env.GEMINI_API_KEY ||= process.env.Gemini_AI_STUDIO_API_KEY || process.env.GOOGLE_API_KEY || "";
process.env.FAL_KEY ||= process.env.Fal_API_KEY || process.env.FAL_API_KEY || "";

const schema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1, "ANTHROPIC_API_KEY required"),
  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY required (or Gemini_AI_STUDIO_API_KEY)"),
  FAL_KEY: z.string().min(1, "FAL_KEY required (or Fal_API_KEY)"),
  ELEVENLABS_API_KEY: z.string().min(1, "ELEVENLABS_API_KEY required"),

  FIRECRAWL_API_KEY: z.string().optional(),
  EXA_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  PARALLEL_API_KEY: z.string().optional(),

  // Publishing
  TIKTOK_CLIENT_KEY: z.string().optional(),
  TIKTOK_CLIENT_SECRET: z.string().optional(),
  TIKTOK_ACCESS_TOKEN: z.string().optional(),
  INSTAGRAM_ACCESS_TOKEN: z.string().optional(),
  INSTAGRAM_BUSINESS_ID: z.string().optional(),
  YOUTUBE_CLIENT_ID: z.string().optional(),
  YOUTUBE_CLIENT_SECRET: z.string().optional(),
  YOUTUBE_REFRESH_TOKEN: z.string().optional(),
  X_BEARER_TOKEN: z.string().optional(),
  LINKEDIN_ACCESS_TOKEN: z.string().optional(),
  LINKEDIN_ORG_URN: z.string().optional(),
  BUFFER_ACCESS_TOKEN: z.string().optional(),
  POSTIZ_API_URL: z.string().optional(),

  PORT: z.coerce.number().default(4000),
  WEB_PORT: z.coerce.number().default(3000),
  DATA_DIR: z.string().default("./data"),
  OUTPUTS_DIR: z.string().default("./outputs"),
  ACTORS_DIR: z.string().default("./actors"),
  ASSETS_DIR: z.string().default("./assets"),

  CLAUDE_DIRECTOR_MODEL: z.string().default("claude-opus-4-7"),
  CLAUDE_WORKER_MODEL: z.string().default("claude-sonnet-4-6"),
  GEMINI_IMAGE_MODEL: z.string().default("imagen-4.0-generate-001"),
  GEMINI_NANO_BANANA_MODEL: z.string().default("gemini-2.5-flash-image"),
  GEMINI_VEO_MODEL: z.string().default("veo-3.1-generate-preview"),
  ELEVENLABS_TTS_MODEL: z.string().default("eleven_v3"),

  FACE_SIDECAR_URL: z.string().optional(),
  FACE_MAX_COSINE_DISTANCE: z.coerce.number().default(0.35),

  WEBHOOK_URL: z.string().optional(),
  WEBHOOK_SECRET: z.string().optional(),
  SLACK_WEBHOOK_URL: z.string().optional().describe("Incoming-webhook URL from a Slack app — receives ad.completed / publication.posted / publication.failed events as Block Kit messages."),
});

export type Env = z.infer<typeof schema>;

let _env: Env | null = null;
export function env(): Env {
  if (_env) return _env;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment:\n${issues}\n\nCopy .env.example → .env and fill in values.`);
  }
  _env = parsed.data;
  return _env;
}

export function ensureDirs() {
  const e = env();
  for (const d of [e.DATA_DIR, e.OUTPUTS_DIR, e.ACTORS_DIR, e.ASSETS_DIR]) {
    fs.mkdirSync(path.resolve(d), { recursive: true });
  }
}
