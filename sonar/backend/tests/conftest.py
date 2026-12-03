"""Fixtures de test.

- Base : SQLite en mémoire par défaut ; PostgreSQL si SONAR_TEST_DATABASE_URL est défini (schéma créé
  via les migrations Alembic dans ce cas, ce qui les teste aussi).
- Stockage : S3 émulé par moto (même client boto3 que MinIO).
- File : le dispatcher Celery est remplacé par un collecteur ; les tests exécutent `run_job` eux-mêmes.
- Fichiers audio : générés par ffmpeg (sinusoïdes réelles), jamais des fichiers factices pour les cas valides.
"""

from __future__ import annotations

import os
import subprocess
from collections.abc import Iterator
from pathlib import Path

import pytest

TEST_DB = os.environ.get("SONAR_TEST_DATABASE_URL", "sqlite+pysqlite:///:memory:")
os.environ.update(
    {
        "SONAR_DATABASE_URL": TEST_DB,
        "SONAR_S3_ENDPOINT_URL": "",
        "SONAR_S3_ACCESS_KEY": "test",
        "SONAR_S3_SECRET_KEY": "test",
        "SONAR_S3_BUCKET": "sonar-test",
        "SONAR_REDIS_URL": os.environ.get("SONAR_TEST_REDIS_URL", "redis://localhost:6390/0"),
        "SONAR_MIN_DURATION_SECONDS": "2",
        "SONAR_RATE_LIMIT_PER_MINUTE": "10000",
        "SONAR_LOG_JSON": "false",
        "SONAR_LOG_LEVEL": "WARNING",
        "AWS_DEFAULT_REGION": "us-east-1",
    }
)

from fastapi.testclient import TestClient  # noqa: E402
from moto import mock_aws  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import jobs as jobs_module  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.db import Base, get_engine  # noqa: E402
from app.storage import get_storage  # noqa: E402


def _ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


@pytest.fixture(scope="session")
def audio_dir(tmp_path_factory: pytest.TempPathFactory) -> Path:
    d = tmp_path_factory.mktemp("audio")
    sine = "aevalsrc=0.5*sin(2*PI*440*t):s=44100:d=6"
    _ffmpeg("-f", "lavfi", "-i", sine, "-ac", "2", "-c:a", "pcm_s16le", str(d / "tone.wav"))
    _ffmpeg(
        "-f",
        "lavfi",
        "-i",
        sine,
        "-ac",
        "2",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "128k",
        "-metadata",
        "title=Test tone",
        "-metadata",
        "artist=SONAR",
        str(d / "tone.mp3"),
    )
    _ffmpeg("-f", "lavfi", "-i", sine, "-ac", "1", "-c:a", "flac", str(d / "tone.flac"))
    _ffmpeg("-f", "lavfi", "-i", sine, "-ac", "2", "-c:a", "libvorbis", str(d / "tone.ogg"))
    _ffmpeg("-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-c:a", "pcm_s16le", str(d / "short.wav"))
    (d / "renamed.mp3").write_bytes((d / "tone.wav").read_bytes())
    (d / "notes.wav").write_bytes(b"Ceci n'est pas un fichier audio.\n" * 100)
    # En-tête RIFF/WAVE valide mais contenu incohérent : passe la signature, échoue à ffprobe.
    (d / "broken.wav").write_bytes(b"RIFF\x24\x00\x00\x00WAVEjunk" + os.urandom(4096))
    return d


@pytest.fixture(scope="session", autouse=True)
def _aws() -> Iterator[None]:
    with mock_aws():
        get_storage.cache_clear()
        get_storage().ensure_bucket()
        yield


@pytest.fixture(scope="session", autouse=True)
def _schema() -> Iterator[None]:
    engine = get_engine()
    if engine.dialect.name == "postgresql":
        from alembic.config import Config

        from alembic import command

        with engine.begin() as c:
            c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        cfg.attributes["database_url"] = TEST_DB
        command.upgrade(cfg, "head")
    else:
        Base.metadata.create_all(engine)
    yield


@pytest.fixture(autouse=True)
def _clean() -> Iterator[None]:
    yield
    engine = get_engine()
    with engine.begin() as c:
        for table in ("musical_analyses", "processing_events", "processing_jobs", "audio_assets", "projects"):
            c.execute(text(f"DELETE FROM {table}"))
    get_storage().delete_prefix("projects/")


@pytest.fixture
def dispatched(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    calls: list[str] = []

    def fake(job_id: str, countdown: float = 0.0) -> str:
        calls.append(job_id)
        return f"task-{len(calls)}"

    jobs_module.set_dispatcher(fake)
    yield calls
    jobs_module.set_dispatcher(None)


@pytest.fixture
def client(dispatched: list[str]) -> Iterator[TestClient]:
    from app.main import create_app

    with TestClient(create_app()) as c:
        yield c


@pytest.fixture
def settings():  # type: ignore[no-untyped-def]
    s = get_settings()
    snapshot = s.model_dump()
    yield s
    for k, v in snapshot.items():
        setattr(s, k, v)


def make_project(client: TestClient, name: str = "Projet test") -> dict:  # type: ignore[type-arg]
    r = client.post("/api/v1/projects", json={"name": name})
    assert r.status_code == 201, r.text
    return r.json()  # type: ignore[no-any-return]


def upload(
    client: TestClient, project_id: str, path: Path, filename: str | None = None, mime: str = "application/octet-stream"
):  # type: ignore[no-untyped-def]
    with open(path, "rb") as f:
        return client.post(f"/api/v1/projects/{project_id}/audio", files={"file": (filename or path.name, f, mime)})
