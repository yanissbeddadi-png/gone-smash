/** Horodatage ISO 8601. */
export type ISODate = string;
/** Durée ou position temporelle, en secondes. */
export type Seconds = number;

/**
 * Nature d'une information produite par SONAR.
 * - measurement : mesure objective calculée sur le signal (ex. crête, RMS).
 * - algorithmic : détection algorithmique (ex. BPM, tonalité, sections).
 * - ai_interpretation : interprétation produite par un modèle (synthèse, style).
 * - creative_recommendation : suggestion créative à destination de l'artiste.
 */
export type Provenance =
  | 'measurement'
  | 'algorithmic'
  | 'ai_interpretation'
  | 'creative_recommendation';

/**
 * Origine réelle de la donnée affichée.
 * - local : calculée dans le navigateur à partir du vrai fichier audio.
 * - demo : donnée de démonstration (fixture), ne provient d'aucune analyse.
 * - backend : produite par le futur backend SONAR (non connecté dans ce lot).
 */
export type DataOrigin = 'local' | 'demo' | 'backend';

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export interface ConfidenceScore {
  /** Valeur normalisée entre 0 et 1. */
  value: number;
  level: ConfidenceLevel;
  rationale?: string;
}

/** Référence temporelle cliquable vers un passage du morceau. */
export interface TimeRef {
  start: Seconds;
  end?: Seconds;
  label: string;
}

export type EvidenceKind = 'measurement' | 'timestamp' | 'feature' | 'stem' | 'lyric';

/** Élément de preuve rattaché à une observation. */
export interface AnalysisEvidence {
  id: string;
  kind: EvidenceKind;
  label: string;
  value?: string;
  start?: Seconds;
  end?: Seconds;
  stem?: StemKind;
}

export type StemKind = 'vocals' | 'drums' | 'bass' | 'other';
export type LaneKind = 'original' | StemKind;
