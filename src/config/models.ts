import { env } from "./env.js";

export const Models = {
  claude: {
    director: () => env().CLAUDE_DIRECTOR_MODEL,
    worker: () => env().CLAUDE_WORKER_MODEL,
  },
  gemini: {
    image: () => env().GEMINI_IMAGE_MODEL,        // Imagen 4 — initial portrait
    nanoBanana: () => env().GEMINI_NANO_BANANA_MODEL, // Identity-preserving edits
    veo: () => env().GEMINI_VEO_MODEL,             // Image-to-video w/ native audio
    visionJudge: () => "gemini-2.5-flash",
  },
  elevenlabs: {
    tts: () => env().ELEVENLABS_TTS_MODEL,         // eleven_v3
    music: () => "music_v1",
    sfx: () => "sound_effects_v1",
  },
  fal: {
    hedra: "fal-ai/hedra/character-3",
    syncLip: "fal-ai/sync-lipsync",
    klingLip: "fal-ai/kling-video/v1/lipsync",
    klingI2V: "fal-ai/kling-video/v2.1-pro/image-to-video",
    whisper: "fal-ai/whisper",
  },
} as const;

export const Defaults = {
  ad: {
    durationSec: 20,
    width: 1080,
    height: 1920,
    fps: 30,
  },
  actor: {
    variantCount: 15,
  },
  identity: {
    maxCosineDistance: 0.35,
    minPairwiseSimilarity: 0.65,
  },
  lipsync: {
    minConfidence: 0.85,
    maxDriftMs: 40,
  },
  audio: {
    voicePeakDb: -3,
    musicBedDb: -18,
  },
  hookTiming: {
    maxFirstWordSec: 1.5,
  },
} as const;
