import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatBytes, formatTime, prettyNote } from '../src/lib/format.ts';
import { isLaneAudible, type LaneState } from '../src/lib/mixing.ts';
import { createRng, hashString } from '../src/lib/random.ts';
import { encodeWav } from '../src/lib/wav.ts';
import type { LaneKind } from '../src/types/index.ts';

const lanes = (patch: Partial<Record<LaneKind, Partial<LaneState>>> = {}) => {
  const base = (): LaneState => ({ muted: false, solo: false, volume: 1 });
  const l = { original: base(), vocals: base(), drums: base(), bass: base(), other: base() };
  for (const [k, v] of Object.entries(patch)) Object.assign(l[k as LaneKind], v);
  return l;
};

test('formatTime / formatBytes / prettyNote', () => {
  assert.equal(formatTime(125.4), '2:05');
  assert.equal(formatTime(125.45, { ms: true }), '2:05.4');
  assert.equal(formatTime(Number.NaN), '0:00');
  assert.equal(formatBytes(1536), '1,5 Ko');
  assert.equal(formatBytes(0), '0 o');
  assert.equal(prettyNote('F#'), 'F♯');
  assert.equal(prettyNote('Eb'), 'E♭');
});

test('isLaneAudible : mute, solo et source', () => {
  assert.equal(isLaneAudible(lanes(), 'original', 'original'), true);
  assert.equal(isLaneAudible(lanes(), 'vocals', 'original'), false, 'stems muets en mode original');
  assert.equal(isLaneAudible(lanes(), 'vocals', 'stems'), true);
  assert.equal(isLaneAudible(lanes({ vocals: { muted: true } }), 'vocals', 'stems'), false);
  const solo = lanes({ drums: { solo: true } });
  assert.equal(isLaneAudible(solo, 'drums', 'stems'), true);
  assert.equal(isLaneAudible(solo, 'bass', 'stems'), false);
  assert.equal(isLaneAudible(lanes(), 'original', 'stems'), false);
});

test('RNG déterministe', () => {
  const a = createRng(hashString('x'));
  const b = createRng(hashString('x'));
  assert.equal(a(), b());
  assert.notEqual(hashString('a'), hashString('b'));
});

test('encodeWav : taille et écrêtage', () => {
  const buf = encodeWav([Float32Array.from([2, -2, 0])], 8000);
  assert.equal(buf.byteLength, 44 + 6);
  const v = new DataView(buf);
  assert.equal(v.getInt16(44, true), 0x7fff);
  assert.equal(v.getInt16(46, true), -0x8000);
});
