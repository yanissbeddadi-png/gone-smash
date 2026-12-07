"""Application FastAPI SONAR. Lancement : `uvicorn app.main:app --port 8000`.

Documentation OpenAPI : /docs (Swagger UI), /redoc, /openapi.json.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api import analysis, audio, health, jobs, projects, sets
from .config import get_settings
from .errors import install_error_handlers
from .log_config import configure_logging
from .middleware import BodySizeLimitMiddleware, InternalErrorMiddleware, RateLimitMiddleware, RequestContextMiddleware
from .storage import StorageError, get_storage

log = logging.getLogger("sonar.api")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    if settings.s3_create_bucket:
        try:
            get_storage().ensure_bucket()
        except StorageError as e:  # l'API démarre quand même ; /health/ready signalera le problème
            log.warning("storage_unavailable_at_startup", extra={"error": str(e)})
    log.info("api_started", extra={"env": settings.env, "version": settings.version})
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level, settings.log_json)
    app = FastAPI(
        title="SONAR API",
        version=settings.version,
        description=(
            "Backend SONAR — stockage audio, traitement technique asynchrone et suivi en direct (SSE).\n\n"
            "**Version locale de développement** : pas d'authentification, un seul espace de travail. "
            "Ne pas exposer publiquement. Aucune analyse musicale (BPM, tonalité, genre…) n'est produite à ce stade : "
            "uniquement des mesures techniques réellement calculées."
        ),
        lifespan=lifespan,
    )
    install_error_handlers(app)
    # Ordre : le dernier ajouté est le plus externe.
    app.add_middleware(InternalErrorMiddleware)
    app.add_middleware(
        BodySizeLimitMiddleware, max_bytes=settings.max_upload_bytes + 1024 * 1024, path_pattern=r"/audio$"
    )
    app.add_middleware(RateLimitMiddleware, per_minute=settings.rate_limit_per_minute)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Last-Event-ID", "Range", "X-Request-ID"],
        expose_headers=["Content-Range", "Accept-Ranges", "Content-Length", "X-Request-ID", "Retry-After"],
        max_age=600,
    )
    app.add_middleware(RequestContextMiddleware)
    app.include_router(health.router)
    app.include_router(projects.router)
    app.include_router(audio.router)
    app.include_router(jobs.router)
    app.include_router(analysis.router)
    app.include_router(sets.router)
    return app


app = create_app()
