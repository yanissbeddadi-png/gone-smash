"""Moteur musical dans le pipeline : étapes réelles, persistance versionnée, API, isolation des échecs."""

from __future__ import annotations

import uuid
from itertools import pairwise
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.analysis.schemas import MusicalAnalysisOut
from app.pipeline import runner
from app.pipeline.runner import run_job

from . import synth
from .conftest import make_project, upload

MUSICAL_STEPS = [
    "musical_features",
    "tempo_detection",
    "beat_grid",
    "meter_detection",
    "structure_analysis",
    "key_detection",
    "persist_analysis",
]


@pytest.fixture(scope="module")
def song_wav(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Batterie à 100 BPM + cadences en La mineur, 25 s."""
    p = tmp_path_factory.mktemp("music") / "song.wav"
    synth.write_wav(str(p), synth.song(100, 9, "minor", 25)[0])
    return p


def start(client: TestClient, wav: Path) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    p = make_project(client)
    a = upload(client, p["id"], wav).json()
    r = client.post(f"/api/v1/projects/{p['id']}/jobs", json={})
    assert r.status_code == 202, r.text
    return p, a, r.json()


def events(client: TestClient, job_id: str) -> list[dict[str, Any]]:
    return client.get(f"/api/v1/jobs/{job_id}/events?limit=500").json()["items"]  # type: ignore[no-any-return]


def test_song_gets_real_tempo_beats_and_key(client: TestClient, song_wav: Path) -> None:
    _, a, job = start(client, song_wav)
    assert run_job(job["id"]).status == "completed"
    state = client.get(f"/api/v1/jobs/{job['id']}").json()
    assert all(s["status"] == "completed" for s in state["steps"])
    summary = state["result"]["analysis"]
    assert summary["status"] == "completed"
    assert abs(summary["tempo"]["bpm"] - 100) < 1
    assert (summary["key"]["tonic"], summary["key"]["mode"]) == (9, "minor")

    r = client.get(f"/api/v1/jobs/{job['id']}/analysis")
    assert r.status_code == 200, r.text
    report = r.json()
    MusicalAnalysisOut.model_validate(report)  # contrat versionné
    assert report["id"] == summary["id"] and report["jobId"] == job["id"] and report["audioAssetId"] == a["id"]
    assert report["engineName"] == "sonar-musical" and report["schemaVersion"] == 1
    assert report["tempo"]["confidence"]["level"] in ("high", "medium")
    assert report["tempo"]["stability"]["class"] == "stable"
    times = report["beats"]["times"]
    assert len(times) >= 35 and all(b > a_ for a_, b in pairwise(times))
    assert abs(report["beats"]["interval"]["median"] - 0.6) < 0.01
    assert report["key"]["key"]["tonicName"] == "A" and len(report["key"]["chroma"]) == 12
    # Depuis 1.2.0 la mesure est réellement estimée (ou refusée avec une raison mesurée).
    assert report["extra"]["meter"].get("reason") != "NOT_IMPLEMENTED"
    assert "structure" in report["extra"]
    assert summary["meter"]["status"] == report["extra"]["meter"]["status"]
    assert report["durationMs"] is not None and report["durationMs"] >= 0

    beats = client.get(f"/api/v1/analyses/{report['id']}/beats").json()
    assert beats["beats"]["times"] == times and beats["bpm"] == report["tempo"]["bpm"]
    assert beats["stability"]["class"] == "stable"
    key = client.get(f"/api/v1/analyses/{report['id']}/key").json()
    assert key["status"] == "completed" and key["key"]["key"]["mode"] == "minor"
    assert client.get(f"/api/v1/audio/{a['id']}/analysis").json()["id"] == report["id"]


def test_musical_steps_emit_real_events_and_insights(client: TestClient, song_wav: Path) -> None:
    _, _, job = start(client, song_wav)
    run_job(job["id"])
    evs = events(client, job["id"])
    started = [e["payload"]["stageId"] for e in evs if e["type"] == "stage_started"]
    completed = [e["payload"]["stageId"] for e in evs if e["type"] == "stage_completed"]
    n = len(MUSICAL_STEPS)
    assert started[-n:] == MUSICAL_STEPS and completed[-n:] == MUSICAL_STEPS
    # Progression du calcul des descripteurs : valeurs réelles, croissantes.
    feats = [
        e["payload"]["progress"]
        for e in evs
        if e["type"] == "stage_progress" and e["payload"]["stageId"] == "musical_features"
    ]
    assert feats == sorted(feats)
    insights = {
        e["payload"]["insight"]["label"]: e["payload"]["insight"]["value"] for e in evs if e["type"] == "insight"
    }
    assert insights["Tempo"].startswith("≈ 100 BPM")
    assert insights["Tonalité"].startswith("La mineur")
    assert "Temps détectés" in insights
    progress = [e["progress"] for e in evs if e["progress"] is not None]
    assert progress == sorted(progress) and progress[-1] == 1


def test_recalculation_keeps_previous_results(client: TestClient, song_wav: Path) -> None:
    p, a, job = start(client, song_wav)
    run_job(job["id"])
    r = client.post(f"/api/v1/projects/{p['id']}/jobs", json={})
    assert r.status_code == 202, r.text
    run_job(r.json()["id"])
    history = client.get(f"/api/v1/audio/{a['id']}/analyses").json()
    assert len(history) == 2
    assert history[0]["jobId"] == r.json()["id"] and history[1]["jobId"] == job["id"]
    assert client.get(f"/api/v1/audio/{a['id']}/analysis").json()["id"] == history[0]["id"]
    assert client.get(f"/api/v1/analyses/{history[1]['id']}").status_code == 200


def test_key_failure_keeps_tempo_and_job(client: TestClient, song_wav: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(_: Any) -> dict[str, Any]:
        raise ValueError("bug simulé")

    monkeypatch.setattr(runner.music, "run_key", boom)
    _, _, job = start(client, song_wav)
    assert run_job(job["id"]).status == "completed"
    report = client.get(f"/api/v1/jobs/{job['id']}/analysis").json()
    assert report["status"] == "partial"
    assert report["key"]["status"] == "failed" and report["key"]["reason"] == "ANALYSIS_ERROR"
    assert abs(report["tempo"]["bpm"] - 100) < 1
    state = client.get(f"/api/v1/jobs/{job['id']}").json()
    step = next(s for s in state["steps"] if s["id"] == "key_detection")
    assert step["status"] == "completed" and step["message"]


def test_feature_timeout_is_reported_not_fatal(client: TestClient, song_wav: Path, settings: Any) -> None:
    object.__setattr__(settings, "musical_analysis_timeout_seconds", -1)  # échéance déjà dépassée
    _, _, job = start(client, song_wav)
    assert run_job(job["id"]).status == "completed"
    state = client.get(f"/api/v1/jobs/{job['id']}").json()
    assert state["result"]["measurements"]  # mesures techniques conservées
    report = client.get(f"/api/v1/jobs/{job['id']}/analysis").json()
    assert report["status"] == "failed"
    assert {report[k]["reason"] for k in ("tempo", "beats", "key")} == {"ANALYSIS_TIMEOUT"}


def test_silence_gives_unavailable_report(client: TestClient, tmp_path: Path) -> None:
    wav = tmp_path / "silence.wav"
    synth.write_wav(str(wav), synth.silence(5))
    _, _, job = start(client, wav)
    assert run_job(job["id"]).status == "completed"
    report = client.get(f"/api/v1/jobs/{job['id']}/analysis").json()
    assert report["status"] == "unavailable"
    assert report["tempo"].get("bpm") is None and report["key"].get("key") is None


def test_cancel_during_musical_analysis(client: TestClient, song_wav: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _, a, job = start(client, song_wav)
    original = runner.STEP_FUNCS["tempo_detection"]

    def tempo_then_cancel(ctx, report):  # type: ignore[no-untyped-def]
        out = original(ctx, report)
        assert client.post(f"/api/v1/jobs/{job['id']}/cancel").status_code == 200
        return out

    monkeypatch.setitem(runner.STEP_FUNCS, "tempo_detection", tempo_then_cancel)
    assert run_job(job["id"]).status == "cancelled"
    assert client.get(f"/api/v1/jobs/{job['id']}/analysis").status_code == 404
    assert client.get(f"/api/v1/audio/{a['id']}/analyses").json() == []


def test_analysis_endpoints_404_and_cascade(client: TestClient, song_wav: Path) -> None:
    assert client.get(f"/api/v1/analyses/{uuid.uuid4()}").status_code == 404
    _, a, job = start(client, song_wav)
    assert client.get(f"/api/v1/jobs/{job['id']}/analysis").json()["error"]["code"] == "ANALYSIS_NOT_FOUND"
    run_job(job["id"])
    analysis_id = client.get(f"/api/v1/jobs/{job['id']}/analysis").json()["id"]
    assert client.delete(f"/api/v1/audio/{a['id']}").status_code == 204
    assert client.get(f"/api/v1/analyses/{analysis_id}").status_code == 404


@pytest.fixture(scope="module")
def sectioned_wav(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """4/4 à 124 BPM : intro 8, main 16, break 8, main 16 mesures (≈ 93 s)."""
    p = tmp_path_factory.mktemp("music") / "sections.wav"
    layout = [("intro", 8), ("main", 16), ("break", 8), ("main", 16)]
    synth.write_wav(str(p), synth.sectioned_track(124, layout)[0])
    return p


def test_meter_and_structure_persisted_and_served(client: TestClient, sectioned_wav: Path) -> None:
    _, _, job = start(client, sectioned_wav)
    assert run_job(job["id"]).status == "completed"
    report = client.get(f"/api/v1/jobs/{job['id']}/analysis").json()
    assert report["engineVersion"] == "1.2.1"
    assert report["extra"]["meter"]["status"] == "completed"
    assert report["extra"]["structure"]["status"] == "completed"
    r = client.get(f"/api/v1/analyses/{report['id']}/structure")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["analysisId"] == report["id"]
    assert body["meter"]["signature"] == "4/4" and body["meter"]["downbeats"]
    assert body["structure"]["energy"]["sections"]
    evs = events(client, job["id"])
    insights = {e["payload"]["insight"]["label"] for e in evs if e["type"] == "insight"}
    assert {"Mesure", "Structure"} <= insights


def test_structure_endpoint_old_row(client: TestClient, song_wav: Path) -> None:
    """Une analyse 1.1.0 (sans structure) reste lisible : 200, raisons explicites, jamais de 500."""
    from app.analysis.schemas import METER_UNAVAILABLE
    from app.db import session_scope
    from app.models import MusicalAnalysis

    _, _, job = start(client, song_wav)
    run_job(job["id"])
    current = client.get(f"/api/v1/jobs/{job['id']}/analysis").json()
    with session_scope() as s:
        row = MusicalAnalysis(
            project_id=uuid.UUID(current["projectId"]),
            audio_asset_id=uuid.UUID(current["audioAssetId"]),
            job_id=None,
            engine_name="sonar-musical",
            engine_version="1.1.0",
            schema_version=1,
            status="completed",
            duration_ms=1,
            tempo=current["tempo"],
            beats=current["beats"],
            key=current["key"],
            extra={"meter": dict(METER_UNAVAILABLE)},
        )
        s.add(row)
        s.flush()
        old_id = row.id
    r = client.get(f"/api/v1/analyses/{old_id}/structure")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["meter"]["reason"] == "NOT_IMPLEMENTED"
    assert (body["structure"]["status"], body["structure"]["reason"]) == ("unavailable", "NOT_COMPUTED")


def test_structure_404(client: TestClient) -> None:
    assert client.get(f"/api/v1/analyses/{uuid.uuid4()}/structure").status_code == 404
