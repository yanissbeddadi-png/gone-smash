import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, errorFromResponse, joinUrl, UNREACHABLE_MESSAGE, unreachableError } from '../src/services/api/client.ts';
import { eventFromSse, jobFromApi, mapJobStatus, measurementsFromApi, metadataFromApi, technicalFromApi } from '../src/services/api/mappers.ts';
import { applyJobEvent } from '../src/services/jobs/apply-event.ts';
import type { ApiAudioAsset, ApiJob, ApiJobResult } from '../src/types/api.ts';

const steps = (): ApiJob['steps'] =>
  (['ingest', 'probe', 'measure', 'loudness', 'prepare'] as const).map((id) => ({
    id,
    label: id,
    description: '',
    status: 'pending',
    progress: 0,
    startedAt: null,
    finishedAt: null,
    message: null,
  }));

const apiJob = (patch: Partial<ApiJob> = {}): ApiJob => ({
  id: 'job-1',
  projectId: 'proj-1',
  audioAssetId: 'audio-1',
  status: 'queued',
  progress: 0,
  currentStep: null,
  attempt: 1,
  error: null,
  steps: steps(),
  result: null,
  createdAt: '2026-01-01T00:00:00Z',
  startedAt: null,
  completedAt: null,
  updatedAt: '2026-01-01T00:00:00Z',
  lastEventSeq: 2,
  ...patch,
});

const audio: ApiAudioAsset = {
  id: 'audio-1',
  projectId: 'proj-1',
  originalFilename: 'take.wav',
  contentType: 'audio/wav',
  fileExtension: 'wav',
  fileSize: 1_000_000,
  duration: 6,
  sampleRate: 44100,
  channels: 2,
  bitrate: 1_411_200,
  codec: 'pcm_s16le',
  bitsPerSample: 16,
  sha256: 'abc',
  tags: { title: 'Titre ffprobe' },
  streamUrl: 'http://localhost:8000/api/v1/audio/audio-1/stream',
  createdAt: '2026-01-01T00:00:00Z',
};

const result: ApiJobResult = {
  engine: { name: 'sonar-technical', version: '0.1.0', kind: 'technical' },
  sha256: 'abc',
  probe: { codec: 'pcm_s16le', formatName: 'wav', sampleRate: 44100, channels: 2, bitrate: 1_411_200, bitsPerSample: 16, duration: 6, tags: {} },
  measurements: {
    duration: 6,
    decodedSampleRate: 44100,
    channels: 2,
    peakDbfs: -9,
    rmsDbfs: -12,
    crestDb: 3,
    dynamicSpreadDb: 0.5,
    stereoCorrelation: 1,
    clippedRatio: 0,
    energyCurve: [{ t: 0, db: -12 }],
    peaks: [0.5],
  },
  loudness: { integratedLufs: -11.2, loudnessRangeLu: 0.4, truePeakDbtp: -8.9 },
  prepared: { analysisAudio: { storageKey: 'k', sampleRate: 22050, channels: 1, size: 264_644 }, futureEngines: [{ id: 'stems', label: 'Séparation des stems', status: 'not_available' }], note: '' },
};

test('mapJobStatus traduit les statuts du backend', () => {
  assert.equal(mapJobStatus('pending'), 'queued');
  assert.equal(mapJobStatus('queued'), 'queued');
  assert.equal(mapJobStatus('processing'), 'running');
  assert.equal(mapJobStatus('completed'), 'completed');
  assert.equal(mapJobStatus('failed'), 'failed');
  assert.equal(mapJobStatus('cancelled'), 'cancelled');
});

test('jobFromApi produit un job « backend » dont les étapes sont exécutées par le serveur', () => {
  const j = jobFromApi(apiJob({ status: 'failed', error: { code: 'INVALID_AUDIO', message: 'Illisible', stepId: 'probe', recoverable: false } }));
  assert.equal(j.runner, 'backend');
  assert.equal(j.status, 'failed');
  assert.ok(j.stages.every((s) => s.executedBy === 'server' && !s.executedLocally));
  assert.deepEqual(j.errors, [{ stageId: 'probe', code: 'INVALID_AUDIO', message: 'Illisible', recoverable: false }]);
});

test('measurementsFromApi marque les mesures comme venant du backend et ajoute la loudness', () => {
  assert.equal(measurementsFromApi(null), undefined);
  const m = measurementsFromApi(result);
  assert.equal(m?.origin, 'backend');
  assert.equal(m?.integratedLufs, -11.2);
  assert.equal(m?.truePeakDbtp, -8.9);
});

test('technicalFromApi et metadataFromApi ne contiennent aucune donnée musicale', () => {
  const t = technicalFromApi(audio, result);
  assert.equal(t.codec, 'pcm_s16le');
  assert.equal(t.analysisAudio?.sampleRate, 22050);
  assert.equal(t.futureEngines?.[0]?.status, 'not_available');
  for (const key of ['bpm', 'key', 'genre', 'tonality']) assert.equal(key in t, false);
  const meta = metadataFromApi(audio, { fileName: 'local.wav', duration: 5.9, title: 'Local' });
  assert.equal(meta.duration, 6); // ffprobe prioritaire
  assert.equal(meta.title, 'Titre ffprobe');
  assert.equal(meta.bitrateKbps, 1411);
});

test('errorFromResponse lit le format d’erreur du backend et a un repli lisible', () => {
  const e = errorFromResponse(415, { error: { code: 'UNSUPPORTED_FORMAT', message: 'Format non pris en charge', details: { ext: 'ogg' }, requestId: 'req-1' } });
  assert.ok(e instanceof ApiError);
  assert.equal(e.code, 'UNSUPPORTED_FORMAT');
  assert.equal(e.details.ext, 'ogg');
  assert.equal(e.requestId, 'req-1');
  assert.equal(e.unreachable, false);
  const fallback = errorFromResponse(502, '<html>Bad gateway</html>');
  assert.equal(fallback.code, 'HTTP_502');
  assert.match(fallback.message, /passerelle/);
});

test('unreachableError produit un message explicite (backend arrêté)', () => {
  const e = unreachableError('http://localhost:1/api/v1', new TypeError('Failed to fetch'));
  assert.equal(e.unreachable, true);
  assert.equal(e.code, 'BACKEND_UNREACHABLE');
  assert.equal(e.message, UNREACHABLE_MESSAGE);
  assert.equal(e.details.cause, 'Failed to fetch');
});

test('joinUrl gère les barres obliques', () => {
  assert.equal(joinUrl('http://h/api/v1/', '/jobs/1'), 'http://h/api/v1/jobs/1');
  assert.equal(joinUrl('http://h/api/v1', 'jobs/1'), 'http://h/api/v1/jobs/1');
});

test('eventFromSse traduit les événements du flux', () => {
  assert.equal(eventFromSse('job_created', {}), null);
  assert.equal(eventFromSse('inconnu', {}), null);
  assert.deepEqual(eventFromSse('stage_progress', { stageId: 'measure', progress: 0.4 }), { type: 'stage_progress', stageId: 'measure', progress: 0.4 });
  const retried = eventFromSse('job_retried', { at: '2026-01-01T00:00:00Z' });
  assert.equal(retried?.type, 'job_requeued');
  const m = eventFromSse('measurements', { measurements: result.measurements });
  assert.equal(m?.type, 'local_measurements');
  assert.equal(m?.type === 'local_measurements' && m.measurements.origin, 'backend');
  const ins = eventFromSse('insight', { insight: { id: 'i', stageId: 'probe', label: 'Codec', value: 'flac', origin: 'local' } });
  assert.equal(ins?.type === 'insight' && ins.insight.origin, 'backend');
});

test('le réducteur applique snapshot, progression, file d’attente et annulation', () => {
  let j = jobFromApi(apiJob());
  const snap = eventFromSse('snapshot', apiJob({ status: 'processing', progress: 0.2, startedAt: '2026-01-01T00:00:01Z' }) as unknown as Record<string, unknown>);
  assert.ok(snap);
  j = applyJobEvent(j, snap);
  assert.equal(j.status, 'running');
  j = applyJobEvent(j, { type: 'stage_started', stageId: 'ingest', at: '2026-01-01T00:00:02Z' });
  j = applyJobEvent(j, { type: 'stage_completed', stageId: 'ingest', at: '2026-01-01T00:00:03Z' });
  j = applyJobEvent(j, { type: 'stage_started', stageId: 'measure', at: '2026-01-01T00:00:04Z' });
  j = applyJobEvent(j, { type: 'stage_progress', stageId: 'measure', progress: 0.5 });
  // Poids : ingest 1, probe 0.5, measure 2, loudness 1.5, prepare 1 → (1 + 1) / 6
  assert.ok(Math.abs(j.progress - 2 / 6) < 1e-3, `progression ${j.progress}`);
  j = applyJobEvent(j, { type: 'job_cancelled', at: '2026-01-01T00:00:05Z' });
  assert.equal(j.status, 'cancelled');
  j = applyJobEvent(j, { type: 'job_requeued', at: '2026-01-01T00:00:06Z', reason: 'Relance demandée' });
  assert.equal(j.status, 'queued');
  assert.ok(j.stages.every((s) => s.status === 'pending'));
});
