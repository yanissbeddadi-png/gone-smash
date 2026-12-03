/**
 * Morceau synthétique de vérité terrain connue pour les tests e2e : batterie à `bpm` (grosse caisse,
 * caisse claire, charleston en croches) et cadences i–iv–V–i en La mineur (basse, accords). WAV 16 bits stéréo.
 */
const fs = require('node:fs');

function makeSongWav(file, { seconds = 30, bpm = 100, sr = 44100 } = {}) {
  const n = Math.floor(seconds * sr);
  const y = new Float32Array(n);
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  const add = (t0, len, fn) => {
    const i0 = Math.floor(t0 * sr);
    for (let i = 0; i < len * sr && i0 + i < n; i++) y[i0 + i] += fn(i / sr);
  };
  const beat = 60 / bpm;
  for (let k = 0, t = 0.5; t < seconds - 0.3; k++, t += beat) {
    if (k % 2 === 0) add(t, 0.25, (u) => Math.sin(2 * Math.PI * (50 * u + (100 / 30) * (1 - Math.exp(-30 * u)))) * Math.exp(-u / 0.08) * 0.9);
    else add(t, 0.18, (u) => rand() * Math.exp(-u / 0.04) * 0.55);
    for (const off of [0, beat / 2]) add(t + off, 0.05, (u) => rand() * Math.exp(-u / 0.01) * 0.2);
  }
  const midi = (m) => 440 * 2 ** ((m - 69) / 12);
  const tone = (f, u, d) => [0, 1, 2, 3, 4].reduce((s, h) => s + 0.6 ** h * Math.sin(2 * Math.PI * f * (h + 1) * u), 0) * Math.min(1, u / 0.02) * Math.min(1, (d - u) / 0.05);
  // La mineur : i (La), iv (Ré m), V (Mi majeur, sensible Sol♯), i — une mesure chacun.
  const chords = [[57, [0, 3, 7]], [62, [0, 3, 7]], [64, [0, 4, 7]], [57, [0, 3, 7]]];
  const bar = 4 * beat;
  for (let b = 0, t = 0; t < seconds - 0.2; b++, t += bar) {
    const [root, iv] = chords[b % chords.length];
    const d = Math.min(bar, seconds - t);
    for (const x of iv) add(t, d, (u) => 0.1 * tone(midi(root + x), u, d));
    add(t, d, (u) => 0.16 * tone(midi(root - 12), u, d));
  }
  let peak = 0;
  for (const v of y) peak = Math.max(peak, Math.abs(v));
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.round((y[i] / peak) * 0.8 * 32767);
    buf.writeInt16LE(v, 44 + i * 4);
    buf.writeInt16LE(v, 46 + i * 4);
  }
  fs.writeFileSync(file, buf);
}

module.exports = { makeSongWav };

if (require.main === module) makeSongWav(process.argv[2] || 'song.wav');
