# Face sidecar (InsightFace identity gate)

A tiny FastAPI service that exposes face-embedding cosine distance for the
studio's identity quality gate. Optional — when not running, the studio
falls back to a Gemini vision-judge soft check.

## Run

```bash
cd services/face
python -m venv .venv && source .venv/Scripts/activate     # or .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8765
```

Then export `FACE_SIDECAR_URL=http://127.0.0.1:8765` (and optionally
`FACE_MAX_COSINE_DISTANCE=0.35`) in the studio's `.env`.

## Endpoints

- `GET /healthz`
- `POST /embed { "image_path": "..." }` → `{ "embedding": [...] }`
- `POST /distance { "ref_path": "...", "candidate_path": "..." }`
  → `{ "cosine_distance": 0.18, "similarity": 0.82, "passed": true, "threshold": 0.35 }`

## Notes

- First run downloads the `buffalo_l` model (~330 MB) into
  `~/.insightface/models/`.
- The Node side calls this via local file paths — the sidecar reads from
  disk, no upload needed.
