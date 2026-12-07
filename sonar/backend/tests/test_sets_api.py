"""API du constructeur de sets : faits par morceau, construction, export rekordbox."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.pipeline.runner import run_job

from . import synth
from .conftest import make_project, upload


@pytest.fixture(scope="module")
def wavs(tmp_path_factory: pytest.TempPathFactory) -> list[Path]:
    d = tmp_path_factory.mktemp("set")
    out = []
    for name, (bpm, tonic) in {"Morceau A.wav": (122, 9), "Morceau B.wav": (124, 4)}.items():
        p = d / name
        synth.write_wav(str(p), synth.song(bpm, tonic, "minor", 25)[0])
        out.append(p)
    return out


def test_set_flow(client: TestClient, wavs: list[Path]) -> None:
    p = make_project(client)
    ids = []
    for w in wavs:
        a = upload(client, p["id"], w).json()
        r = client.post(f"/api/v1/projects/{p['id']}/jobs", json={"audioId": a["id"]})
        assert r.status_code == 202, r.text
        if len(ids) == 0:
            pending = client.post("/api/v1/sets/tracks", json={"audioIds": [a["id"]]}).json()["items"][0]
            assert pending["analysisStatus"] == "pending"
        assert run_job(r.json()["id"]).status == "completed"
        ids.append(a["id"])
    r = client.post("/api/v1/sets/tracks", json={"audioIds": [*ids, "00000000-0000-0000-0000-000000000000"]})
    assert r.status_code == 200, r.text
    tracks = r.json()["items"]
    assert [t["id"] for t in tracks[:2]] == ids and tracks[0]["name"] == "Morceau A.wav"
    assert tracks[0]["analysisStatus"] == "completed" and tracks[0]["bpm"]
    assert tracks[2]["analysisStatus"] == "missing"

    r = client.post("/api/v1/sets/build", json={"audioIds": ids, "shape": "rise"})
    assert r.status_code == 200, r.text
    built = r.json()
    assert sorted(t["id"] for t in built["tracks"]) == sorted(ids)
    assert len(built["transitions"]) == 1 and built["transitions"][0]["steps"]

    order = [t["id"] for t in built["tracks"]][::-1]
    r = client.post(
        "/api/v1/sets/rekordbox",
        json={"audioIds": ids, "order": order, "musicFolder": "C:/Musique", "name": "Mon set"},
    )
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/xml")
    assert "attachment" in r.headers["content-disposition"]
    root = ET.fromstring(r.text)
    locs = [t.get("Location") for t in root.iter("TRACK") if t.get("Location")]
    assert locs[0].endswith("Morceau%20B.wav") == (order[0] == ids[1])


def test_build_rejects_empty(client: TestClient) -> None:
    r = client.post("/api/v1/sets/build", json={"audioIds": []})
    assert r.status_code == 422
