"""Jobs : création, file, exécution du pipeline, progression, échec, relance, annulation, événements, SSE."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.pipeline import runner
from app.pipeline.runner import run_job
from app.storage import StorageError, get_storage

from .conftest import make_project, upload

STEP_IDS = [
    "ingest",
    "probe",
    "measure",
    "loudness",
    "prepare",
    "musical_features",
    "tempo_detection",
    "beat_grid",
    "meter_detection",
    "structure_analysis",
    "key_detection",
    "persist_analysis",
]


def setup_job(
    client: TestClient, audio_dir: Path, name: str = "tone.wav"
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    p = make_project(client)
    a = upload(client, p["id"], audio_dir / name).json()
    r = client.post(f"/api/v1/projects/{p['id']}/jobs", json={})
    assert r.status_code == 202, r.text
    return p, a, r.json()


def events(client: TestClient, job_id: str) -> list[dict[str, Any]]:
    return client.get(f"/api/v1/jobs/{job_id}/events").json()["items"]  # type: ignore[no-any-return]


def test_create_job_is_queued_immediately(client: TestClient, audio_dir: Path, dispatched: list[str]) -> None:
    _, a, job = setup_job(client, audio_dir)
    assert job["status"] == "queued"
    assert job["progress"] == 0
    assert job["audioAssetId"] == a["id"]
    assert [s["id"] for s in job["steps"]] == STEP_IDS
    assert all(s["status"] == "pending" for s in job["steps"])
    assert dispatched == [job["id"]]
    assert [e["type"] for e in events(client, job["id"])] == ["job_created", "job_queued"]


def test_create_job_errors(client: TestClient, audio_dir: Path) -> None:
    p = make_project(client)
    r = client.post(f"/api/v1/projects/{p['id']}/jobs", json={})
    assert r.status_code == 409 and r.json()["error"]["code"] == "NO_AUDIO"
    r = client.post(f"/api/v1/projects/{p['id']}/jobs", json={"audioId": "00000000-0000-4000-8000-000000000000"})
    assert r.status_code == 404 and r.json()["error"]["code"] == "AUDIO_NOT_FOUND"
    upload(client, p["id"], audio_dir / "tone.wav")
    first = client.post(f"/api/v1/projects/{p['id']}/jobs", json={}).json()
    dup = client.post(f"/api/v1/projects/{p['id']}/jobs", json={})
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "JOB_ALREADY_RUNNING"
    assert dup.json()["error"]["details"]["jobId"] == first["id"]


def test_queue_unavailable_marks_job_failed(client: TestClient, audio_dir: Path) -> None:
    from app import jobs as jobs_module

    def broken(job_id: str, countdown: float = 0.0) -> str:
        raise ConnectionError("redis down")

    p = make_project(client)
    upload(client, p["id"], audio_dir / "tone.wav")
    jobs_module.set_dispatcher(broken)
    r = client.post(f"/api/v1/projects/{p['id']}/jobs", json={})
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "QUEUE_UNAVAILABLE"
    job = client.get(f"/api/v1/jobs/{r.json()['error']['details']['jobId']}").json()
    assert job["status"] == "failed" and job["error"]["recoverable"] is True


def test_worker_receiving_task_immediately_can_claim_job(client: TestClient, audio_dir: Path) -> None:
    """Régression : la tâche peut être exécutée avant le retour de POST /jobs. Le job doit déjà être
    `queued` (validé en base) au moment de la publication, sinon le worker l'ignore et il reste bloqué."""
    from app import jobs as jobs_module

    p = make_project(client)
    upload(client, p["id"], audio_dir / "tone.wav")
    outcomes: list[str] = []

    def eager(job_id: str, countdown: float) -> str:
        outcomes.append(run_job(job_id).status)  # exécution synchrone, comme un worker très rapide
        return "eager-task"

    jobs_module.set_dispatcher(eager)
    r = client.post(f"/api/v1/projects/{p['id']}/jobs", json={})
    assert r.status_code == 202
    assert outcomes == ["completed"]
    state = client.get(f"/api/v1/jobs/{r.json()['id']}").json()
    assert state["status"] == "completed"
    types = [e["type"] for e in client.get(f"/api/v1/jobs/{r.json()['id']}/events").json()["items"]]
    assert types.index("job_queued") < types.index("job_started") < types.index("job_completed")


@pytest.mark.parametrize("name", ["tone.wav", "tone.mp3", "tone.flac"])
def test_pipeline_completes_with_real_measurements(client: TestClient, audio_dir: Path, name: str) -> None:
    _, a, job = setup_job(client, audio_dir, name)
    assert run_job(job["id"]).status == "completed"
    state = client.get(f"/api/v1/jobs/{job['id']}").json()
    assert state["status"] == "completed"
    assert state["progress"] == 1
    assert state["startedAt"] and state["completedAt"]
    assert all(s["status"] == "completed" for s in state["steps"])
    res = state["result"]
    m = res["measurements"]
    # sinusoïde d'amplitude 0,5 : crête −6 dBFS, RMS −9 dBFS, facteur de crête 3 dB.
    # Les versions stéréo sont dupliquées par ffmpeg avec la loi de panoramique −3 dB (vérifié par volumedetect).
    offset = 0.0 if name == "tone.flac" else -3.0
    tol = 0.7 if name == "tone.mp3" else 0.2  # MP3 avec perte : écart confirmé par ffmpeg volumedetect
    assert abs(m["peakDbfs"] - (-6.0 + offset)) <= tol
    assert abs(m["rmsDbfs"] - (-9.0 + offset)) <= tol
    assert 2.5 < m["crestDb"] < 3.5
    assert m["clippedRatio"] == 0
    assert len(m["peaks"]) > 100 and max(m["peaks"]) == 1.0
    assert len(m["energyCurve"]) > 5
    if name == "tone.flac":
        assert m["stereoCorrelation"] is None
    else:
        assert m["stereoCorrelation"] == 1.0
    assert res["loudness"]["integratedLufs"] is not None and res["loudness"]["truePeakDbtp"] is not None
    assert res["probe"]["sampleRate"] == 44100
    assert len(res["sha256"]) == 64
    prepared = res["prepared"]["analysisAudio"]
    assert get_storage().head(prepared["storageKey"]).size == prepared["size"]
    assert all(e["status"] == "not_available" for e in res["prepared"]["futureEngines"])
    # aucune donnée musicale inventée : une sinusoïde pure n'a ni tempo ni tonalité
    assert set(res) == {"sha256", "probe", "measurements", "loudness", "prepared", "engine", "analysis"}
    assert res["engine"]["kind"] == "technical+musical"
    summary = res["analysis"]
    assert summary["status"] == "unavailable"
    assert summary["tempo"]["status"] == "unavailable" and summary["tempo"]["bpm"] is None
    assert summary["key"]["status"] == "unavailable" and summary["key"]["tonic"] is None
    flat = json.dumps(res).lower()
    assert '"genre"' not in flat and '"tonality"' not in flat and '"mood"' not in flat
    # empreinte enregistrée sur le fichier
    assert client.get(f"/api/v1/audio/{a['id']}").json()["sha256"] == res["sha256"]


def test_progress_events_are_ordered_and_consistent(client: TestClient, audio_dir: Path) -> None:
    _, _, job = setup_job(client, audio_dir)
    run_job(job["id"])
    evs = events(client, job["id"])
    types = [e["type"] for e in evs]
    assert types[:3] == ["job_created", "job_queued", "job_started"]
    assert types[-1] == "job_completed"
    seqs = [e["seq"] for e in evs]
    assert seqs == sorted(seqs) and len(set(seqs)) == len(seqs)
    started = [e["payload"]["stageId"] for e in evs if e["type"] == "stage_started"]
    completed = [e["payload"]["stageId"] for e in evs if e["type"] == "stage_completed"]
    assert started == completed == STEP_IDS
    progress = [e["payload"]["progress"] for e in evs if e["type"] == "stage_progress"]
    assert progress and all(0 <= x <= 1 for x in progress)
    assert any(e["type"] == "measurements" for e in evs)
    insights = [e["payload"]["insight"] for e in evs if e["type"] == "insight"]
    assert {i["label"] for i in insights} >= {"Durée", "Crête", "RMS", "Loudness intégrée"}
    assert all(i["origin"] == "backend" for i in insights)
    # pagination / reprise
    after = client.get(f"/api/v1/jobs/{job['id']}/events", params={"after": seqs[2]}).json()["items"]
    assert after[0]["seq"] == seqs[3]


def test_job_is_not_processed_twice(client: TestClient, audio_dir: Path) -> None:
    _, _, job = setup_job(client, audio_dir)
    assert run_job(job["id"]).status == "completed"
    assert run_job(job["id"]).status == "skipped"  # livraison en double : ignorée
    assert sum(e["type"] == "job_started" for e in events(client, job["id"])) == 1


def test_failure_then_retry(client: TestClient, audio_dir: Path, dispatched: list[str]) -> None:
    p, a, job = setup_job(client, audio_dir)
    key = f"projects/{p['id']}/audio/{a['id']}.wav"
    get_storage().delete(key)
    assert run_job(job["id"]).status == "failed"
    state = client.get(f"/api/v1/jobs/{job['id']}").json()
    assert state["status"] == "failed"
    assert state["error"]["code"] == "AUDIO_MISSING"
    assert state["error"]["stepId"] == "ingest"
    assert state["steps"][0]["status"] == "failed"
    evs = events(client, job["id"])
    assert [e["type"] for e in evs][-2:] == ["stage_failed", "job_failed"]
    assert evs[-1]["payload"]["error"]["code"] == "AUDIO_MISSING"

    # un job en échec ne peut pas être annulé ; un job actif ne peut pas être relancé
    assert client.post(f"/api/v1/jobs/{job['id']}/cancel").status_code == 409

    with open(audio_dir / "tone.wav", "rb") as f:
        get_storage().put_file(key, f, "audio/wav")
    r = client.post(f"/api/v1/jobs/{job['id']}/retry")
    assert r.status_code == 202, r.text
    retried = r.json()
    assert retried["status"] == "queued" and retried["attempt"] == 2 and retried["error"] is None
    assert client.post(f"/api/v1/jobs/{job['id']}/retry").status_code == 409
    assert dispatched[-1] == job["id"]
    assert run_job(job["id"]).status == "completed"
    assert client.get(f"/api/v1/jobs/{job['id']}").json()["status"] == "completed"
    assert "job_retried" in [e["type"] for e in events(client, job["id"])]


def test_transient_storage_error_is_retried_then_fails(
    client: TestClient, audio_dir: Path, monkeypatch: pytest.MonkeyPatch, settings
) -> None:  # type: ignore[no-untyped-def]
    settings.job_auto_retries = 1
    _, _, job = setup_job(client, audio_dir)
    storage = get_storage()

    def unavailable(key: str) -> None:
        raise StorageError("connection refused")

    monkeypatch.setattr(storage, "head", unavailable)
    out = run_job(job["id"])
    assert out.status == "requeued" and out.requeue_in == 5
    assert client.get(f"/api/v1/jobs/{job['id']}").json()["status"] == "queued"
    assert run_job(job["id"]).status == "failed"
    state = client.get(f"/api/v1/jobs/{job['id']}").json()
    assert state["error"]["code"] == "STORAGE_UNAVAILABLE" and state["error"]["recoverable"] is True
    assert "job_requeued" in [e["type"] for e in events(client, job["id"])]


def test_cancel_queued_job(client: TestClient, audio_dir: Path) -> None:
    _, _, job = setup_job(client, audio_dir)
    r = client.post(f"/api/v1/jobs/{job['id']}/cancel")
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert run_job(job["id"]).status == "skipped"
    assert client.post(f"/api/v1/jobs/{job['id']}/retry").json()["status"] == "queued"


def test_cancel_during_processing(client: TestClient, audio_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _, _, job = setup_job(client, audio_dir)
    original = runner.STEP_FUNCS["probe"]

    def probe_then_cancel(ctx, report):  # type: ignore[no-untyped-def]
        out = original(ctx, report)
        assert client.post(f"/api/v1/jobs/{job['id']}/cancel").status_code == 200
        return out

    monkeypatch.setitem(runner.STEP_FUNCS, "probe", probe_then_cancel)
    assert run_job(job["id"]).status == "cancelled"
    state = client.get(f"/api/v1/jobs/{job['id']}").json()
    assert state["status"] == "cancelled"
    assert state["steps"][2]["status"] == "pending"  # « measure » n'a pas démarré
    assert [e["type"] for e in events(client, job["id"])][-1] == "job_cancelled"


def _parse_sse(text: str) -> list[dict[str, Any]]:
    out = []
    for block in text.strip().split("\n\n"):
        msg: dict[str, Any] = {}
        for line in block.splitlines():
            if line.startswith(":"):
                continue
            k, _, v = line.partition(": ")
            msg[k] = v
        if "event" in msg:
            msg["data"] = json.loads(msg["data"])
            out.append(msg)
    return out


def test_sse_stream_snapshot_events_end_and_resume(client: TestClient, audio_dir: Path) -> None:
    _, _, job = setup_job(client, audio_dir)
    run_job(job["id"])
    with client.stream("GET", f"/api/v1/jobs/{job['id']}/stream") as r:
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("text/event-stream")
        msgs = _parse_sse(r.read().decode())
    assert msgs[0]["event"] == "snapshot" and msgs[0]["data"]["status"] == "completed"
    assert msgs[-1]["event"] == "end"
    names = [m["event"] for m in msgs[1:-1]]
    assert names[0] == "job_created" and names[-1] == "job_completed"
    assert all(m["data"]["type"] == m["event"] for m in msgs[1:-1])
    ids = [int(m["id"]) for m in msgs[1:-1]]
    # reprise après une coupure : seuls les événements postérieurs à Last-Event-ID sont renvoyés
    with client.stream("GET", f"/api/v1/jobs/{job['id']}/stream", headers={"Last-Event-ID": str(ids[-3])}) as r:
        resumed = _parse_sse(r.read().decode())
    assert [int(m["id"]) for m in resumed[1:-1]] == ids[-2:]
    assert client.get("/api/v1/jobs/00000000-0000-4000-8000-000000000000/stream").status_code == 404


def test_project_exposes_latest_job_and_delete_cancels(client: TestClient, audio_dir: Path) -> None:
    p, _, job = setup_job(client, audio_dir)
    proj = client.get(f"/api/v1/projects/{p['id']}").json()
    assert proj["latestJob"]["id"] == job["id"]
    assert client.delete(f"/api/v1/projects/{p['id']}").status_code == 204
    assert client.get(f"/api/v1/jobs/{job['id']}").status_code == 404
    assert run_job(job["id"]).status == "skipped"
