"""Santé, projets, import audio, métadonnées, lecture, suppression."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api import health as health_module
from app.storage import ObjectNotFound, get_storage

from .conftest import make_project, upload


def test_health(client: TestClient) -> None:
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert r.headers["x-request-id"]


def test_readiness_ok_and_degraded(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(health_module, "_redis", lambda: None)
    r = client.get("/health/ready")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "ready"
    assert set(body["checks"]) == {"database", "redis", "storage", "ffmpeg"}

    def down() -> None:
        raise ConnectionError("redis down")

    monkeypatch.setattr(health_module, "_redis", down)
    r = client.get("/health/ready")
    assert r.status_code == 503
    assert r.json()["status"] == "degraded"
    assert r.json()["checks"]["redis"]["ok"] is False


def test_create_list_get_project(client: TestClient) -> None:
    p = make_project(client, "  Mon   morceau ")
    assert p["name"] == "Mon morceau"
    assert p["audio"] == [] and p["latestJob"] is None
    assert len(p["id"]) == 36
    r = client.get("/api/v1/projects")
    assert r.json()["total"] == 1
    assert client.get(f"/api/v1/projects/{p['id']}").json()["id"] == p["id"]


def test_project_validation_and_404(client: TestClient) -> None:
    r = client.post("/api/v1/projects", json={"name": "   "})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    r = client.get("/api/v1/projects/00000000-0000-4000-8000-000000000000")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "PROJECT_NOT_FOUND"
    assert client.get("/api/v1/projects/pas-un-uuid").status_code == 422


@pytest.mark.parametrize(
    ("name", "ext", "codec", "channels"),
    [("tone.wav", "wav", "pcm_s16le", 2), ("tone.mp3", "mp3", "mp3", 2), ("tone.flac", "flac", "flac", 1)],
)
def test_upload_valid_formats(
    client: TestClient, audio_dir: Path, name: str, ext: str, codec: str, channels: int
) -> None:
    p = make_project(client)
    r = upload(client, p["id"], audio_dir / name, mime="text/plain")  # le MIME du client est ignoré
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["fileExtension"] == ext
    assert a["codec"] == codec
    assert a["channels"] == channels
    assert a["sampleRate"] == 44100
    assert 5.9 < a["duration"] < 6.2
    assert a["contentType"].startswith("audio/")
    assert a["streamUrl"].endswith(f"/api/v1/audio/{a['id']}/stream")
    # stocké réellement, sous une clé générée côté serveur
    info = get_storage().head(f"projects/{p['id']}/audio/{a['id']}.{ext}")
    assert info.size == a["fileSize"] == (audio_dir / name).stat().st_size
    if ext == "mp3":
        assert a["tags"]["title"] == "Test tone"
        assert a["bitrate"] > 100_000


def test_get_audio_metadata(client: TestClient, audio_dir: Path) -> None:
    p = make_project(client)
    a = upload(client, p["id"], audio_dir / "tone.wav").json()
    r = client.get(f"/api/v1/audio/{a['id']}")
    assert r.status_code == 200
    assert r.json()["bitsPerSample"] == 16
    proj = client.get(f"/api/v1/projects/{p['id']}").json()
    assert [x["id"] for x in proj["audio"]] == [a["id"]]


def test_reject_unsupported_format(client: TestClient, audio_dir: Path) -> None:
    p = make_project(client)
    r = upload(client, p["id"], audio_dir / "tone.ogg")
    assert r.status_code == 415
    assert r.json()["error"]["code"] == "UNSUPPORTED_FORMAT"
    # même contenu Ogg déguisé en .mp3 : la signature binaire est vérifiée
    r = upload(client, p["id"], audio_dir / "tone.ogg", filename="tone.mp3")
    assert r.status_code == 415
    assert r.json()["error"]["code"] == "UNSUPPORTED_FORMAT"


@pytest.mark.parametrize(
    ("name", "status", "code"),
    [
        ("notes.wav", 415, "UNSUPPORTED_FORMAT"),
        ("renamed.mp3", 415, "FORMAT_MISMATCH"),
        ("broken.wav", 422, "INVALID_AUDIO"),
        ("short.wav", 422, "DURATION_OUT_OF_RANGE"),
    ],
)
def test_reject_invalid_files(client: TestClient, audio_dir: Path, name: str, status: int, code: str) -> None:
    p = make_project(client)
    r = upload(client, p["id"], audio_dir / name)
    assert r.status_code == status, r.text
    assert r.json()["error"]["code"] == code
    assert client.get(f"/api/v1/projects/{p['id']}").json()["audio"] == []


def test_reject_empty_and_oversized(client: TestClient, audio_dir: Path, settings, tmp_path: Path) -> None:  # type: ignore[no-untyped-def]
    p = make_project(client)
    empty = tmp_path / "vide.wav"
    empty.write_bytes(b"")
    assert upload(client, p["id"], empty).json()["error"]["code"] == "EMPTY_FILE"
    settings.max_upload_mb = 1
    big = tmp_path / "big.wav"
    big.write_bytes((audio_dir / "tone.wav").read_bytes() * 2)  # ~2 Mo
    r = upload(client, p["id"], big)
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_body_limit_middleware_rejects_before_parsing(audio_dir: Path, settings, dispatched) -> None:  # type: ignore[no-untyped-def]
    from app.main import create_app

    settings.max_upload_mb = 1
    with TestClient(create_app()) as c:
        p = make_project(c)
        payload = b"0" * (3 * 1024 * 1024)
        r = c.post(f"/api/v1/projects/{p['id']}/audio", files={"file": ("x.wav", payload, "audio/wav")})
        assert r.status_code == 413
        assert r.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_malicious_filename_is_sanitized(client: TestClient, audio_dir: Path) -> None:
    p = make_project(client)
    r = upload(client, p["id"], audio_dir / "tone.wav", filename="../../etc/<script>pass\x00wd.wav")
    assert r.status_code == 201, r.text
    name = r.json()["originalFilename"]
    assert "/" not in name and "<" not in name and "\x00" not in name
    assert name.endswith(".wav")


def test_stream_full_and_range(client: TestClient, audio_dir: Path) -> None:
    p = make_project(client)
    a = upload(client, p["id"], audio_dir / "tone.wav").json()
    raw = (audio_dir / "tone.wav").read_bytes()
    r = client.get(f"/api/v1/audio/{a['id']}/stream")
    assert r.status_code == 200
    assert r.content == raw
    assert r.headers["accept-ranges"] == "bytes"
    r = client.get(f"/api/v1/audio/{a['id']}/stream", headers={"Range": "bytes=100-199"})
    assert r.status_code == 206
    assert r.content == raw[100:200]
    assert r.headers["content-range"] == f"bytes 100-199/{len(raw)}"
    r = client.get(f"/api/v1/audio/{a['id']}/stream", headers={"Range": "bytes=-10"})
    assert r.content == raw[-10:]
    assert client.get(f"/api/v1/audio/{a['id']}/stream", headers={"Range": f"bytes={len(raw) + 5}-"}).status_code == 416


def test_delete_audio_and_project(client: TestClient, audio_dir: Path) -> None:
    p = make_project(client)
    a = upload(client, p["id"], audio_dir / "tone.wav").json()
    key = f"projects/{p['id']}/audio/{a['id']}.wav"
    assert client.delete(f"/api/v1/audio/{a['id']}").status_code == 204
    with pytest.raises(ObjectNotFound):
        get_storage().head(key)
    assert client.get(f"/api/v1/audio/{a['id']}").status_code == 404

    a2 = upload(client, p["id"], audio_dir / "tone.flac").json()
    assert client.delete(f"/api/v1/projects/{p['id']}").status_code == 204
    with pytest.raises(ObjectNotFound):
        get_storage().head(f"projects/{p['id']}/audio/{a2['id']}.flac")
    assert client.get(f"/api/v1/projects/{p['id']}").status_code == 404


def test_cors_allows_frontend_origin_only(client: TestClient) -> None:
    ok = client.options(
        "/api/v1/projects", headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST"}
    )
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
    bad = client.options(
        "/api/v1/projects", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"}
    )
    assert "access-control-allow-origin" not in bad.headers


def test_internal_error_is_json_with_cors_headers(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Une erreur inattendue doit rester lisible par le navigateur (en-têtes CORS) et au format de l'API."""
    from app.api import projects as projects_api

    def boom(*_: object, **__: object) -> None:
        raise PermissionError("disque en lecture seule")

    monkeypatch.setattr(projects_api, "import_audio", boom)
    p = make_project(client)
    r = client.post(
        f"/api/v1/projects/{p['id']}/audio",
        files={"file": ("a.wav", b"RIFF0000WAVE", "audio/wav")},
        headers={"Origin": "http://localhost:3000"},
    )
    assert r.status_code == 500
    assert r.headers.get("access-control-allow-origin") == "http://localhost:3000"
    body = r.json()["error"]
    assert body["code"] == "INTERNAL" and "disque" not in body["message"]  # pas de fuite de détail interne
    assert body["requestId"]


def test_rate_limit(settings, dispatched) -> None:  # type: ignore[no-untyped-def]
    from app.main import create_app

    settings.rate_limit_per_minute = 2
    with TestClient(create_app()) as c:
        assert c.post("/api/v1/projects", json={"name": "a"}).status_code == 201
        assert c.post("/api/v1/projects", json={"name": "b"}).status_code == 201
        r = c.post("/api/v1/projects", json={"name": "c"})
        assert r.status_code == 429
        assert r.json()["error"]["code"] == "RATE_LIMITED"
        assert c.get("/api/v1/projects").status_code == 200  # lectures non limitées
