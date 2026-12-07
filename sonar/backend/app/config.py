"""Configuration — lue exclusivement depuis l'environnement (préfixe SONAR_) ou un fichier .env.

Aucune valeur secrète par défaut n'est destinée à la production : les identifiants par défaut
ne servent qu'à l'environnement local Docker Compose (voir infra/.env.example).
"""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SONAR_", env_file=".env", extra="ignore")

    env: str = "development"
    version: str = "0.2.0"
    log_level: str = "INFO"
    log_json: bool = True

    database_url: str = "postgresql+psycopg://sonar:sonar@localhost:5432/sonar"
    redis_url: str = "redis://localhost:6379/0"

    # Stockage objet compatible S3 (MinIO en local).
    s3_endpoint_url: str | None = "http://localhost:9000"
    s3_access_key: str = "sonar"
    s3_secret_key: str = "sonar-dev-secret"
    s3_region: str = "us-east-1"
    s3_bucket: str = "sonar-audio"
    s3_create_bucket: bool = True

    # Limites d'import.
    max_upload_mb: int = Field(default=200, ge=1, le=2048)
    min_duration_seconds: float = Field(default=5.0, ge=0)
    max_duration_seconds: float = Field(default=20 * 60, gt=0)

    # Origines autorisées pour CORS (séparées par des virgules dans l'environnement).
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    # En attendant l'authentification : un espace de travail local unique.
    workspace_id: str = "local"

    ffprobe_path: str = "ffprobe"
    ffmpeg_path: str = "ffmpeg"
    temp_dir: str | None = None
    ffmpeg_timeout_seconds: int = 600

    # Pipeline.
    job_auto_retries: int = Field(default=2, ge=0, le=5)
    job_stale_after_seconds: int = 900
    analysis_sample_rate: int = 22050
    # Budget du moteur musical (descripteurs) : au-delà, analyse « failed » (ANALYSIS_TIMEOUT), job conservé.
    musical_analysis_timeout_seconds: int = Field(default=300, gt=0)

    # SSE.
    sse_poll_interval: float = 0.5
    sse_heartbeat_seconds: float = 15.0

    # Protection basique contre les abus (par IP, en mémoire, par processus API).
    rate_limit_per_minute: int = Field(default=300, ge=1)

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, v: object) -> object:
        if isinstance(v, str):
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()
