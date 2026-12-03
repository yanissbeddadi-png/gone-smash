from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..errors import ApiError
from ..jobs import cancel_active_jobs, create_job, job_out, last_event_seq
from ..models import AudioAsset, ProcessingJob, Project
from ..schemas import AudioAssetOut, JobCreateIn, JobOut, ProjectCreateIn, ProjectOut, ProjectPage
from ..storage import StorageError, get_storage
from ..uploads import import_audio

router = APIRouter(prefix="/api/v1", tags=["projects"])


def audio_out(request: Request, a: AudioAsset) -> AudioAssetOut:
    return AudioAssetOut.model_validate(
        {
            **{c.key: getattr(a, c.key) for c in AudioAsset.__mapper__.column_attrs},
            "stream_url": str(request.url_for("stream_audio", audio_id=a.id)),
        }
    )


def project_out(request: Request, session: Session, p: Project) -> ProjectOut:
    latest = session.scalars(
        select(ProcessingJob).where(ProcessingJob.project_id == p.id).order_by(ProcessingJob.created_at.desc()).limit(1)
    ).first()
    return ProjectOut(
        id=p.id,
        name=p.name,
        description=p.description,
        created_at=p.created_at,
        updated_at=p.updated_at,
        audio=[audio_out(request, a) for a in p.audio_assets],
        latest_job=job_out(latest, last_event_seq(session, latest.id)) if latest else None,
    )


def get_project_or_404(session: Session, project_id: uuid.UUID) -> Project:
    p = session.get(Project, project_id)
    if p is None or p.workspace_id != get_settings().workspace_id:
        raise ApiError(404, "PROJECT_NOT_FOUND", "Projet introuvable.")
    return p


@router.get("/projects", response_model=ProjectPage, summary="Lister les projets de l'espace de travail")
def list_projects(
    request: Request,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: Session = Depends(get_db),
) -> ProjectPage:
    ws = get_settings().workspace_id
    total = session.scalar(select(func.count()).select_from(Project).where(Project.workspace_id == ws)) or 0
    items = session.scalars(
        select(Project)
        .where(Project.workspace_id == ws)
        .order_by(Project.created_at.desc(), Project.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return ProjectPage(items=[project_out(request, session, p) for p in items], total=total, limit=limit, offset=offset)


@router.post("/projects", response_model=ProjectOut, status_code=status.HTTP_201_CREATED, summary="Créer un projet")
def create_project(body: ProjectCreateIn, request: Request, session: Session = Depends(get_db)) -> ProjectOut:
    p = Project(workspace_id=get_settings().workspace_id, name=body.name, description=body.description)
    session.add(p)
    session.commit()
    session.refresh(p)
    return project_out(request, session, p)


@router.get("/projects/{project_id}", response_model=ProjectOut, summary="Détail d'un projet")
def get_project(project_id: uuid.UUID, request: Request, session: Session = Depends(get_db)) -> ProjectOut:
    return project_out(request, session, get_project_or_404(session, project_id))


@router.delete("/projects/{project_id}", status_code=204, summary="Supprimer un projet, ses fichiers et ses jobs")
def delete_project(project_id: uuid.UUID, session: Session = Depends(get_db)) -> Response:
    p = get_project_or_404(session, project_id)
    cancel_active_jobs(session, project_id=p.id)
    try:
        get_storage().delete_prefix(f"projects/{p.id}/")
    except StorageError as e:
        raise ApiError(503, "STORAGE_UNAVAILABLE", "Le stockage est indisponible : rien n'a été supprimé.") from e
    session.delete(p)
    session.commit()
    return Response(status_code=204)


@router.post(
    "/projects/{project_id}/audio",
    response_model=AudioAssetOut,
    status_code=status.HTTP_201_CREATED,
    summary="Importer un fichier audio (multipart, champ `file`)",
)
def upload_audio(
    project_id: uuid.UUID, request: Request, file: UploadFile = File(...), session: Session = Depends(get_db)
) -> AudioAssetOut:
    p = get_project_or_404(session, project_id)
    try:
        asset = import_audio(session, p, file.filename, file.file)
    finally:
        file.file.close()
    return audio_out(request, asset)


@router.post(
    "/projects/{project_id}/jobs",
    response_model=JobOut,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Lancer le traitement d'un fichier audio (asynchrone)",
)
def start_job(project_id: uuid.UUID, body: JobCreateIn | None = None, session: Session = Depends(get_db)) -> JobOut:
    p = get_project_or_404(session, project_id)
    job = create_job(session, p, body.audio_id if body else None)
    return job_out(job, last_event_seq(session, job.id))
