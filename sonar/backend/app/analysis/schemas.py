"""Contrat JSON versionné du rapport musical (`schemaVersion` = 1).

Le moteur produit des dictionnaires déjà en camelCase. Ces modèles les valident avant la persistance et
les décrivent dans l'OpenAPI. Les champs inconnus sont ignorés en lecture : un moteur plus récent peut
ajouter des clés sans casser un client v1.

Les `confidence.score` sont des **indices heuristiques entre 0 et 1, non calibrés** : ce ne sont pas des
probabilités. `confidence.level` (high / medium / low / insufficient) est la forme à afficher.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

AnalysisStatus = Literal["completed", "partial", "unavailable", "failed"]
ConfidenceLevel = Literal["high", "medium", "low", "insufficient"]


class Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True, extra="ignore")


class Confidence(Model):
    score: float = Field(ge=0, le=1, description="Indice heuristique non calibré (pas une probabilité).")
    level: ConfidenceLevel


class AnalysisBase(Model):
    status: AnalysisStatus
    reason: str | None = Field(None, description="Code stable expliquant un statut unavailable/failed.")
    message: str | None = None
    method: dict[str, Any] | None = None


# --- Tempo ------------------------------------------------------------------------------------


class TempoAlternative(Model):
    bpm: float
    relation: Literal["half", "double", "other"] | str
    strength: float | None = None


class TempoPoint(Model):
    t: float
    bpm: float
    clarity: float


class TempoSegment(Model):
    start: float
    end: float
    bpm: float


class TempoStability(Model):
    class_: Literal["stable", "variable", "irregular", "undetermined"] = Field(alias="class")
    jitter: float | None = None
    drift: float | None = None
    regularity: float | None = None
    reason: str | None = None


class TempoResult(AnalysisBase):
    bpm: float | None = None
    bpm_estimate: float | None = Field(None, description="Valeur avant affinage par régression des beats.")
    bpm_source: str | None = None
    confidence: Confidence | None = None
    ambiguous: bool | None = None
    alternatives: list[TempoAlternative] = []
    candidates: list[dict[str, float]] = Field(
        [], description="Pics d'autocorrélation examinés (bpm, strength, score)."
    )
    local_tempo: list[TempoPoint] = []
    segments: list[TempoSegment] = []
    stability: TempoStability | None = None


# --- Beats ------------------------------------------------------------------------------------


class BeatInterval(Model):
    mean: float
    median: float
    std: float
    min: float
    max: float


class BeatsResult(AnalysisBase):
    count: int | None = None
    times: list[float] = Field([], description="Positions des beats en secondes (0,1 ms près).")
    strengths: list[float] = Field([], description="Force de l'onset à chaque beat, 0–1.")
    first_beat: float | None = None
    last_beat: float | None = None
    interval: BeatInterval | None = None
    regularity: float | None = None
    meter: None = None


# --- Tonalité ---------------------------------------------------------------------------------


class KeyName(Model):
    tonic: int = Field(ge=0, le=11, description="Classe de hauteur, 0 = Do.")
    tonic_name: str
    mode: Literal["major", "minor"]
    correlation: float
    camelot: str | None = Field(None, description="Notation Camelot des DJ (ex. 8A = la mineur), depuis 1.2.0.")


class KeyAlternative(KeyName):
    relation: Literal["relative", "parallel", "fifth"] | None = None


class KeyWindow(Model):
    start: float
    end: float
    key: KeyName | None = None
    confidence: float | None = None


class KeySegment(Model):
    start: float
    end: float
    tonic: int
    tonic_name: str
    mode: Literal["major", "minor"]


class KeyStability(Model):
    agreement: float | None = None
    windows_analyzed: int
    windows_total: int


class KeyResult(AnalysisBase):
    key: KeyName | None = None
    alternatives: list[KeyAlternative] = []
    chroma: list[float] = Field([], description="Distribution des 12 classes de hauteur (somme = 1).")
    chroma_labels: list[str] = []
    entropy: float | None = None
    active_pitch_classes: int | None = None
    candidates: list[KeyName] = []
    confidence: Confidence | None = None
    stability: KeyStability | None = None
    windows: list[KeyWindow] = []
    segments: list[KeySegment] = []


# --- Mesure et structure (1.2.0) -----------------------------------------------------------------


METER_UNAVAILABLE: dict[str, Any] = {
    "status": "unavailable",
    "reason": "NOT_IMPLEMENTED",
    "message": (
        "Signature rythmique non estimée : la détection des temps forts n'est pas assez fiable dans cette version."
    ),
}
"""Valeur stockée par les moteurs < 1.2.0 (et repli si la mesure n'a pas été calculée)."""

STRUCTURE_NOT_COMPUTED: dict[str, Any] = {
    "status": "unavailable",
    "reason": "NOT_COMPUTED",
    "message": "Analyse calculée par une version antérieure du moteur.",
}


class MeterAlternative(Model):
    beats_per_bar: int
    phase: int | None = None
    score: float


class MeterStability(Model):
    agreement: float
    windows_analyzed: int
    windows_total: int


class UncertainZone(Model):
    start: float
    end: float
    reason: str


class MeterResult(AnalysisBase):
    """Premier temps de mesure et signature. `unavailable` : NO_BEATS, NOT_ENOUGH_BARS, WEAK_ACCENTS,
    NOT_IMPLEMENTED (analyse antérieure à 1.2.0)."""

    beats_per_bar: int | None = Field(None, description="4 (4/4, 2/4 inclus) ou 3 (3/4).")
    signature: Literal["4/4", "3/4"] | None = None
    phase: int | None = Field(None, description="Index, dans beats.times, du premier premier-temps.")
    downbeats: list[float] = Field([], description="Premiers temps de mesure, en secondes.")
    bar_count: int | None = None
    phase_changes: list[float] = Field(
        [], description="Instants où la phase de mesure bascule (montage, temps ajouté)."
    )
    confidence: Confidence | None = None
    alternative: MeterAlternative | None = None
    stability: MeterStability | None = None
    uncertain_zones: list[UncertainZone] = []
    candidates: list[dict[str, Any]] = []


class PhraseBoundary(Model):
    bar: int
    time: float
    strength: float = Field(description="Relative à la limite la plus marquée du morceau (0–1), pas une probabilité.")


class PhraseGrid(Model):
    period_bars: int
    offset_bars: int
    share: float


class PhrasesResult(AnalysisBase):
    boundaries: list[PhraseBoundary] = []
    grid: PhraseGrid | None = None
    bar_count: int | None = None


class EnergyPoint(Model):
    bar: int
    start: float
    energy: float = Field(description="0–1, relative au morceau.")


class Section(Model):
    start: float
    end: float
    start_bar: int
    end_bar: int
    role: Literal["intro", "build", "main", "break", "outro"]
    energy: float


class EnergyResult(AnalysisBase):
    curve: list[EnergyPoint] = []
    sections: list[Section] = []


class StructureResult(AnalysisBase):
    """Phrases + énergie. `partial` : courbe d'énergie sans phrases (morceau trop court…)."""

    phrases: PhrasesResult | None = None
    energy: EnergyResult | None = None


# --- Complémentaires --------------------------------------------------------------------------


class DensityWindow(Model):
    start: float
    end: float
    onsets_per_second: float


class DensityResult(AnalysisBase):
    onsets_per_second: float | None = None
    onset_count: int | None = None
    windows: list[DensityWindow] = []


# --- Document et entité -----------------------------------------------------------------------


class EngineInfo(Model):
    name: str
    version: str
    schema_version: int
    libraries: dict[str, str]
    parameters: dict[str, Any]


class AnalysisInput(Model):
    sample_rate: int | None = None
    duration: float | None = None
    silent: bool | None = None


class MusicalDocument(Model):
    """Document complet produit par `engine.build_document`."""

    schema_version: int
    engine: EngineInfo
    status: AnalysisStatus
    input: AnalysisInput
    tempo: TempoResult
    beats: BeatsResult
    key: KeyResult
    rhythm_density: DensityResult | None = None
    meter: MeterResult
    structure: StructureResult | None = None
    timings: dict[str, float]


class MusicalAnalysisOut(Model):
    """Entité persistée `musical_analyses`. Une ligne par calcul : un recalcul n'écrase jamais l'ancien."""

    id: uuid.UUID
    job_id: uuid.UUID | None
    audio_asset_id: uuid.UUID
    project_id: uuid.UUID
    engine_name: str
    engine_version: str
    schema_version: int
    status: AnalysisStatus
    created_at: datetime
    duration_ms: int | None = Field(None, description="Durée de calcul mesurée côté worker.")
    tempo: TempoResult
    beats: BeatsResult
    key: KeyResult
    extra: dict[str, Any] = Field({}, description="rhythmDensity, meter, input, engine, timings.")


class MusicalAnalysisSummary(Model):
    id: uuid.UUID
    job_id: uuid.UUID | None
    engine_version: str
    status: AnalysisStatus
    created_at: datetime


class BeatsOut(Model):
    analysis_id: uuid.UUID
    status: AnalysisStatus
    bpm: float | None
    stability: TempoStability | None
    beats: BeatsResult


class StructureOut(Model):
    analysis_id: uuid.UUID
    meter: MeterResult
    structure: StructureResult


class KeyOut(Model):
    analysis_id: uuid.UUID
    status: AnalysisStatus
    key: KeyResult
