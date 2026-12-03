"""Jobs : état (source de vérité), historique d'événements, flux SSE, relance, annulation."""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ..config import get_settings
from ..db import get_db, get_sessionmaker
from ..errors import ApiError
from ..jobs import cancel_job, job_out, last_event_seq, retry_job
from ..models import TERMINAL_STATUSES, ProcessingEvent, ProcessingJob, Project
from ..schemas import EventOut, EventPage, JobOut

router = APIRouter(prefix="/api/v1/jobs", tags=["jobs"])

TERMINAL_EVENTS = {"job_completed", "job_failed", "job_cancelled"}


def get_job_or_404(session: Session, job_id: uuid.UUID) -> ProcessingJob:
    job = session.get(ProcessingJob, job_id)
    if job is None:
        raise ApiError(404, "JOB_NOT_FOUND", "Job introuvable.")
    project = session.get(Project, job.project_id)
    if project is None or project.workspace_id != get_settings().workspace_id:
        raise ApiError(404, "JOB_NOT_FOUND", "Job introuvable.")
    return job


def event_out(e: ProcessingEvent) -> EventOut:
    return EventOut(
        seq=e.seq,
        id=e.id,
        job_id=e.job_id,
        type=e.event_type,
        message=e.message,
        progress=e.progress,
        payload=e.payload,
        created_at=e.created_at,
    )


@router.get("/{job_id}", response_model=JobOut, summary="État courant d'un job (source de vérité)")
def get_job(job_id: uuid.UUID, session: Session = Depends(get_db)) -> JobOut:
    job = get_job_or_404(session, job_id)
    return job_out(job, last_event_seq(session, job.id))


@router.get("/{job_id}/events", response_model=EventPage, summary="Historique paginé des événements")
def list_events(
    job_id: uuid.UUID,
    after: int = Query(0, ge=0, description="Séquence du dernier événement reçu (exclusif)."),
    limit: int = Query(200, ge=1, le=1000),
    session: Session = Depends(get_db),
) -> EventPage:
    job = get_job_or_404(session, job_id)
    rows = session.scalars(
        select(ProcessingEvent)
        .where(ProcessingEvent.job_id == job_id, ProcessingEvent.seq > after)
        .order_by(ProcessingEvent.seq)
        .limit(limit)
    ).all()
    next_after = rows[-1].seq if len(rows) == limit else None
    return EventPage(items=[event_out(r) for r in rows], next_after=next_after, job_status=job.status)


@router.post("/{job_id}/retry", response_model=JobOut, status_code=202, summary="Relancer un job en échec ou annulé")
def retry(job_id: uuid.UUID, session: Session = Depends(get_db)) -> JobOut:
    job = retry_job(session, get_job_or_404(session, job_id))
    return job_out(job, last_event_seq(session, job.id))


@router.post("/{job_id}/cancel", response_model=JobOut, summary="Annuler un job en attente ou en cours")
def cancel(job_id: uuid.UUID, session: Session = Depends(get_db)) -> JobOut:
    job = cancel_job(session, get_job_or_404(session, job_id))
    return job_out(job, last_event_seq(session, job.id))


# ---------------------------------------------------------------------------
# SSE
# ---------------------------------------------------------------------------


def sse_message(event: str, data: dict[str, Any], event_id: int | None = None) -> str:
    lines = []
    if event_id is not None:
        lines.append(f"id: {event_id}")
    lines.append(f"event: {event}")
    lines.append("data: " + json.dumps(data, ensure_ascii=False, default=str, separators=(",", ":")))
    return "\n".join(lines) + "\n\n"


def _load(job_id: uuid.UUID, after: int) -> tuple[dict[str, Any] | None, list[ProcessingEvent], str | None]:
    with get_sessionmaker()() as s:
        job = s.get(ProcessingJob, job_id)
        if job is None:
            return None, [], None
        rows = list(
            s.scalars(
                select(ProcessingEvent)
                .where(ProcessingEvent.job_id == job_id, ProcessingEvent.seq > after)
                .order_by(ProcessingEvent.seq)
                .limit(500)
            ).all()
        )
        snapshot = job_out(job, last_event_seq(s, job.id)).model_dump(mode="json", by_alias=True)
        return snapshot, rows, job.status


@router.get(
    "/{job_id}/stream",
    summary="Flux Server-Sent Events du job",
    description=(
        "Envoie d'abord `snapshot` (état complet), puis chaque événement persistant (`id` = séquence) "
        "postérieur à `Last-Event-ID` (ou `?after=`), des commentaires keep-alive, "
        "et `end` après un événement terminal."
    ),
    response_class=StreamingResponse,
)
async def stream(
    job_id: uuid.UUID,
    request: Request,
    after: int | None = Query(None, ge=0),
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    session: Session = Depends(get_db),
) -> StreamingResponse:
    get_job_or_404(session, job_id)
    session.close()
    settings = get_settings()
    cursor = after or 0
    if last_event_id and last_event_id.isdigit():
        cursor = max(cursor, int(last_event_id))

    async def gen() -> AsyncIterator[str]:
        nonlocal cursor
        yield "retry: 3000\n\n"
        snapshot, rows, status = await run_in_threadpool(_load, job_id, cursor)
        if snapshot is None:
            yield sse_message("error", {"code": "JOB_NOT_FOUND", "message": "Job introuvable."})
            return
        yield sse_message("snapshot", snapshot, snapshot.get("lastEventSeq"))
        if status in [s.value for s in TERMINAL_STATUSES] and not rows:
            yield sse_message("end", {"status": status})
            return
        last_beat = time.monotonic()
        while True:
            for r in rows:
                cursor = r.seq
                yield sse_message(
                    r.event_type, {"type": r.event_type, **r.payload, "seq": r.seq, "message": r.message}, r.seq
                )
            if status in [s.value for s in TERMINAL_STATUSES] and (not rows or rows[-1].event_type in TERMINAL_EVENTS):
                yield sse_message("end", {"status": status})
                return
            if await request.is_disconnected():
                return
            if time.monotonic() - last_beat >= settings.sse_heartbeat_seconds:
                last_beat = time.monotonic()
                yield ": keep-alive\n\n"
            await asyncio.sleep(settings.sse_poll_interval)
            _, rows, status = await run_in_threadpool(_load, job_id, cursor)
            if status is None:
                yield sse_message("error", {"code": "JOB_NOT_FOUND", "message": "Le job a été supprimé."})
                return

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )
