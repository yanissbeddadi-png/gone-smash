import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downbeatLabel, formatClock, isAudioFile, move, retryDelayMs, trackPhase, xmlFileName } from '../src/lib/sets.ts';

test('isAudioFile', () => {
  assert.equal(isAudioFile('a.MP3'), true);
  assert.equal(isAudioFile('b.flac'), true);
  assert.equal(isAudioFile('c.txt'), false);
});

test('formatClock', () => {
  assert.equal(formatClock(65), '1:05');
  assert.equal(formatClock(3725), '1:02:05');
});

test('trackPhase', () => {
  assert.equal(trackPhase(undefined), 'analyzing');
  assert.equal(trackPhase({ id: 'a', analysisStatus: 'pending' }), 'analyzing');
  assert.equal(trackPhase({ id: 'a', analysisStatus: 'completed', bpm: 124 }), 'ready');
  assert.equal(trackPhase({ id: 'a', analysisStatus: 'partial', bpm: null }), 'failed');
  assert.equal(trackPhase({ id: 'a', analysisStatus: 'missing' }), 'missing');
});

test('downbeatLabel: seul « élevé » est fiable', () => {
  assert.equal(downbeatLabel('high').text, 'Fiable');
  assert.equal(downbeatLabel('medium').text, 'À vérifier');
  assert.equal(downbeatLabel(null).text, 'Indéterminé');
});

test('move', () => {
  assert.deepEqual(move([1, 2, 3], 0, 1), [2, 1, 3]);
  assert.deepEqual(move([1, 2, 3], 2, 1), [1, 2, 3]);
  assert.deepEqual(move([1, 2, 3], 2, -2), [3, 1, 2]);
});

test('xmlFileName', () => {
  assert.equal(xmlFileName('Set du samedi / soir'), 'Set_du_samedi_soir.xml');
  assert.equal(xmlFileName('///'), 'set.xml');
});

test('retryDelayMs', () => {
  assert.equal(retryDelayMs({ retryAfterSeconds: 3 }), 3000);
  assert.equal(retryDelayMs(undefined), 5000);
});
