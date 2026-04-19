# ai-ad-studio

Agent-native pipeline that generates hyper-real, character-consistent short-form video ads from a product URL + an AI actor. Voice + text → live canvas → 9:16 MP4 → publish.

Built on:
- **Anthropic Claude** (`claude-opus-4-7` director, `claude-sonnet-4-6` workers) via the **Claude Agent SDK**
- **Google Gemini** — Imagen 4 (canonical portrait) · Nano Banana / `gemini-2.5-flash-image` (identity-preserving variants) · Veo 3.1 (image→video w/ native audio)
- **Fal.ai** — Hedra Character-3 (talking-head fallback) · Sync 1.6 (lip-sync post-pass) · Kling 2.1 Pro (b-roll) · Whisper (captions)
- **ElevenLabs** — `eleven_v3` TTS · Voice Cloning · Music · SFX
- **Remotion 4** — 9:16 composition with popping-word captions + CTA card
- **Fastify + Next.js + SSE** — agent server with a live canvas (actors / scenes / timeline / chat)
- **Better-SQLite3** — project store + event-sourced ops log + jobs telemetry
- **Per-platform publishers** — TikTok Content Posting, Instagram Reels, YouTube Shorts (X & LinkedIn stubbed)

The CLI pipeline (`actor-create`, `ad-generate`, `batch`, `post`) is the engine; the Agent SDK + Next.js canvas wraps it so the user drives everything by voice or text.

## Quickstart

```bash
cd ai-ad-studio
pnpm install                                                # or: npm install
cp .env.example .env                                         # already populated for this workspace via parent .env
pnpm tsx src/lib/anthropic.ts -e 'console.log("env ok")'    # smoke check (or `pnpm test`)

# 1. Build an actor
pnpm actor:create -n "Maya" -p "29yo Latina, curly dark hair, indie-dev coffee-shop vibe" -c 15 \
  --voice-sample ./assets/voice-samples/me.mp3

# 2. Generate one ad
pnpm ad:generate --product https://yourapp.com --actor maya --duration 20 --cta-url https://yourapp.com/start

# 3. Batch 10 variants
pnpm batch --product https://yourapp.com --actor maya --count 10

# 4. (or) start the agent server + canvas
pnpm server                  # http://localhost:4000
pnpm web:dev                 # http://localhost:3000
```

In the canvas, hold **space** to push-to-talk. Try:
> "Build an actor named Maya. 29, Latina, curly dark hair, warm eyes. Indie-dev / coffee-shop vibe. Generate her bible."
> "Ingest https://yourapp.com and write 5 PAS hooks."
> "Make ads 1 and 3. Maya speaks for the first 4s, then product demo, then CTA. 20s total."

## Project layout

```
src/
  config/env.ts             zod-validated env loader (reads parent .env)
  config/models.ts          model IDs + defaults (identity / lipsync / audio gates)
  lib/{anthropic,gemini,fal,elevenlabs,scrape}.ts
  pipeline/
    actor.ts                Imagen reference + Nano Banana variants + voice clone
    script.ts               URL → brief → hooks → beat-by-beat script
    voice.ts                ElevenLabs v3 TTS w/ emotion tags
    talking-head.ts         Veo 3.1 (primary) · Hedra (fallback) · Sync 1.6 post
    broll.ts                user clips OR Imagen+Kling cutaways
    captions.ts             Whisper word-level → SRT + JSON
    music.ts                ElevenLabs Music bed
    compose.ts              ffmpeg stitch + Remotion overlay → final MP4
    quality.ts              6 automated gates
  cli/{actor-create,ad-generate,batch,post,index}.ts
  remotion/                 Root + AdV1 + CaptionOverlay
  agent/{tools,director,run}.ts   Claude Agent SDK wrapper + terminal client
  store/{db,projects}.ts    SQLite + event-sourced ops log
  publish/{platforms,scheduler}.ts
  server/index.ts           Fastify: SSE / chat / transcribe / admin
  utils/{fs,log,events,video}.ts
web/                        Next.js 16 canvas (chat rail + actors + scenes + timeline)
test/{smoke,evals,e2e}.ts   vitest + agent eval harness + e2e smoke
```

## How identity stays locked across dozens of ads

1. **Reference**: Imagen 4 generates one canonical 9:16 portrait with 3-5 specific, repeatable features (freckles, hair part, jaw line, eye shape). Saved as `actors/<slug>/reference.png`.
2. **Variants**: Nano Banana edits the same face into 15 wardrobes / settings / lighting / angles / expressions — always with `Keep the same person's exact face / freckles / skin tone …` clause.
3. **Talking head**: Veo 3.1 takes the chosen variant as the first frame + the voiceover audio as a sync reference. The first frame anchors identity; native synced audio handles lip-sync.
4. **Identity gate**: A vision-judge call (Gemini 2.5 Flash) compares the rendered first frame to the reference. If similarity < 0.65, we fall back to Hedra Character-3 which is more identity-stable on longer clips.
5. **Lip-sync gate**: Sync 1.6 post-pass + confidence score. Below 0.85 → re-run.

## Quality gates (every ad must pass)

| Gate | Threshold |
|---|---|
| Identity (vision judge) | ≥ 0.65 vs reference |
| Lip-sync (Sync 1.6) | confidence ≥ 0.85 |
| Voice peak / mean | peak ≤ -1 dB, mean ∈ [-28, -10] |
| Duration | within ±1s of target |
| Hook timing | first word ≤ 1.5s |

If any fails, the relevant component regenerates — not the whole ad.

## Costs (per 20s ad, rough)

| Component | $ |
|---|---|
| Script (Claude Sonnet) | 0.02 |
| 1 actor variant (if new) | 0.04 |
| Voice (ElevenLabs v3) | 0.15 |
| Talking head (Veo 3.1, 8s) | 3 – 8 |
| B-roll (Kling 2.1 Pro × 2 × 5s) | 0.70 |
| Lip-sync post-pass | 0.10 |
| Music bed | 0.10 |
| Whisper | 0.01 |
| **Total** | **≈ $4 – 10** |

100 ads/month = ~$400-1000 in API.

## Publishing

| Platform | Status | Notes |
|---|---|---|
| **TikTok Content Posting** | ✅ wired | needs sandbox→prod approval (~2-3 weeks) + domain verification |
| **Instagram Reels** | ✅ wired | needs Business/Creator + public MP4 URL (`PUBLIC_BASE_URL`) |
| **YouTube Shorts** | ✅ wired | OAuth refresh token; auto-appends `#Shorts` |
| **X (Twitter)** | stub | requires OAuth1 user-context — TODO |
| **LinkedIn** | stub | register-upload-share flow — TODO |

`publish_schedule` always runs `quality_check` and refuses if any gate fails.

## Operating the agent

- **CLI** — `pnpm agent` opens a terminal client.
- **Canvas** — `pnpm server` + `pnpm web:dev` → http://localhost:3000.
- **Hold space** anywhere on the canvas to push-to-talk; transcript flows to the director.
- **SSE bus** at `/api/events` mirrors every tool call + op. The Scenes panel and Timeline subscribe to it.
- **Admin** — http://localhost:3000/admin/runs shows tool-call latencies, costs, errors.

## Tests

```bash
pnpm test                          # vitest (network smoke)
pnpm evals                         # tool-use eval harness against golden prompts
RUN_E2E=1 E2E_URL=https://... pnpm test:e2e
```

## Future roadmap (next steps)

See `NEXT_STEPS.md`.
