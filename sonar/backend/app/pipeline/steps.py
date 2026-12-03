"""Définition des étapes du pipeline.

Chaque étape correspond à une opération RÉELLEMENT exécutée par le worker. Les futurs moteurs
(séparation, tempo, harmonie, structure, transcription, mixage) s'ajouteront ici : il suffit de
déclarer une `StepDef` et d'implémenter sa fonction dans `runner.py`.

Les identifiants sont repris tels quels par le frontend (`StageId` dans src/types/project.ts).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class StepDef:
    id: str
    label: str
    description: str
    weight: float


STEPS: tuple[StepDef, ...] = (
    StepDef("ingest", "Vérification du fichier", "Présence dans le stockage, taille, empreinte SHA-256.", 1.0),
    StepDef("probe", "Inspection technique", "ffprobe : format, codec, durée, fréquence, canaux, débit.", 0.5),
    StepDef(
        "measure",
        "Mesures du signal",
        "Décodage complet : crête, RMS, dynamique, corrélation stéréo, écrêtage, forme d’onde.",
        2.0,
    ),
    StepDef(
        "loudness", "Loudness EBU R128", "LUFS intégrés, plage de loudness, true peak (filtre ffmpeg ebur128).", 1.5
    ),
    StepDef(
        "prepare",
        "Préparation pour l’analyse",
        "Dérivé mono normalisé en fréquence pour les futurs moteurs (étape de préparation).",
        1.0,
    ),
)

STEP_IDS = tuple(s.id for s in STEPS)

# Moteurs prévus, NON exécutés dans cette version (affichés comme tels, jamais simulés).
FUTURE_ENGINES: tuple[dict[str, str], ...] = (
    {"id": "separation", "label": "Séparation des sources (stems)"},
    {"id": "rhythm", "label": "Détection du tempo et de la grille"},
    {"id": "harmony", "label": "Détection harmonique (tonalité, accords)"},
    {"id": "structure", "label": "Reconnaissance de la structure"},
    {"id": "lyrics", "label": "Transcription vocale"},
    {"id": "mix", "label": "Analyse du mixage"},
)


def initial_steps() -> list[dict[str, Any]]:
    return [
        {"id": s.id, "label": s.label, "description": s.description, "status": "pending", "progress": 0.0}
        for s in STEPS
    ]


def overall_progress(steps: list[dict[str, Any]]) -> float:
    weights = {s.id: s.weight for s in STEPS}
    total = sum(weights.get(s["id"], 1.0) for s in steps) or 1.0
    done = 0.0
    for s in steps:
        w = weights.get(s["id"], 1.0)
        done += w if s["status"] in ("completed", "skipped") else w * float(s.get("progress") or 0.0)
    return round(min(1.0, done / total), 4)
