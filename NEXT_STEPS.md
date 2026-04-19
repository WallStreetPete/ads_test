# Next steps & roadmap

## v0.1 → v0.2 (the next 2-4 weeks)

### Make it actually easy to use
1. **One-command bootstrap** — `pnpm dlx ai-ad-studio init` that asks for a brand color + URL, walks the user through ElevenLabs voice clone, and produces an actor + a sample ad. The current install requires too many manual decisions.
2. **First-run wizard in the canvas** — when there are 0 actors, show a 3-step illustrated guide (record voice → describe actor → review variants) instead of dropping the user into a blank chat.
3. **"Drop a screen recording" affordance** — full-canvas drop zone for `.mp4/.mov` that file-routes to `assets/product-clips/`. Today the user has to copy files manually.
4. ~~**Per-actor workspaces** — current model is one global actors/ directory. Multi-project support already exists in SQLite; surface it (sidebar of projects).~~ ✅ Project switcher shipped: new top-bar in `web/components/Canvas.tsx` mounts `ProjectSwitcher.tsx` (a `<select>` of all `/api/projects` rows + inline "+ new" that POSTs a chat command to create one). Persists via `localStorage` through the existing zustand store.
5. **Cost meter in the canvas** — ~~read `jobs.cost_cents`~~ ✅ now real. Surface `/api/admin/runs.rollup.totals.cents` as a header pill in the canvas so users see "this session: $X" live.
6. ~~**Inline preview-to-confirm before publish** — embed the final MP4 in the chat result so the user can hit "looks good → schedule" without leaving the rail.~~ ✅ `ChatRail.tsx` now watches the SSE op stream for the most-recent `ad.completed` op (filtered to active project), and pins a `<PreviewCard>` above the input: a `<video controls>` of the rendered MP4 (served via `/files/outputs/...`) with two buttons — "Schedule → TikTok + Reels" and "Re-grade" — both of which POST a natural-language command to `/api/chat` so the director invokes `publish_schedule` / `quality_check` without the user retyping.

### Make it actually easy to customize
1. ~~**Brand kits** — `brand_kits` table: color, font, logo path, tone-of-voice paragraph. Let the agent reference `brand_kit_id` instead of plumbing a hex per call.~~ ✅ Shipped: SQL table + `src/store/brand-kits.ts` + 5 MCP tools (`brand_kit_create/list/get/update`, `project_attach_brand_kit`). `render_ad` now resolves brand from kit when args omitted. ✅ Picker shipped: `web/components/BrandKitsPanel.tsx` mounted under `ActorsPanel` lists kits with a color swatch, marks the attached one "● active", and clicking another kit POSTs to `/api/chat` to invoke `project_attach_brand_kit`.
2. **Template ads** — save any rendered ad as a "template", then `batch.generate({ template_id, variant_axis })` already wired but no UI.
3. ~~**Caption styles as components** — today there's only `popping-word`. Add `karaoke` and `static-line` Remotion compositions and let the agent pick.~~ ✅ `CaptionOverlay.tsx` now branches on `style: "popping" | "karaoke" | "static"`. Karaoke shows a 6-word line and flips each word from dim → brand color as it's spoken; static-line shows a single legible 8-word line, no animation. Plumbed via `caption_style` arg on the `render_ad` MCP tool → `composeAd({ captionStyle })` → `AdV1` props. Default remains popping.
4. **Pluggable actor packs** — `actors/` could ship 5-10 reference celebrity-adjacent (royalty-clean) actors so users don't have to start from scratch. Keep nudge text: "or build your own."
5. **Editable system prompt** — surface the director's system prompt in `/admin/director` for power users to tune (with a reset-to-default button).
6. ~~**Webhooks** — `POST $WEBHOOK_URL` whenever an ad finishes / a publication posts.~~ ✅ Shipped: set `WEBHOOK_URL` (+ optional `WEBHOOK_SECRET` for HMAC sig) in `.env`. Events: `ad.completed`, `publication.posted`, `publication.failed`. ✅ Slack-app shell shipped: set `SLACK_WEBHOOK_URL` (Slack incoming webhook) and `postWebhook` fans out a Block Kit message in addition to the raw HTTP POST. Each event renders as a header + key/value field section (ad.completed shows pass/fail + cost; publication.posted adds an "Open post" button when a URL is returned; publication.failed shows the error in a code block). Both fan-outs are independent and either can be configured alone.

### Quality moats
1. ~~**Insight-Face Python sidecar** — the vision-judge identity check is loose. Run a real face-embedding model (cosine distance < 0.35 hard gate).~~ ✅ Stub shipped under `services/face/`; set `FACE_SIDECAR_URL` to enable. Next: package as a Tauri sidecar binary so users don't need a Python env.
2. **Veo→Hedra fallback automation** — currently happens once per generation. Add a "tried 2x and still drifted → user-confirm before charging more" loop.
3. **Per-beat lip-sync segmentation** — Sync 1.6 works best on shorter clips. Cut talking-head into per-beat segments before the post-pass.
4. ~~**Caption hot-zone safety** — generate captions inside TikTok/IG safe zones (top 12% / bottom 20% clear). Currently we pad but don't enforce.~~ ✅ `src/remotion/compositions/CaptionOverlay.tsx` now reads `useVideoConfig().height` and clamps the caption block between `height * 0.12` (top) and `height * 0.20` (bottom) so TikTok/IG UI chrome can't cover key words.
5. ~~**A/B preference learning** — `memory.record_preference` is wired but never read.~~ ✅ `pipeline/preferences.ts` now summarises wins by axis and injects a "user preference signal" hint into both `generateHooks` and `pickVariantForScene`. ✅ Cross-project aggregation shipped: per-project tallies are merged with cross-project tallies (cross-project weighted 0.5x) so a freshly-created project still benefits from prior wins. Prompt hint labels the scope ("this project" / "prior projects" / "merged") so the agent knows how loud the signal is.

### Publishing breadth
1. **TikTok**: complete the sandbox-→production approval (~2-3 weeks lead time — start day 1).
2. **X**: implement OAuth1 user-context (chunked media upload v1.1 + post v2). The bearer-only flow is insufficient.
3. **LinkedIn**: register-upload-share asset flow.
4. **Threads / Bluesky**: add when their video APIs stabilize.
5. **Buffer / Postiz fallthrough** — for users who don't want per-platform OAuth, allow a single Buffer access token.
6. **Scheduling UI**: a calendar grid in the canvas where the user drags ad cards onto times.

## v0.3 (the next 2-3 months)

1. **Desktop shell (Tauri)** — single-binary distribution. Eliminates the "two terminals" problem.
2. **Multi-actor scene composition** — two actors talking to each other (interview style), or a presenter + B-roll talent.
3. **Live-recorded source clips** — let the user record screen+mic in-canvas (`getDisplayMedia`) and have the agent slot it into a beat.
4. **Eval-driven prompt tuning** — every failed quality gate becomes a row in an evals table. Weekly Claude run reads them, proposes prompt diffs, opens a PR.
5. **Vercel Workflow DevKit** — port the long-running pipelines (batch, publish-watcher) to durable workflows so a server crash doesn't lose work.
6. **Cache layer** — actor variants and music beds cache by content-hash (Vercel Runtime Cache or local disk). Saves $0.50-2 per ad on regenerations.
7. **Cost router** — keep the choice "Veo 3.1 vs Hedra vs Sora-style alternatives" pluggable so we can chase $/quality as new models ship.

## Operational improvements

1. **Telemetry to Axiom** — currently logs to stdout + the SQLite jobs table. OpenTelemetry exporter to Axiom would give per-tool latency/error dashboards across users.
2. **Backups of the actors/ folder** — once a user has spent $1+ building an actor bible, losing it is awful. Auto-backup to user-supplied S3/R2.
3. ~~**Plan-mode dry runs** — `pnpm batch --dry-run` prints token & dollar estimates and hooks/scripts without firing video gen. Critical for trust.~~ ✅ `src/cli/batch.ts` now exposes `--dry-run`: ingests the brief + generates hooks (cheap), then prints a per-line cost table built from `src/lib/pricing.ts` (claude script-expand, ElevenLabs TTS, Veo, Hedra fallback est, Sync 1.6, Kling ×2, music, Whisper, vision-judge), per-ad total, batch total, and the hook list. Skips all video gen. ✅ Add `--print-script` to also expand each hook into the full beat-by-beat script (Claude only, ~$0.005/script — still no video gen).
4. ~~**Rate limiting per provider** — `p-queue` exists in batch.ts but each provider needs its own queue (Veo concurrency = 1, Kling = 4, ElevenLabs = 8).~~ ✅ `src/lib/rate-limit.ts` wraps every Anthropic / Gemini / Fal / ElevenLabs call. Defaults: veo=1, hedra=2, sync=4, kling=4, whisper=4, imagen=2, nanoBanana=4, gemini=4, anthropic=8, elevenlabs=8. Override via `RATE_VEO=2` etc. Live state at `/api/health.rate_limits`.
5. **Hooks for compliance** — the user can add a Claude Code hook that scans every script for legal claims ("FDA-approved", "free", "best") before voiceover.
6. **Privacy posture** — make it explicit: actor photos never leave the user's machine + the named providers. Add a CLI flag that disables logging payloads.

## "Streamline for accessibility" — concrete UX wins

1. **Default to a stock actor pack on first run.** Let the user generate value within 60 seconds; building an actor can wait.
2. **One CTA in the empty state**: "Paste a product URL". The whole pipeline is unblocked from a single input.
3. **Inline tooltips on every quality gate failure** with one-click "fix now" buttons that map to the right tool.
4. **Voice-only mode** — full-screen mic icon, no canvas. For users who want to drive while walking. The director already speaks in plain language.
5. **Slack-app shell** — `/adstudio brief https://yourapp.com` posts a thread and back-replies with finished MP4s. Eliminates the install entirely for marketing teams.
6. **Per-output cost line item** — every Scene/Timeline card shows `$X` so the user learns the economics by osmosis.

## "Customizable" — extension points to expose

- **Custom MCP servers** — the director already loads via `mcpServers`; add user-defined servers via `~/.aiadstudio/mcp.json` so power users can plug in proprietary tools (CRM, analytics) and have the agent reference them while writing scripts.
- **Custom Remotion compositions** — point `REMOTION_COMPOSITION_DIR` at the user's repo to swap the AdV1 template.
- **Custom system prompt fragments** — `~/.aiadstudio/director.md` is appended to the system prompt. Lets users add brand voice constraints.
- **Custom hook generators** — `pipeline/script.generateHooks` accepts a `format` axis; let users register their own (`{ id: "tik-tok-stitch", template: "..." }`).
- **Custom quality gates** — `pipeline/quality.ts` exports `runQualityGates`; expose a `customGates: Array<(ad) => Promise<GateResult>>` so users can add their own (e.g. brand-color presence, banned-word check).
