"""
InsightFace identity-check sidecar.

Run:
    pip install -r requirements.txt
    uvicorn main:app --host 127.0.0.1 --port 8765

Set FACE_SIDECAR_URL=http://127.0.0.1:8765 in the studio's .env to enable
the hard identity gate in pipeline/quality.ts. If the sidecar is unreachable,
the pipeline falls back to the Gemini vision-judge soft check.

Endpoints
---------
POST /embed     { "image_path": "..." }           -> { "embedding": [...512 floats] }
POST /distance  { "ref_path": "...", "candidate_path": "..." }
                                                  -> { "cosine_distance": 0.18,
                                                       "similarity": 0.82,
                                                       "passed": true,
                                                       "threshold": 0.35 }
GET  /healthz                                     -> { "ok": true, "model": "buffalo_l" }
"""

import os
import io
import base64
from typing import Optional

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

try:
    import cv2  # type: ignore
    from insightface.app import FaceAnalysis  # type: ignore
    HAS_INSIGHT = True
except Exception as e:  # pragma: no cover - optional dep
    HAS_INSIGHT = False
    _IMPORT_ERR = repr(e)


THRESHOLD = float(os.environ.get("FACE_MAX_COSINE_DISTANCE", "0.35"))
MODEL_NAME = os.environ.get("INSIGHTFACE_MODEL", "buffalo_l")

app = FastAPI(title="ai-ad-studio face sidecar", version="0.1.0")

_engine: Optional["FaceAnalysis"] = None


def engine() -> "FaceAnalysis":
    global _engine
    if not HAS_INSIGHT:
        raise HTTPException(503, f"insightface not installed: {_IMPORT_ERR}")
    if _engine is None:
        _engine = FaceAnalysis(name=MODEL_NAME, providers=["CPUExecutionProvider"])
        _engine.prepare(ctx_id=0, det_size=(640, 640))
    return _engine


def _load(path_or_b64: str) -> "np.ndarray":
    if path_or_b64.startswith("data:") or len(path_or_b64) > 1024:
        b = base64.b64decode(path_or_b64.split(",", 1)[-1])
        arr = np.frombuffer(b, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    else:
        if not os.path.exists(path_or_b64):
            raise HTTPException(404, f"file not found: {path_or_b64}")
        img = cv2.imread(path_or_b64)
    if img is None:
        raise HTTPException(400, "could not decode image")
    return img


def _largest_face_embedding(img) -> "np.ndarray":
    faces = engine().get(img)
    if not faces:
        raise HTTPException(422, "no face detected")
    faces.sort(key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]), reverse=True)
    return faces[0].normed_embedding


class EmbedReq(BaseModel):
    image_path: str


class DistanceReq(BaseModel):
    ref_path: str
    candidate_path: str
    threshold: Optional[float] = None


@app.get("/healthz")
def healthz():
    return {"ok": True, "model": MODEL_NAME, "insightface": HAS_INSIGHT}


@app.post("/embed")
def embed(req: EmbedReq):
    emb = _largest_face_embedding(_load(req.image_path))
    return {"embedding": emb.astype(float).tolist()}


@app.post("/distance")
def distance(req: DistanceReq):
    a = _largest_face_embedding(_load(req.ref_path))
    b = _largest_face_embedding(_load(req.candidate_path))
    sim = float(np.dot(a, b))           # already L2-normalized
    cos_dist = max(0.0, 1.0 - sim)
    thr = req.threshold if req.threshold is not None else THRESHOLD
    return {
        "cosine_distance": cos_dist,
        "similarity": sim,
        "passed": cos_dist <= thr,
        "threshold": thr,
    }
