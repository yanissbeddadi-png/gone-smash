import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFormat, parseAudioHeader, sniffFormat, titleFromFileName, validateAudioFile } from '../src/lib/audio-file.ts';
import { encodeWav } from '../src/lib/wav.ts';

const MB = 1024 * 1024;

test('validateAudioFile accepte MP3/WAV/FLAC et refuse le reste', () => {
  assert.deepEqual(validateAudioFile({ name: 'a.mp3', size: 10, type: 'audio/mpeg' }, MB), { ok: true, format: 'mp3' });
  assert.deepEqual(validateAudioFile({ name: 'b.WAV', size: 10, type: '' }, MB), { ok: true, format: 'wav' });
  assert.deepEqual(validateAudioFile({ name: 'c.flac', size: 10, type: '' }, MB), { ok: true, format: 'flac' });
  const bad = validateAudioFile({ name: 'd.ogg', size: 10, type: 'audio/ogg' }, MB);
  assert.equal(bad.ok, false);
  assert.equal(!bad.ok && bad.code, 'format');
});

test('validateAudioFile refuse les fichiers vides ou trop gros', () => {
  const empty = validateAudioFile({ name: 'a.wav', size: 0, type: '' }, MB);
  assert.equal(!empty.ok && empty.code, 'empty');
  const big = validateAudioFile({ name: 'a.wav', size: 2 * MB, type: '' }, MB);
  assert.equal(!big.ok && big.code, 'size');
});

test('detectFormat utilise le type MIME si l’extension manque', () => {
  assert.equal(detectFormat({ name: 'sans-extension', type: 'audio/flac' }), 'flac');
});

test('sniffFormat reconnaît les signatures binaires', () => {
  const wav = new Uint8Array(encodeWav([new Float32Array(10)], 44100));
  assert.equal(sniffFormat(wav), 'wav');
  assert.equal(sniffFormat(new TextEncoder().encode('fLaC....')), 'flac');
  assert.equal(sniffFormat(new TextEncoder().encode('ID3....')), 'mp3');
  assert.equal(sniffFormat(new Uint8Array([0xff, 0xfb, 0x90, 0x00])), 'mp3');
  assert.equal(sniffFormat(new TextEncoder().encode('OggS....')), null);
});

test('parseAudioHeader lit un WAV (fréquence, canaux, résolution, durée)', () => {
  const sr = 22050;
  const data = [new Float32Array(sr * 2), new Float32Array(sr * 2)];
  const meta = parseAudioHeader(new Uint8Array(encodeWav(data, sr)), 'wav');
  assert.equal(meta.sampleRate, sr);
  assert.equal(meta.channels, 2);
  assert.equal(meta.bitDepth, 16);
  assert.ok(meta.duration && Math.abs(meta.duration - 2) < 1e-6);
});

test('parseAudioHeader lit les tags ID3v2.3 et l’en-tête MPEG', () => {
  const frame = (id: string, text: string) => {
    const body = new Uint8Array([3, ...new TextEncoder().encode(text)]);
    const h = new Uint8Array(10);
    h.set(new TextEncoder().encode(id), 0);
    new DataView(h.buffer).setUint32(4, body.length);
    return new Uint8Array([...h, ...body]);
  };
  const frames = new Uint8Array([...frame('TIT2', 'Mon titre'), ...frame('TPE1', 'Mon artiste')]);
  const size = frames.length;
  const header = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
  const mpeg = new Uint8Array([0xff, 0xfb, 0x90, 0x44]); // MPEG1 L3, 128 kb/s, 44,1 kHz, stéréo
  const bytes = new Uint8Array([...header, ...frames, ...mpeg]);
  const meta = parseAudioHeader(bytes, 'mp3');
  assert.equal(meta.title, 'Mon titre');
  assert.equal(meta.artist, 'Mon artiste');
  assert.equal(meta.bitrateKbps, 128);
  assert.equal(meta.sampleRate, 44100);
  assert.equal(meta.channels, 2);
});

test('parseAudioHeader lit le STREAMINFO FLAC', () => {
  const b = new Uint8Array(4 + 4 + 34);
  b.set(new TextEncoder().encode('fLaC'), 0);
  b[4] = 0x80; // dernier bloc, type 0
  b[7] = 34;
  const body = 8;
  // sample rate 44100 (20 bits) | canaux-1 = 1 (3 bits) | bits-1 = 15 (5 bits) | total = 441000 (36 bits)
  const sr = 44100;
  b[body + 10] = (sr >> 12) & 0xff;
  b[body + 11] = (sr >> 4) & 0xff;
  b[body + 12] = ((sr & 0x0f) << 4) | (1 << 1) | (15 >> 4);
  b[body + 13] = ((15 & 0x0f) << 4) | 0;
  new DataView(b.buffer).setUint32(body + 14, 441000);
  const meta = parseAudioHeader(b, 'flac');
  assert.equal(meta.sampleRate, 44100);
  assert.equal(meta.channels, 2);
  assert.equal(meta.bitDepth, 16);
  assert.equal(meta.duration, 10);
});

test('titleFromFileName nettoie le nom', () => {
  assert.equal(titleFromFileName('01 - mon_titre.mp3'), 'mon titre');
  assert.equal(titleFromFileName('.wav'), 'Sans titre');
});
