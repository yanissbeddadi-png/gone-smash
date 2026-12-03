import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computePeaks, measureSignal, toDb } from '../src/lib/signal.ts';

const sine = (n: number, amp: number, sr = 8000, f = 440) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / sr));

test('toDb', () => {
  assert.equal(toDb(1), 0);
  assert.equal(Math.round(toDb(0.5) * 10) / 10, -6);
  assert.equal(toDb(0), -Infinity);
});

test('measureSignal : sinusoïde à 0,5 → crête −6 dB, RMS −9 dB, crête/RMS 3 dB', () => {
  const s = sine(8000, 0.5);
  const m = measureSignal([s], 8000);
  assert.ok(Math.abs(m.peakDbfs - -6) < 0.2, String(m.peakDbfs));
  assert.ok(Math.abs(m.rmsDbfs - -9) < 0.2, String(m.rmsDbfs));
  assert.ok(Math.abs(m.crestDb - 3) < 0.2, String(m.crestDb));
  assert.equal(m.stereoCorrelation, null);
  assert.equal(m.clippedRatio, 0);
  assert.ok(m.energyCurve.length > 0);
});

test('measureSignal : corrélation stéréo (identique = 1, inversé = −1)', () => {
  const s = sine(4000, 0.3);
  assert.equal(measureSignal([s, s], 8000).stereoCorrelation, 1);
  assert.equal(measureSignal([s, s.map((v) => -v)], 8000).stereoCorrelation, -1);
});

test('measureSignal : signal vide', () => {
  const m = measureSignal([], 8000);
  assert.equal(m.peakDbfs, -Infinity);
  assert.deepEqual(m.energyCurve, []);
});

test('computePeaks normalise sur la crête maximale', () => {
  const data = new Float32Array(1000);
  data[100] = 0.25;
  data[900] = -0.5;
  const p = computePeaks([data], 10);
  assert.equal(p.length, 10);
  assert.equal(Math.max(...p), 1);
  assert.equal(p[1], 0.5);
});
