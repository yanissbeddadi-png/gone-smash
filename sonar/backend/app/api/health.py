from __future__ import annotations

import shutil
import time
from collections.abc import Callable

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from ..config import get_settings
from ..db import get_engine
from ..schemas import CheckOut, HealthOut, ReadyOut
from ..storage import get_storage

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthOut, summary="Le processus API répond")
def health() -> HealthOut:
    return HealthOut(status="ok", service="sonar-api", version=get_settings().version)


def _timed(fn: Callable[[], None]) -> CheckOut:
    t = time.perf_counter()
    try:
        fn()
    except Exception as e:
        return CheckOut(ok=False, detail=f"{type(e).__name__}: {str(e)[:200]}")
    return CheckOut(ok=True, latency_ms=round((time.perf_counter() - t) * 1000, 1))


def _db() -> None:
    with get_engine().connect() as c:
        c.execute(text("SELECT 1"))


def _redis() -> None:
    import redis

    client = redis.Redis.from_url(get_settings().redis_url, socket_connect_timeout=2, socket_timeout=2)
    try:
        client.ping()
    finally:
        client.close()  # type: ignore[no-untyped-call]


def _ffprobe() -> None:
    s = get_settings()
    for tool in (s.ffprobe_path, s.ffmpeg_path):
        if shutil.which(tool) is None:
            raise RuntimeError(f"{tool} introuvable")


@router.get(
    "/health/ready",
    response_model=ReadyOut,
    summary="Dépendances prêtes (base, Redis, stockage, ffmpeg)",
    responses={503: {"model": ReadyOut}},
)
def ready() -> JSONResponse:
    checks = {
        "database": _timed(_db),
        "redis": _timed(_redis),
        "storage": _timed(lambda: get_storage().check()),
        "ffmpeg": _timed(_ffprobe),
    }
    ok = all(c.ok for c in checks.values())
    body = ReadyOut(status="ready" if ok else "degraded", checks=checks)
    return JSONResponse(body.model_dump(by_alias=True), status_code=200 if ok else 503)
