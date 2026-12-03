import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyJobEvent, computeProgress, resetForRetry } from '../src/services/jobs/apply-event.ts';
import type { AnalysisJob, JobStage } from '../src/types/index.ts';

const stage = (id: JobStage['id'], status: JobStage['status'] = 'pending'): JobStage => ({
  id,
  label: id,
  description: '',
  status,
  progress: status === 'completed' || status === 'skipped' ? 1 : 0,
  executedLocally: false,
});

const job = (): AnalysisJob => ({
  id: 'j',
  projectId: 'p',
  status: 'queued',
  progress: 0,
  stages: [stage('ingest'), stage('separation'), stage('lyrics', 'skipped')],
  insights: [],
  errors: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  runner: 'demo-simulator',
});

test('computeProgress pondère la séparation (×2) et compte les étapes ignorées', () => {
  assert.equal(computeProgress(job().stages), 0.25);
});

test('cycle de vie complet d’un job', () => {
  let j = applyJobEvent(job(), { type: 'job_started', at: 't0' });
  assert.equal(j.status, 'running');
  j = applyJobEvent(j, { type: 'stage_started', stageId: 'ingest', at: 't1' });
  j = applyJobEvent(j, { type: 'stage_progress', stageId: 'ingest', progress: 0.5 });
  assert.equal(j.stages[0]?.status, 'running');
  assert.equal(j.progress, 0.375);
  j = applyJobEvent(j, { type: 'stage_completed', stageId: 'ingest', at: 't2' });
  j = applyJobEvent(j, { type: 'insight', insight: { id: 'i', at: 't', stageId: 'ingest', label: 'Durée', value: '1:00', origin: 'local' } });
  j = applyJobEvent(j, { type: 'insight', insight: { id: 'i', at: 't', stageId: 'ingest', label: 'Durée', value: '1:00', origin: 'local' } });
  assert.equal(j.insights.length, 1, 'les insights sont dédupliqués');
  j = applyJobEvent(j, { type: 'stage_completed', stageId: 'separation', at: 't3' });
  j = applyJobEvent(j, { type: 'job_completed', at: 't4' });
  assert.equal(j.status, 'completed');
  assert.equal(j.progress, 1);
});

test('échec puis relance', () => {
  const error = { stageId: 'separation' as const, code: 'X', message: 'boom', recoverable: true };
  let j = applyJobEvent(job(), { type: 'stage_started', stageId: 'separation', at: 't' });
  j = applyJobEvent(j, { type: 'stage_failed', stageId: 'separation', at: 't', error });
  j = applyJobEvent(j, { type: 'job_failed', at: 't', error });
  assert.equal(j.status, 'failed');
  assert.equal(j.errors.length, 1, 'erreur non dupliquée');
  const r = resetForRetry(j);
  assert.equal(r.status, 'queued');
  assert.equal(r.errors.length, 0);
  assert.equal(r.stages[1]?.status, 'pending');
  assert.equal(r.stages[2]?.status, 'skipped');
});
