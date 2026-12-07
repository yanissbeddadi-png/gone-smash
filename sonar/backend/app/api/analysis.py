"""Rapport musical : tempo, grille rythmique, mesure, structure, tonalité (moteur `sonar-musical`).

Lecture seule. Un recalcul ajoute une analyse et n'écrase jamais les précédentes : `/audio/{id}/analysis`
renvoie la plus récente, `/audio/{id}/analyses` tout l'historique.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import ColumnElement, select
from sqlalchemy.orm import Session

from ..analysis.schemas import (
    METER_UNAVAILABLE,
    STRUCTURE_NOT_COMPUTED,
    BeatsOut,
    KeyOut,
    MusicalAnalysisOut,
    MusicalAnalysisSummary,
    StructureOut,
    TempoResult,
)
from ..config import get_settings
from ..db import get_db
from ..errors import ApiError
from ..models import MusicalAnalysis, Project
from .audio import get_audio_or_404
from .jobs import get_job_or_404

router = APIRouter(prefix="/api/v1", tags=["analysis"])

NOT_FOUND = ("ANALYSIS_NOT_FOUND", "Aucune analyse musicale disponible.")


def _latest(session: Session, *where: ColumnElement[bool]) -> MusicalAnalysis:
    row = session.scalars(
        select(MusicalAnalysis).where(*where).order_by(MusicalAnalysis.created_at.desc()).limit(1)
    ).first()
    if row is None:
        raise ApiError(404, *NOT_FOUND)
    return row


def get_analysis_or_404(session: Session, analysis_id: uuid.UUID) -> MusicalAnalysis:
    row = session.get(MusicalAnalysis, analysis_id)
    if row is None:
        raise ApiError(404, *NOT_FOUND)
    project = session.get(Project, row.project_id)
    if project is None or project.workspace_id != get_settings().workspace_id:
        raise ApiError(404, *NOT_FOUND)
    return row


def analysis_out(row: MusicalAnalysis) -> MusicalAnalysisOut:
    return MusicalAnalysisOut.model_validate(row)


@router.get(
    "/jobs/{job_id}/analysis",
    response_model=MusicalAnalysisOut,
    summary="Rapport musical produit par un job",
)
def job_analysis(job_id: uuid.UUID, session: Session = Depends(get_db)) -> MusicalAnalysisOut:
    job = get_job_or_404(session, job_id)
    return analysis_out(_latest(session, MusicalAnalysis.job_id == job.id))


@router.get(
    "/audio/{audio_id}/analysis",
    response_model=MusicalAnalysisOut,
    summary="Dernier rapport musical d'un fichier audio",
)
def audio_analysis(audio_id: uuid.UUID, session: Session = Depends(get_db)) -> MusicalAnalysisOut:
    asset = get_audio_or_404(session, audio_id)
    return analysis_out(_latest(session, MusicalAnalysis.audio_asset_id == asset.id))


@router.get(
    "/audio/{audio_id}/analyses",
    response_model=list[MusicalAnalysisSummary],
    summary="Historique des analyses musicales d'un fichier (plus récente en premier)",
)
def audio_analyses(audio_id: uuid.UUID, session: Session = Depends(get_db)) -> list[MusicalAnalysisSummary]:
    asset = get_audio_or_404(session, audio_id)
    rows = session.scalars(
        select(MusicalAnalysis)
        .where(MusicalAnalysis.audio_asset_id == asset.id)
        .order_by(MusicalAnalysis.created_at.desc())
    ).all()
    return [MusicalAnalysisSummary.model_validate(r) for r in rows]


@router.get("/analyses/{analysis_id}", response_model=MusicalAnalysisOut, summary="Rapport musical complet")
def get_analysis(analysis_id: uuid.UUID, session: Session = Depends(get_db)) -> MusicalAnalysisOut:
    return analysis_out(get_analysis_or_404(session, analysis_id))


@router.get("/analyses/{analysis_id}/beats", response_model=BeatsOut, summary="Grille rythmique (temps en secondes)")
def get_beats(analysis_id: uuid.UUID, session: Session = Depends(get_db)) -> BeatsOut:
    row = get_analysis_or_404(session, analysis_id)
    tempo = TempoResult.model_validate(row.tempo)
    return BeatsOut.model_validate(
        {
            "analysisId": row.id,
            "status": row.beats.get("status", "failed"),
            "bpm": tempo.bpm,
            "stability": tempo.stability,
            "beats": row.beats,
        }
    )


@router.get("/analyses/{analysis_id}/key", response_model=KeyOut, summary="Tonalité, alternatives et chroma")
def get_key(analysis_id: uuid.UUID, session: Session = Depends(get_db)) -> KeyOut:
    row = get_analysis_or_404(session, analysis_id)
    return KeyOut.model_validate({"analysisId": row.id, "status": row.key.get("status", "failed"), "key": row.key})


@router.get(
    "/analyses/{analysis_id}/structure",
    response_model=StructureOut,
    summary="Mesure (premiers temps, signature), phrases, énergie par mesure et sections",
)
def get_structure(analysis_id: uuid.UUID, session: Session = Depends(get_db)) -> StructureOut:
    row = get_analysis_or_404(session, analysis_id)
    extra = row.extra or {}
    return StructureOut.model_validate(
        {
            "analysisId": row.id,
            "meter": extra.get("meter") or METER_UNAVAILABLE,
            "structure": extra.get("structure") or STRUCTURE_NOT_COMPUTED,
        }
    )
