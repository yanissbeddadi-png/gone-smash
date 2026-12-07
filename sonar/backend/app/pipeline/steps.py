"""Définition des étapes du pipeline.

Chaque étape correspond à une opération RÉELLEMENT exécutée par le worker. Les futurs moteurs
(séparation, accords, structure, transcription, mixage) s'ajouteront ici : il suffit de déclarer une
`StepDef` et d'implémenter sa fonction dans `runner.py`.

Les étapes musicales (`musical_features` → `persist_analysis`) ne font jamais échouer le job : un
résultat indisponible ou une erreur de calcul devient le statut de l'analyse concernée.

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
        "Dérivé mono 22 050 Hz utilisé par le moteur musical.",
        1.0,
    ),
    StepDef(
        "musical_features",
        "Descripteurs musicaux",
        "Enveloppe des attaques (onsets) et chromagramme CQT, calculés une fois et partagés par les analyses.",
        3.0,
    ),
    StepDef(
        "tempo_detection",
        "Détection du tempo",
        "Autocorrélation des attaques : tempo, ambiguïtés demi/double, tempo local et changements.",
        0.5,
    ),
    StepDef(
        "beat_grid",
        "Grille rythmique",
        "Positions des temps, intervalle moyen, régularité et stabilité du tempo.",
        0.5,
    ),
    StepDef(
        "meter_detection",
        "Mesure et premier temps",
        "Premier temps de chaque mesure et signature (4/4, 3/4), avec fiabilité.",
        0.3,
    ),
    StepDef(
        "structure_analysis",
        "Phrases et énergie",
        "Limites de phrases, courbe d'énergie par mesure et sections.",
        0.5,
    ),
    StepDef(
        "key_detection",
        "Détection de la tonalité",
        "Profils de Krumhansl–Kessler sur le chromagramme, stabilité par fenêtres de 20 s.",
        0.5,
    ),
    StepDef(
        "persist_analysis",
        "Enregistrement du rapport musical",
        "Rapport versionné enregistré ; les calculs précédents sont conservés.",
        0.3,
    ),
)

STEP_IDS = tuple(s.id for s in STEPS)

# Moteurs prévus, NON exécutés dans cette version (affichés comme tels, jamais simulés).
FUTURE_ENGINES: tuple[dict[str, str], ...] = (
    {"id": "separation", "label": "Séparation des sources (stems)"},
    {"id": "chords", "label": "Détection des accords"},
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
