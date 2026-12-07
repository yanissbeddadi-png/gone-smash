"""Constructeur de sets DJ : faits par morceau, construction du set, export XML rekordbox.

Sans état côté serveur : le navigateur garde la liste des morceaux du set et renvoie les identifiants.
Chaque morceau est lu depuis sa **dernière** analyse musicale.
"""

from __future__ import annotations

import re
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Response
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..analysis.schemas import Model
from ..config import get_settings
from ..db import get_db
from ..errors import ApiError
from ..models import ACTIVE_STATUSES, AudioAsset, MusicalAnalysis, ProcessingJob, Project
from ..sets import builder, rekordbox

router = APIRouter(prefix="/api/v1/sets", tags=["sets"])

MAX_TRACKS = 150


class TracksIn(Model):
    audio_ids: list[uuid.UUID] = Field(min_length=1, max_length=MAX_TRACKS)


class BuildIn(TracksIn):
    shape: Literal["rise", "wave", "free"] = "rise"
    opener_id: str | None = None
    closer_id: str | None = None
    order: list[str] | None = Field(
        None, description="Ordre imposé (identifiants audio) : seules les transitions sont calculées."
    )


class ExportIn(BuildIn):
    music_folder: str = Field(min_length=1, max_length=400, description="Dossier de la musique sur le PC du DJ.")
    name: str = Field("SONAR", min_length=1, max_length=120)


def _load(session: Session, ids: list[uuid.UUID]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(faits des morceaux analysés, état de chaque identifiant demandé dans l'ordre)."""
    ws = get_settings().workspace_id
    facts: list[dict[str, Any]] = []
    states: list[dict[str, Any]] = []
    for aid in ids:
        asset = session.get(AudioAsset, aid)
        project = session.get(Project, asset.project_id) if asset else None
        if asset is None or project is None or project.workspace_id != ws:
            states.append({"id": str(aid), "analysisStatus": "missing"})
            continue
        row = session.scalars(
            select(MusicalAnalysis)
            .where(MusicalAnalysis.audio_asset_id == asset.id)
            .order_by(MusicalAnalysis.created_at.desc())
            .limit(1)
        ).first()
        if row is None:
            job = session.scalars(
                select(ProcessingJob)
                .where(ProcessingJob.audio_asset_id == asset.id)
                .order_by(ProcessingJob.created_at.desc())
                .limit(1)
            ).first()
            states.append(
                {
                    "id": str(aid),
                    "name": asset.original_filename,
                    "analysisStatus": "pending"
                    if job and job.status in {st.value for st in ACTIVE_STATUSES}
                    else "none",
                    "jobStatus": job.status if job else None,
                }
            )
            continue
        f = builder.facts_from_analysis(
            str(aid), asset.original_filename, asset.duration, row.tempo, row.beats, row.key, row.extra or {}
        )
        facts.append(f)
        states.append({**f, "analysisStatus": row.status, "engineVersion": row.engine_version})
    return facts, states


@router.post("/tracks", summary="État et faits d'analyse de chaque morceau d'un set")
def set_tracks(body: TracksIn, session: Session = Depends(get_db)) -> dict[str, Any]:
    _, states = _load(session, body.audio_ids)
    return {"items": states}


def _build(body: BuildIn, session: Session) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    facts, _ = _load(session, body.audio_ids)
    if not facts:
        raise ApiError(409, "NO_ANALYZED_TRACKS", "Aucun morceau analysé dans cette sélection.")
    options = {"shape": body.shape, "openerId": body.opener_id, "closerId": body.closer_id, "order": body.order}
    return builder.build_set(facts, options), facts


@router.post("/build", summary="Construire le set : ordre, fiches de transition, repères")
def build_set(body: BuildIn, session: Session = Depends(get_db)) -> dict[str, Any]:
    built, _ = _build(body, session)
    return built


@router.post("/rekordbox", summary="Exporter le set en XML de bibliothèque rekordbox", response_class=Response)
def export_rekordbox(body: ExportIn, session: Session = Depends(get_db)) -> Response:
    built, facts = _build(body, session)
    xml = rekordbox.to_xml(built, facts, body.music_folder, body.name)
    filename = (re.sub(r"[^A-Za-z0-9._-]+", "_", body.name).strip("_") or "set") + ".xml"
    return Response(
        xml,
        media_type="application/xml",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
