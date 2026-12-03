/**
 * Mesures objectives sur un signal PCM — fonctions pures (testées).
 * Ces valeurs sont réellement calculées à partir du fichier : ce ne sont pas des démos.
 */

export function toDb(linear: number): number {
  return linear > 0 ? 20 * Math.log10(linear) : -Infinity;
}

/** Enveloppe max-abs normalisée sur `buckets` colonnes. */
export function computePeaks(channels: Float32Array[], buckets: number): number[] {
  const first = channels[0];
  if (!first || first.length === 0 || buckets <= 0) return [];
  const len = first.length;
  const step = len / buckets;
  const out = new Array<number>(buckets).fill(0);
  let globalMax = 0;
  for (let i = 0; i < buckets; i++) {
    const start = Math.floor(i * step);
    const end = Math.min(len, Math.floor((i + 1) * step));
    let max = 0;
    // échantillonnage clairsemé sur les très longs buckets : précision suffisante pour l'affichage
    const stride = Math.max(1, Math.floor((end - start) / 512));
    for (const ch of channels) {
      for (let j = start; j < end; j += stride) {
        const v = Math.abs(ch[j] ?? 0);
        if (v > max) max = v;
      }
    }
    out[i] = max;
    if (max > globalMax) globalMax = max;
  }
  return globalMax > 0 ? out.map((v) => Math.round((v / globalMax) * 1000) / 1000) : out;
}

export interface SignalMeasurements {
  peakDbfs: number;
  rmsDbfs: number;
  crestDb: number;
  dynamicSpreadDb: number;
  stereoCorrelation: number | null;
  clippedRatio: number;
  energyCurve: { t: number; db: number }[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[idx] ?? 0;
}

/** Calcule crête, RMS, facteur de crête, dispersion dynamique, corrélation stéréo. */
export function measureSignal(
  channels: Float32Array[],
  sampleRate: number,
  opts: { windowSeconds?: number; curvePoints?: number } = {},
): SignalMeasurements {
  const first = channels[0];
  const empty: SignalMeasurements = {
    peakDbfs: -Infinity,
    rmsDbfs: -Infinity,
    crestDb: 0,
    dynamicSpreadDb: 0,
    stereoCorrelation: null,
    clippedRatio: 0,
    energyCurve: [],
  };
  if (!first || first.length === 0 || sampleRate <= 0) return empty;

  const len = first.length;
  let peak = 0;
  let sumSq = 0;
  let clipped = 0;
  for (const ch of channels) {
    for (let i = 0; i < len; i++) {
      const v = ch[i] ?? 0;
      const a = Math.abs(v);
      if (a > peak) peak = a;
      if (a >= 0.999) clipped++;
      sumSq += v * v;
    }
  }
  const rms = Math.sqrt(sumSq / (len * channels.length));

  // RMS court terme
  const win = Math.max(1, Math.floor((opts.windowSeconds ?? 0.4) * sampleRate));
  const windows: number[] = [];
  for (let start = 0; start < len; start += win) {
    const end = Math.min(len, start + win);
    let s = 0;
    for (const ch of channels) for (let i = start; i < end; i++) s += (ch[i] ?? 0) ** 2;
    windows.push(Math.sqrt(s / ((end - start) * channels.length)));
  }
  const dbWindows = windows.map(toDb).filter((v) => Number.isFinite(v) && v > -90);
  const sorted = [...dbWindows].sort((a, b) => a - b);
  const spread = sorted.length ? percentile(sorted, 0.95) - percentile(sorted, 0.1) : 0;

  // Courbe d'énergie ré-échantillonnée
  const points = Math.min(opts.curvePoints ?? 240, windows.length);
  const energyCurve: { t: number; db: number }[] = [];
  for (let i = 0; i < points; i++) {
    const a = Math.floor((i * windows.length) / points);
    const b = Math.max(a + 1, Math.floor(((i + 1) * windows.length) / points));
    let s = 0;
    for (let j = a; j < b; j++) s += (windows[j] ?? 0) ** 2;
    const db = toDb(Math.sqrt(s / (b - a)));
    energyCurve.push({ t: Math.round(((a * win) / sampleRate) * 100) / 100, db: Number.isFinite(db) ? Math.round(db * 10) / 10 : -90 });
  }

  // Corrélation stéréo
  let stereoCorrelation: number | null = null;
  const l = channels[0];
  const r = channels[1];
  if (l && r) {
    let lr = 0;
    let ll = 0;
    let rr = 0;
    const stride = Math.max(1, Math.floor(len / 2_000_000));
    for (let i = 0; i < len; i += stride) {
      const a = l[i] ?? 0;
      const c = r[i] ?? 0;
      lr += a * c;
      ll += a * a;
      rr += c * c;
    }
    stereoCorrelation = ll > 0 && rr > 0 ? Math.round((lr / Math.sqrt(ll * rr)) * 100) / 100 : 1;
  }

  const peakDb = toDb(peak);
  const rmsDb = toDb(rms);
  return {
    peakDbfs: Math.round(peakDb * 10) / 10,
    rmsDbfs: Math.round(rmsDb * 10) / 10,
    crestDb: Number.isFinite(peakDb - rmsDb) ? Math.round((peakDb - rmsDb) * 10) / 10 : 0,
    dynamicSpreadDb: Math.round(spread * 10) / 10,
    stereoCorrelation,
    clippedRatio: clipped / (len * channels.length),
    energyCurve,
  };
}
