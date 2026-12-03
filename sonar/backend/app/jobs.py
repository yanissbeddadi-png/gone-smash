"""Cycle de vie des jobs côté API : création, file d'attente, relance, annulation, événements.

Les événements persistés (ProcessingEvent) ont la même forme que les `JobEvent` du frontend
(src/types/project.ts) : `{type, ...payload}`. Ils sont la base du flux SSE et de la reprise.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .errors import ApiError
from .models import ACTIVE_STATUSES, AudioAsset, JobStatus, ProcessingEvent, ProcessingJob, Project
from .pipeline.steps import initial_steps
from .schemas import JobErrorOut, JobOut

log = logging.getLogger("sonar.jobs")


def iso_now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


# --- File d'attente (remplaçable en test) -----------------------------------

Dispatcher = Callable[[str, float], str | None]


def _celery_dispatch(job_id: str, countdown: float = 0.0) -> str | None:
    from .worker import process_job  # import tardif : l'API n'a pas besoin de Celery au chargement

    result = process_job.apply_async(args=[job_id], countdown=countdown or None)
    return str(result.id)


_dispatcher: Dispatcher = _celery_dispatch


def set_dispatcher(fn: Dispatcher | None) -> None:
    global _dispatcher
    _dispatcher = fn or _celery_dispatch


def dispatch(job_id: str, countdown: float = 0.0) -> str | None:
    return _dispatcher(job_id, countdown)


# --- Événements ------------------------------------------------------------


def record_event(
    session: Session,
    job_id: uuid.UUID,
    event_type: str,
    payload: dict[str, Any] | None = None,
    message: str | None = None,
    progress: float | None = None,
) -> ProcessingEvent:
    ev = ProcessingEvent(
        job_id=job_id, event_type=event_type, payload=payload or {}, message=message, progress=progress
    )
    session.add(ev)
    return ev


def last_event_seq(session: Session, job_id: uuid.UUID) -> int | None:
    return session.scalar(select(func.max(ProcessingEvent.seq)).where(ProcessingEvent.job_id == job_id))


# --- Sérialisation ---------------------------------------------------------


def job_out(job: ProcessingJob, last_seq: int | None = None) -> JobOut:
    error = None
    if job.error_code:
        error = JobErrorOut(
            code=job.error_code,
            message=job.error_message or "",
            recoverable=bool(job.error_recoverable),
            step_id=job.current_step,
        )
    return JobOut(
        id=job.id,
        project_id=job.project_id,
        audio_asset_id=job.audio_asset_id,
        status=job.status,
        progress=job.progress,
        current_step=job.current_step,
        error=error,
        attempt=job.attempt,
        steps=job.steps,
        result=job.result,
        created_at=job.created_at,
        started_at=job.started_at,
        completed_at=job.completed_at,
        updated_at=job.updated_at,
        last_event_seq=last_seq,
    )


# --- Opérations -------------------------------------------------------------


def _enqueue(session: Session, job: ProcessingJob) -> None:
    """Passe le job en file puis publie la tâche.

    Le statut `queued` est validé AVANT la publication : un worker rapide peut recevoir la tâche
    immédiatement et ne réclame que des jobs `queued` (sinon il l'ignorerait et le job resterait bloqué).
    En cas d'échec du broker, le job est marqué en échec (récupérable via /retry).
    """
    job.status = JobStatus.queued.value
    record_event(session, job.id, "job_queued", {"at": iso_now()}, "Job placé en file d'attente.")
    session.commit()
    try:
        task_id = dispatch(str(job.id), 0.0)
    except Exception as e:
        log.warning("enqueue_failed", extra={"job_id": str(job.id), "error": str(e)})
        message = "La file de traitement (Redis/Celery) est indisponible. Réessayez plus tard."
        res = session.execute(
            update(ProcessingJob)
            .where(ProcessingJob.id == job.id, ProcessingJob.status == JobStatus.queued.value)
            .values(
                status=JobStatus.failed.value,
                error_code="QUEUE_UNAVAILABLE",
                error_message=message,
                error_recoverable=True,
                completed_at=datetime.now(UTC),
            )
        )
        if res.rowcount:  # type: ignore[attr-defined]
            error = {"stageId": None, "code": "QUEUE_UNAVAILABLE", "message": message, "recoverable": True}
            record_event(session, job.id, "job_failed", {"at": iso_now(), "error": error}, message)
        session.commit()
        raise ApiError(503, "QUEUE_UNAVAILABLE", message, {"jobId": str(job.id)}) from e
    session.execute(update(ProcessingJob).where(ProcessingJob.id == job.id).values(celery_task_id=task_id))
    session.commit()
    session.refresh(job)


def create_job(session: Session, project: Project, audio_id: uuid.UUID | None) -> ProcessingJob:
    if audio_id is not None:
        audio = session.get(AudioAsset, audio_id)
        if audio is None or audio.project_id != project.id:
            raise ApiError(404, "AUDIO_NOT_FOUND", "Fichier audio introuvable dans ce projet.")
    else:
        audio = session.scalars(
            select(AudioAsset)
            .where(AudioAsset.project_id == project.id)
            .order_by(AudioAsset.created_at.desc())
            .limit(1)
        ).first()
        if audio is None:
            raise ApiError(409, "NO_AUDIO", "Ce projet ne contient aucun fichier audio : importez-en un d'abord.")

    active = session.scalars(
        select(ProcessingJob).where(
            ProcessingJob.audio_asset_id == audio.id, ProcessingJob.status.in_([s.value for s in ACTIVE_STATUSES])
        )
    ).first()
    if active is not None:
        raise ApiError(
            409, "JOB_ALREADY_RUNNING", "Un traitement est déjà en cours pour ce fichier.", {"jobId": str(active.id)}
        )

    job = ProcessingJob(
        project_id=project.id,
        audio_asset_id=audio.id,
        status=JobStatus.pending.value,
        progress=0.0,
        steps=initial_steps(),
    )
    session.add(job)
    try:
        session.flush()
    except IntegrityError as e:  # course entre deux requêtes simultanées
        session.rollback()
        raise ApiError(409, "JOB_ALREADY_RUNNING", "Un traitement est déjà en cours pour ce fichier.") from e
    record_event(session, job.id, "job_created", {"at": iso_now(), "audioId": str(audio.id)}, "Job créé.")
    session.commit()
    _enqueue(session, job)
    return job


def retry_job(session: Session, job: ProcessingJob) -> ProcessingJob:
    if job.status not in (JobStatus.failed.value, JobStatus.cancelled.value):
        raise ApiError(
            409, "JOB_NOT_RETRYABLE", f"Seul un job en échec ou annulé peut être relancé (statut : {job.status})."
        )
    other = session.scalars(
        select(ProcessingJob).where(
            ProcessingJob.audio_asset_id == job.audio_asset_id,
            ProcessingJob.id != job.id,
            ProcessingJob.status.in_([s.value for s in ACTIVE_STATUSES]),
        )
    ).first()
    if other is not None:
        raise ApiError(
            409, "JOB_ALREADY_RUNNING", "Un autre traitement est en cours pour ce fichier.", {"jobId": str(other.id)}
        )
    job.status = JobStatus.pending.value
    job.progress = 0.0
    job.current_step = None
    job.error_code = job.error_message = None
    job.error_recoverable = None
    job.started_at = job.completed_at = None
    job.result = None
    job.attempt += 1
    job.auto_retries = 0
    job.steps = initial_steps()
    record_event(
        session, job.id, "job_retried", {"at": iso_now(), "attempt": job.attempt}, f"Relance (tentative {job.attempt})."
    )
    session.commit()
    _enqueue(session, job)
    return job


def cancel_job(session: Session, job: ProcessingJob) -> ProcessingJob:
    if job.status not in [s.value for s in ACTIVE_STATUSES]:
        raise ApiError(409, "JOB_NOT_CANCELLABLE", f"Ce job est déjà terminé (statut : {job.status}).")
    res = session.execute(
        update(ProcessingJob)
        .where(ProcessingJob.id == job.id, ProcessingJob.status.in_([s.value for s in ACTIVE_STATUSES]))
        .values(status=JobStatus.cancelled.value, completed_at=datetime.now(UTC))
    )
    if res.rowcount == 0:  # type: ignore[attr-defined]
        session.rollback()
        session.refresh(job)
        raise ApiError(409, "JOB_NOT_CANCELLABLE", f"Ce job vient de se terminer (statut : {job.status}).")
    record_event(session, job.id, "job_cancelled", {"at": iso_now()}, "Job annulé.")
    session.commit()
    if job.celery_task_id:
        try:
            from .worker import celery_app

            celery_app.control.revoke(job.celery_task_id)  # le worker vérifie aussi le statut entre les étapes
        except Exception:  # pragma: no cover - meilleur effort
            log.warning("revoke_failed", extra={"job_id": str(job.id)})
    session.refresh(job)
    return job


def cancel_active_jobs(
    session: Session, *, project_id: uuid.UUID | None = None, audio_id: uuid.UUID | None = None
) -> None:
    q = select(ProcessingJob).where(ProcessingJob.status.in_([s.value for s in ACTIVE_STATUSES]))
    if project_id is not None:
        q = q.where(ProcessingJob.project_id == project_id)
    if audio_id is not None:
        q = q.where(ProcessingJob.audio_asset_id == audio_id)
    for job in session.scalars(q).all():
        cancel_job(session, job)
