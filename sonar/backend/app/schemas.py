"""Schémas de l'API (JSON en camelCase, dates ISO 8601 UTC, durées en secondes)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


# --- Health ---------------------------------------------------------------


class HealthOut(ApiModel):
    status: Literal["ok"]
    service: str
    version: str


class CheckOut(ApiModel):
    ok: bool
    detail: str | None = None
    latency_ms: float | None = None


class ReadyOut(ApiModel):
    status: Literal["ready", "degraded"]
    checks: dict[str, CheckOut]


# --- Audio ----------------------------------------------------------------


class AudioAssetOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    original_filename: str
    content_type: str
    file_extension: str
    file_size: int
    duration: float | None
    sample_rate: int | None
    channels: int | None
    bitrate: int | None
    codec: str | None
    bits_per_sample: int | None
    sha256: str | None
    tags: dict[str, Any] | None
    created_at: datetime
    stream_url: str


# --- Jobs -----------------------------------------------------------------


class JobStepOut(ApiModel):
    id: str
    label: str
    description: str
    status: Literal["pending", "running", "completed", "failed", "skipped"]
    progress: float
    started_at: str | None = None
    finished_at: str | None = None
    message: str | None = None


class JobErrorOut(ApiModel):
    code: str
    message: str
    recoverable: bool
    step_id: str | None = None


class JobOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    audio_asset_id: uuid.UUID
    status: Literal["pending", "queued", "processing", "completed", "failed", "cancelled"]
    progress: float
    current_step: str | None
    error: JobErrorOut | None
    attempt: int
    steps: list[JobStepOut]
    result: dict[str, Any] | None
    created_at: datetime
    started_at: datetime | None
    completed_at: datetime | None
    updated_at: datetime
    last_event_seq: int | None = None


class JobCreateIn(ApiModel):
    audio_id: uuid.UUID | None = None


class EventOut(ApiModel):
    seq: int
    id: uuid.UUID
    job_id: uuid.UUID
    type: str
    message: str | None
    progress: float | None
    payload: dict[str, Any]
    created_at: datetime


class EventPage(ApiModel):
    items: list[EventOut]
    next_after: int | None
    job_status: str


# --- Projects -------------------------------------------------------------


class ProjectCreateIn(ApiModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Le nom ne peut pas être vide.")
        return v


class ProjectOut(ApiModel):
    id: uuid.UUID
    name: str
    description: str | None
    created_at: datetime
    updated_at: datetime
    audio: list[AudioAssetOut]
    latest_job: JobOut | None


class ProjectPage(ApiModel):
    items: list[ProjectOut]
    total: int
    limit: int
    offset: int
