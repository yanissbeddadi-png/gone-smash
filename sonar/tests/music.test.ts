import { test } from 'node:test';
import assert from 'node:assert/strict';
import { musicalFromApi } from '../src/services/api/mappers.ts';
import { computeProgress } from '../src/services/jobs/apply-event.ts';
import { beatIndex, formatBpm, keyLabel, keyNameFr, levelLabel, tempoLabel } from '../src/lib/music.ts';
import type { ApiMusicalAnalysis } from '../src/types/api.ts';
import type { JobStage } from '../src/types/index.ts';

const analysis = (patch: Partial<ApiMusicalAnalysis> = {}): ApiMusicalAnalysis => ({
  id: 'an-1',
  jobId: 'job-1',
  audioAssetId: 'audio-1',
  projectId: 'proj-1',
  engineName: 'sonar-musical',
  engineVersion: '1.0.0',
  schemaVersion: 1,
  status: 'completed',
  createdAt: '2026-12-03T10:00:00Z',
  durationMs: 420,
  tempo: {
    status: 'completed',
    bpm: 96.04,
    confidence: { score: 0.71, level: 'high' },
    ambiguous: true,
    alternatives: [{ bpm: 192.08, relation: 'double', strength: 0.6 }],
    stability: { class: 'stable', jitter: 0.01, drift: 0, regularity: 0.9 },
    segments: [{ start: 0, end: 30, bpm: 96 }],
  },
  beats: { status: 'completed', count: 3, times: [0.5, 1.125, 1.75], strengths: [1, 0.8, 0.9], interval: { mean: 0.625, median: 0.625, std: 0, min: 0.625, max: 0.625 }, regularity: 0.95 },
  key: {
    status: 'completed',
    key: { tonic: 9, tonicName: 'A', mode: 'minor', correlation: 0.9 },
    alternatives: [{ tonic: 0, tonicName: 'C', mode: 'major', correlation: 0.8, relation: 'relative' }],
    chroma: Array.from({ length: 12 }, () => 1 / 12),
    confidence: { score: 0.7, level: 'high' },
    stability: { agreement: 1, windowsAnalyzed: 2, windowsTotal: 2 },
    segments: [],
  },
  extra: {},
  ...patch,
});

test('rapport musical : valeurs réelles reprises sans transformation', () => {
  const m = musicalFromApi(analysis());
  assert.equal(m.analysisId, 'an-1');
  assert.equal(m.engine, 'sonar-musical 1.0.0');
  assert.equal(m.tempo.bpm, 96.04);
  assert.equal(m.tempo.confidence, 'high');
  assert.deepEqual(m.tempo.alternatives, [{ bpm: 192.08, relation: 'double' }]);
  assert.equal(m.tempo.stability, 'stable');
  assert.deepEqual(m.beats.times, [0.5, 1.125, 1.75]);
  assert.equal(m.key.tonic, 9);
  assert.equal(m.key.mode, 'minor');
  assert.equal(tempoLabel(m), '≈ 96 BPM');
  assert.equal(keyLabel(m), 'La mineur');
});

test('rapport musical : indéterminé → aucune valeur affichée', () => {
  const m = musicalFromApi(
    analysis({
      status: 'unavailable',
      tempo: { status: 'unavailable', reason: 'NO_CLEAR_PULSE', message: 'Pulsation trop faible.', confidence: { score: 0.03, level: 'insufficient' } },
      beats: { status: 'unavailable', reason: 'NO_TEMPO' },
      // Même si un candidat traîne dans la réponse, une tonalité non retenue n'est jamais affichée.
      key: { status: 'unavailable', reason: 'UNSTABLE_KEY', key: { tonic: 0, tonicName: 'C', mode: 'major', correlation: 0.7 }, chroma: [] },
    }),
  );
  assert.equal(m.tempo.bpm, undefined);
  assert.equal(tempoLabel(m), null);
  assert.equal(keyLabel(m), null);
  assert.equal(m.key.tonic, undefined);
  assert.deepEqual(m.beats.times, []);
  assert.equal(tempoLabel(undefined), null);
});

test('noms de tonalité en français', () => {
  assert.equal(keyNameFr(0, 'major'), 'Do majeur');
  assert.equal(keyNameFr(10, 'major'), 'Si♭ majeur');
  assert.equal(keyNameFr(1, 'minor'), 'Do♯ mineur');
  assert.equal(keyNameFr(8, 'minor'), 'Sol♯ mineur');
  assert.equal(keyNameFr(8, 'major'), 'La♭ majeur');
});

test('format du tempo', () => {
  assert.equal(formatBpm(128), '128');
  assert.equal(formatBpm(99.54), '99,5');
  assert.equal(formatBpm(120.02), '120');
});

test('navigation sur la grille : temps le plus proche, suivant, précédent', () => {
  const t = [0.5, 1, 1.5, 2];
  assert.equal(beatIndex(t, 0), 0);
  assert.equal(beatIndex(t, 1.2), 1);
  assert.equal(beatIndex(t, 1.3), 2);
  assert.equal(beatIndex(t, 9), 3);
  assert.equal(beatIndex(t, 1, 'next'), 2);
  assert.equal(beatIndex(t, 1.0004, 'next'), 2);
  assert.equal(beatIndex(t, 1.2, 'next'), 2);
  assert.equal(beatIndex(t, 2, 'next'), -1);
  assert.equal(beatIndex(t, 1, 'prev'), 0);
  assert.equal(beatIndex(t, 1.2, 'prev'), 1);
  assert.equal(beatIndex(t, 0.5, 'prev'), -1);
  assert.equal(beatIndex([], 1), -1);
});

test('progression : poids des étapes musicales identiques au backend', () => {
  const ids: JobStage['id'][] = ['ingest', 'probe', 'measure', 'loudness', 'prepare', 'musical_features', 'tempo_detection', 'beat_grid', 'meter_detection', 'structure_analysis', 'key_detection', 'persist_analysis'];
  const stages = ids.map((id) => ({ id, label: id, description: '', status: 'pending', progress: 0, executedLocally: false }) as JobStage);
  // ingest 1 + probe 0,5 + measure 2 + loudness 1,5 + prepare 1 = 6 sur un total de 11,6 (mesure 0,3 + structure 0,5)
  const done = stages.map((s, i) => (i < 5 ? { ...s, status: 'completed' as const } : s));
  assert.equal(computeProgress(done), Math.round((6 / 11.6) * 1000) / 1000);
  const half = done.map((s) => (s.id === 'musical_features' ? { ...s, progress: 0.5 } : s));
  assert.equal(computeProgress(half), Math.round((7.5 / 11.6) * 1000) / 1000);
});

test('niveaux : le tempo affiche la clarté de la pulsation, jamais une « confiance » ni un pourcentage', () => {
  assert.equal(levelLabel('tempo', 'high'), 'Pulsation nette');
  assert.equal(levelLabel('key', 'high'), 'Indice élevé');
  for (const lvl of ['high', 'medium', 'low', 'insufficient'] as const) {
    for (const kind of ['tempo', 'key'] as const) assert.doesNotMatch(levelLabel(kind, lvl), /%|confiance/i);
  }
});
