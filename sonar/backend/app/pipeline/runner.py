"""Exécution d'un job par le worker.

Garanties :
- réclamation atomique (`queued` → `processing`) : une tâche livrée deux fois ne traite qu'une fois ;
- toute écriture du worker est conditionnée à `status = 'processing'` : une annulation (API) est
  respectée à la prochaine mise à jour de progression ou entre deux étapes ;
- fichiers temporaires supprimés dans tous les cas ;
- erreurs transitoires (stockage) relancées automatiquement (`job_auto_retries`), les autres
  marquent le job en échec avec un code explicite ; une relance manuelle reste possible.
"""

from __future__ import annotations

import hashlib
import logging
import os
import shutil
import tempfile
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import or_, select, update

from .. import audio as audiolib
from ..config import get_settings
from ..db import session_scope
from ..jobs import iso_now, record_event
from ..models import AudioAsset, JobStatus, ProcessingJob
from ..storage import ObjectNotFound, StorageError, get_storage
from .steps import FUTURE_ENGINES, STEPS, overall_progress

log = logging.getLogger("sonar.pipeline")


class JobCancelled(Exception):
    """Le job n'est plus en cours (annulé, relancé ailleurs ou supprimé)."""


class StepFailure(Exception):
    def __init__(self, code: str, message: str, *, recoverable: bool = True, transient: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.recoverable = recoverable
        self.transient = transient


@dataclass
class Outcome:
    status: str
    requeue_in: float | None = None


@dataclass
class Context:
    job_id: uuid.UUID
    workdir: str
    storage_key: str = ""
    expected_size: int = 0
    source_path: str = ""
    duration: float | None = None
    channels: int | None = None
    sample_rate: int | None = None
    result: dict[str, Any] = field(default_factory=dict)
    steps: list[dict[str, Any]] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Écritures conditionnées au statut « processing »
# ---------------------------------------------------------------------------


def _write(
    ctx: Context, values: dict[str, Any], events: list[tuple[str, dict[str, Any], str | None, float | None]]
) -> None:
    with session_scope() as s:
        res = s.execute(
            update(ProcessingJob)
            .where(ProcessingJob.id == ctx.job_id, ProcessingJob.status == JobStatus.processing.value)
            .values(**values, updated_at=datetime.now(UTC))
        )
        if res.rowcount == 0:  # type: ignore[attr-defined]
            raise JobCancelled()
        for etype, payload, message, progress in events:
            record_event(s, ctx.job_id, etype, payload, message, progress)


def _step(ctx: Context, step_id: str) -> dict[str, Any]:
    return next(s for s in ctx.steps if s["id"] == step_id)


class StepReporter:
    """Progression d'une étape : persistée au plus toutes les secondes ou par paliers de 10 %."""

    def __init__(self, ctx: Context, step_id: str) -> None:
        self.ctx = ctx
        self.step_id = step_id
        self.last_saved = 0.0
        self.last_time = time.monotonic()

    def __call__(self, progress: float) -> None:
        p = max(0.0, min(1.0, progress))
        now = time.monotonic()
        if p - self.last_saved < 0.1 and now - self.last_time < 1.0:
            return
        self.last_saved, self.last_time = p, now
        st = _step(self.ctx, self.step_id)
        st["progress"] = round(p, 3)
        _write(
            self.ctx,
            {"steps": [dict(x) for x in self.ctx.steps], "progress": overall_progress(self.ctx.steps)},
            [
                (
                    "stage_progress",
                    {"stageId": self.step_id, "progress": round(p, 3)},
                    None,
                    overall_progress(self.ctx.steps),
                )
            ],
        )

    def check(self) -> None:
        """Vérifie l'annulation sans écrire (appelé dans les boucles de décodage)."""
        now = time.monotonic()
        if now - self.last_time < 1.0:
            return
        self.last_time = now
        with session_scope() as s:
            status = s.scalar(select(ProcessingJob.status).where(ProcessingJob.id == self.ctx.job_id))
        if status != JobStatus.processing.value:
            raise JobCancelled()


def _insight(
    ctx: Context, step_id: str, label: str, value: str
) -> tuple[str, dict[str, Any], str | None, float | None]:
    return (
        "insight",
        {
            "insight": {
                "id": f"{step_id}-{label}",
                "at": iso_now(),
                "stageId": step_id,
                "label": label,
                "value": value,
                "origin": "backend",
            }
        },
        None,
        None,
    )


# ---------------------------------------------------------------------------
# Étapes
# ---------------------------------------------------------------------------


def _fmt_time(seconds: float) -> str:
    m, s = divmod(round(seconds), 60)
    return f"{m}:{s:02d}"


def step_ingest(ctx: Context, report: StepReporter) -> list[Any]:
    storage = get_storage()
    try:
        info = storage.head(ctx.storage_key)
    except ObjectNotFound as e:
        raise StepFailure("AUDIO_MISSING", "Le fichier audio est absent du stockage.", recoverable=False) from e
    if info.size != ctx.expected_size:
        raise StepFailure(
            "SIZE_MISMATCH", "La taille du fichier stocké ne correspond pas à l'import.", recoverable=False
        )
    ctx.source_path = os.path.join(ctx.workdir, "source")
    digest = hashlib.sha256()
    with open(ctx.source_path, "wb") as f:
        for copied in storage.download_to(ctx.storage_key, f):
            report(copied / max(1, info.size))
    with open(ctx.source_path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(chunk)
    sha = digest.hexdigest()
    ctx.result["sha256"] = sha
    with session_scope() as s:
        s.execute(update(AudioAsset).where(AudioAsset.storage_key == ctx.storage_key).values(sha256=sha))
    return [_insight(ctx, "ingest", "Fichier", f"{info.size / 1048576:.1f} Mo · SHA-256 {sha[:12]}…".replace(".", ","))]


def step_probe(ctx: Context, report: StepReporter) -> list[Any]:
    s = get_settings()
    report(0.2)
    try:
        r = audiolib.probe(ctx.source_path, s.ffprobe_path)
    except audiolib.AudioError as e:
        raise StepFailure(e.code, e.message, recoverable=False) from e
    ctx.duration, ctx.channels, ctx.sample_rate = r.duration, r.channels, r.sample_rate
    ctx.result["probe"] = r.as_dict()
    with session_scope() as sess:
        sess.execute(
            update(AudioAsset)
            .where(AudioAsset.storage_key == ctx.storage_key)
            .values(
                duration=r.duration,
                sample_rate=r.sample_rate,
                channels=r.channels,
                bitrate=r.bitrate,
                codec=r.codec,
                bits_per_sample=r.bits_per_sample,
            )
        )
    out = [
        _insight(ctx, "probe", "Durée", _fmt_time(r.duration or 0)),
        _insight(ctx, "probe", "Format", f"{(r.codec or '?').upper()} · {r.sample_rate} Hz · {r.channels} canal(aux)"),
    ]
    if r.bitrate:
        out.append(_insight(ctx, "probe", "Débit", f"{round(r.bitrate / 1000)} kb/s"))
    return out


def step_measure(ctx: Context, report: StepReporter) -> list[Any]:
    s = get_settings()
    try:
        m = audiolib.measure_signal(
            ctx.source_path,
            ctx.duration,
            ctx.channels,
            ctx.sample_rate,
            on_progress=report,
            should_stop=report.check,
            ffmpeg=s.ffmpeg_path,
            timeout=s.ffmpeg_timeout_seconds,
        )
    except audiolib.AudioError as e:
        raise StepFailure(e.code, e.message, recoverable=False) from e
    ctx.result["measurements"] = m
    return [
        ("measurements", {"measurements": {"origin": "backend", **m}}, "Mesures du signal calculées.", None),
        _insight(ctx, "measure", "Crête", f"{m['peakDbfs']:.1f} dBFS".replace(".", ",")),
        _insight(ctx, "measure", "RMS", f"{m['rmsDbfs']:.1f} dBFS".replace(".", ",")),
    ]


def step_loudness(ctx: Context, report: StepReporter) -> list[Any]:
    s = get_settings()
    try:
        loud = audiolib.measure_loudness(ctx.source_path, ctx.duration, report, s.ffmpeg_path, s.ffmpeg_timeout_seconds)
    except audiolib.AudioError as e:
        raise StepFailure(e.code, e.message, recoverable=False) from e
    ctx.result["loudness"] = loud
    out = []
    if loud["integratedLufs"] is not None:
        out.append(
            _insight(ctx, "loudness", "Loudness intégrée", f"{loud['integratedLufs']:.1f} LUFS".replace(".", ","))
        )
    if loud["truePeakDbtp"] is not None:
        out.append(_insight(ctx, "loudness", "True peak", f"{loud['truePeakDbtp']:.1f} dBTP".replace(".", ",")))
    return out


def step_prepare(ctx: Context, report: StepReporter) -> list[Any]:
    s = get_settings()
    out_path = os.path.join(ctx.workdir, "analysis.wav")
    try:
        audiolib.render_analysis_wav(
            ctx.source_path,
            out_path,
            s.analysis_sample_rate,
            ctx.duration,
            lambda p: report(p * 0.8),
            s.ffmpeg_path,
            s.ffmpeg_timeout_seconds,
        )
    except audiolib.AudioError as e:
        raise StepFailure(e.code, e.message, recoverable=False) from e
    key = (
        ctx.storage_key.rsplit("/", 1)[0].replace("/audio", "/derived")
        + f"/{ctx.job_id}/analysis-{s.analysis_sample_rate}-mono.wav"
    )
    with open(out_path, "rb") as f:
        get_storage().put_file(key, f, "audio/wav")
    report(1.0)
    ctx.result["prepared"] = {
        "analysisAudio": {
            "storageKey": key,
            "sampleRate": s.analysis_sample_rate,
            "channels": 1,
            "size": os.path.getsize(out_path),
        },
        "futureEngines": [{**e, "status": "not_available"} for e in FUTURE_ENGINES],
        "note": "Aucune analyse musicale n'a été effectuée : seules des mesures techniques sont disponibles.",
    }
    return []


STEP_FUNCS: dict[str, Callable[[Context, StepReporter], list[Any]]] = {
    "ingest": step_ingest,
    "probe": step_probe,
    "measure": step_measure,
    "loudness": step_loudness,
    "prepare": step_prepare,
}
assert set(STEP_FUNCS) == {s.id for s in STEPS}


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------


def _claim(job_id: uuid.UUID) -> Context | None:
    stale = datetime.now(UTC) - timedelta(seconds=get_settings().job_stale_after_seconds)
    with session_scope() as s:
        res = s.execute(
            update(ProcessingJob)
            .where(
                ProcessingJob.id == job_id,
                or_(
                    ProcessingJob.status == JobStatus.queued.value,
                    # Worker mort en plein traitement : le job redevient réclamable après un délai.
                    (ProcessingJob.status == JobStatus.processing.value) & (ProcessingJob.updated_at < stale),
                ),
            )
            .values(status=JobStatus.processing.value, started_at=datetime.now(UTC), updated_at=datetime.now(UTC))
        )
        if res.rowcount == 0:  # type: ignore[attr-defined]
            return None
        job = s.get(ProcessingJob, job_id)
        assert job is not None
        asset = s.get(AudioAsset, job.audio_asset_id)
        if asset is None:
            return None
        steps = [{**st, "status": "pending", "progress": 0.0} for st in job.steps]
        for st in steps:
            st.pop("startedAt", None)
            st.pop("finishedAt", None)
            st.pop("message", None)
        record_event(s, job_id, "job_started", {"at": iso_now(), "attempt": job.attempt}, "Traitement démarré.", 0.0)
        return Context(
            job_id=job_id, workdir="", storage_key=asset.storage_key, expected_size=asset.file_size, steps=steps
        )


def _fail(ctx: Context, step_id: str | None, err: StepFailure) -> None:
    if step_id:
        st = _step(ctx, step_id)
        st.update(status="failed", finishedAt=iso_now(), message=err.message)
    error = {"stageId": step_id, "code": err.code, "message": err.message, "recoverable": err.recoverable}
    events: list[tuple[str, dict[str, Any], str | None, float | None]] = []
    if step_id:
        events.append(("stage_failed", {"stageId": step_id, "at": iso_now(), "error": error}, err.message, None))
    events.append(("job_failed", {"at": iso_now(), "error": error}, err.message, None))
    _write(
        ctx,
        {
            "status": JobStatus.failed.value,
            "steps": [dict(x) for x in ctx.steps],
            "error_code": err.code,
            "error_message": err.message,
            "error_recoverable": err.recoverable,
            "completed_at": datetime.now(UTC),
        },
        events,
    )


def _requeue(ctx: Context, err: StepFailure, attempt: int) -> float:
    delay = float(5 * 2 ** (attempt - 1))
    with session_scope() as s:
        res = s.execute(
            update(ProcessingJob)
            .where(ProcessingJob.id == ctx.job_id, ProcessingJob.status == JobStatus.processing.value)
            .values(
                status=JobStatus.queued.value,
                auto_retries=attempt,
                progress=0.0,
                current_step=None,
                steps=[{**st, "status": "pending", "progress": 0.0} for st in ctx.steps],
                updated_at=datetime.now(UTC),
            )
        )
        if res.rowcount == 0:  # type: ignore[attr-defined]
            raise JobCancelled()
        record_event(
            s,
            ctx.job_id,
            "job_requeued",
            {"at": iso_now(), "reason": err.message, "autoRetry": attempt, "delaySeconds": delay},
            f"Erreur transitoire, nouvelle tentative dans {delay:.0f} s.",
        )
    return delay


def run_job(job_id: str | uuid.UUID) -> Outcome:
    jid = uuid.UUID(str(job_id))
    ctx = _claim(jid)
    if ctx is None:
        log.info("job_not_claimed", extra={"job_id": str(jid)})
        return Outcome("skipped")
    settings = get_settings()
    ctx.workdir = tempfile.mkdtemp(prefix=f"sonar-{jid}-", dir=audiolib.temp_dir(settings.temp_dir))
    log.info("job_started", extra={"job_id": str(jid)})
    current: str | None = None
    t0 = time.monotonic()
    try:
        for definition in STEPS:
            current = definition.id
            st = _step(ctx, current)
            st.update(status="running", progress=0.0, startedAt=iso_now())
            _write(
                ctx,
                {
                    "current_step": current,
                    "steps": [dict(x) for x in ctx.steps],
                    "progress": overall_progress(ctx.steps),
                },
                [("stage_started", {"stageId": current, "at": st["startedAt"]}, definition.label, None)],
            )
            extra = STEP_FUNCS[current](ctx, StepReporter(ctx, current))
            st.update(status="completed", progress=1.0, finishedAt=iso_now())
            _write(
                ctx,
                {"steps": [dict(x) for x in ctx.steps], "progress": overall_progress(ctx.steps)},
                [
                    *extra,
                    (
                        "stage_completed",
                        {"stageId": current, "at": st["finishedAt"]},
                        None,
                        overall_progress(ctx.steps),
                    ),
                ],
            )
        ctx.result["engine"] = {"name": "sonar-technical-pipeline", "version": settings.version, "kind": "technical"}
        _write(
            ctx,
            {
                "status": JobStatus.completed.value,
                "progress": 1.0,
                "current_step": None,
                "result": ctx.result,
                "completed_at": datetime.now(UTC),
            },
            [("job_completed", {"at": iso_now()}, "Traitement technique terminé.", 1.0)],
        )
        log.info("job_completed", extra={"job_id": str(jid), "seconds": round(time.monotonic() - t0, 2)})
        return Outcome("completed")
    except JobCancelled:
        log.info("job_cancelled", extra={"job_id": str(jid), "step": current})
        return Outcome("cancelled")
    except StorageError as e:
        failure = StepFailure("STORAGE_UNAVAILABLE", "Stockage audio momentanément indisponible.", transient=True)
        return _handle_failure(ctx, current, failure, settings.job_auto_retries, cause=e)
    except StepFailure as e:
        return _handle_failure(ctx, current, e, settings.job_auto_retries)
    except Exception as e:
        log.exception("job_crashed", extra={"job_id": str(jid), "step": current})
        failure = StepFailure("INTERNAL_ERROR", f"Erreur interne pendant l'étape « {current} ».", recoverable=True)
        return _handle_failure(ctx, current, failure, 0, cause=e)
    finally:
        shutil.rmtree(ctx.workdir, ignore_errors=True)


def _handle_failure(
    ctx: Context, step_id: str | None, err: StepFailure, max_auto: int, cause: Exception | None = None
) -> Outcome:
    log.warning(
        "job_step_failed",
        extra={"job_id": str(ctx.job_id), "step": step_id, "code": err.code, "cause": str(cause or err)},
    )
    try:
        if err.transient:
            with session_scope() as s:
                done = s.scalar(select(ProcessingJob.auto_retries).where(ProcessingJob.id == ctx.job_id)) or 0
            if done < max_auto:
                return Outcome("requeued", requeue_in=_requeue(ctx, err, done + 1))
        _fail(ctx, step_id, err)
        return Outcome("failed")
    except JobCancelled:
        return Outcome("cancelled")
