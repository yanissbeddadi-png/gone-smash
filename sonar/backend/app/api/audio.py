from __future__ import annotations

import re
import uuid
from collections.abc import Iterator

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..errors import ApiError
from ..jobs import cancel_active_jobs
from ..models import AudioAsset, ProcessingJob, Project
from ..schemas import AudioAssetOut
from ..storage import ObjectNotFound, StorageError, get_storage
from .projects import audio_out

router = APIRouter(prefix="/api/v1/audio", tags=["audio"])

_RANGE = re.compile(r"^bytes=(\d*)-(\d*)$")


def get_audio_or_404(session: Session, audio_id: uuid.UUID) -> AudioAsset:
    a = session.get(AudioAsset, audio_id)
    if a is None:
        raise ApiError(404, "AUDIO_NOT_FOUND", "Fichier audio introuvable.")
    project = session.get(Project, a.project_id)
    if project is None or project.workspace_id != get_settings().workspace_id:
        raise ApiError(404, "AUDIO_NOT_FOUND", "Fichier audio introuvable.")
    return a


@router.get("/{audio_id}", response_model=AudioAssetOut, summary="Métadonnées techniques d'un fichier audio")
def get_audio(audio_id: uuid.UUID, request: Request, session: Session = Depends(get_db)) -> AudioAssetOut:
    return audio_out(request, get_audio_or_404(session, audio_id))


def _parse_range(header: str | None, size: int) -> tuple[int, int] | None:
    if not header:
        return None
    m = _RANGE.match(header.strip())
    if not m or (not m.group(1) and not m.group(2)):
        raise ApiError(416, "RANGE_NOT_SATISFIABLE", "En-tête Range invalide.", {"size": size})
    if m.group(1):
        start = int(m.group(1))
        end = int(m.group(2)) if m.group(2) else size - 1
    else:  # suffixe : derniers N octets
        n = int(m.group(2))
        start, end = max(0, size - n), size - 1
    end = min(end, size - 1)
    if start > end or start >= size:
        raise ApiError(416, "RANGE_NOT_SATISFIABLE", "Plage demandée hors du fichier.", {"size": size})
    return start, end


@router.get(
    "/{audio_id}/stream",
    name="stream_audio",
    summary="Lecture du fichier (proxy du stockage, compatible Range)",
    response_class=StreamingResponse,
)
def stream_audio(
    audio_id: uuid.UUID,
    range_header: str | None = Header(default=None, alias="Range"),
    session: Session = Depends(get_db),
) -> Response:
    a = get_audio_or_404(session, audio_id)
    session.close()  # la connexion n'est pas gardée pendant le streaming
    rng = _parse_range(range_header, a.file_size)
    try:
        obj = get_storage().open_range(a.storage_key, rng[0] if rng else None, rng[1] if rng else None)
    except ObjectNotFound as e:
        raise ApiError(404, "AUDIO_MISSING", "Le fichier est absent du stockage.") from e
    except StorageError as e:
        raise ApiError(503, "STORAGE_UNAVAILABLE", "Le stockage audio est indisponible.") from e

    def body() -> Iterator[bytes]:
        try:
            yield from obj.body
        finally:
            obj.close()  # type: ignore[operator]

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(obj.content_length),
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
    }
    if rng:
        headers["Content-Range"] = f"bytes {rng[0]}-{rng[1]}/{a.file_size}"
    return StreamingResponse(body(), status_code=206 if rng else 200, media_type=a.content_type, headers=headers)


@router.delete("/{audio_id}", status_code=204, summary="Supprimer un fichier audio (stockage + base)")
def delete_audio(audio_id: uuid.UUID, session: Session = Depends(get_db)) -> Response:
    a = get_audio_or_404(session, audio_id)
    cancel_active_jobs(session, audio_id=a.id)
    job_ids = session.scalars(select(ProcessingJob.id).where(ProcessingJob.audio_asset_id == a.id)).all()
    storage = get_storage()
    try:
        for jid in job_ids:
            storage.delete_prefix(f"projects/{a.project_id}/derived/{jid}/")
        storage.delete(a.storage_key)
    except StorageError as e:
        raise ApiError(
            503, "STORAGE_UNAVAILABLE", "Le stockage est indisponible : le fichier n'a pas été supprimé."
        ) from e
    session.delete(a)
    session.commit()
    return Response(status_code=204)
