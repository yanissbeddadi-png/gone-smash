"""Worker Celery (broker Redis). Lancement : `celery -A app.worker worker -l info`.

Le worker partage les modèles et la configuration de l'API (même paquet) : un dossier séparé
n'apporterait qu'une duplication. Il tourne dans un conteneur distinct (même image).
"""

from __future__ import annotations

import logging

from celery import Celery
from celery.signals import after_setup_logger, worker_process_init

from .config import get_settings
from .log_config import configure_logging

settings = get_settings()

celery_app = Celery("sonar", broker=settings.redis_url)
celery_app.conf.update(
    task_default_queue="sonar.processing",
    task_ignore_result=True,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    worker_hijack_root_logger=False,
    broker_connection_retry_on_startup=True,
    broker_connection_timeout=3,
    task_publish_retry=True,
    task_publish_retry_policy={"max_retries": 2, "interval_start": 0, "interval_step": 0.5, "interval_max": 1},
    task_time_limit=settings.ffmpeg_timeout_seconds * 4,
    task_soft_time_limit=settings.ffmpeg_timeout_seconds * 4 - 30,
)

log = logging.getLogger("sonar.worker")


@after_setup_logger.connect  # type: ignore[misc]
def _setup_logging(**_: object) -> None:
    configure_logging(settings.log_level, settings.log_json)


@worker_process_init.connect  # type: ignore[misc]
def _reset_engine(**_: object) -> None:
    # Chaque processus fils ouvre ses propres connexions (pas de partage de pool après fork).
    from .db import get_engine

    get_engine().dispose(close=False)


@celery_app.task(name="sonar.process_job", bind=True)  # type: ignore[misc]
def process_job(self: object, job_id: str) -> str:
    from .jobs import dispatch
    from .pipeline.runner import run_job

    outcome = run_job(job_id)
    if outcome.requeue_in is not None:
        dispatch(job_id, outcome.requeue_in)
    return outcome.status
