/**
 * Synthèse de l'audio de DÉMONSTRATION dans le navigateur (OfflineAudioContext).
 *
 * Chaque projet de démo possède un profil (tempo, tonalité, grilles, instruments
 * actifs par section). On en rend quatre stems réels — batterie, basse, autres,
 * « voix » (synthé formantique qui tient lieu de voix) — puis leur somme.
 * Ainsi le lecteur, les stems et la structure affichée correspondent réellement.
 */
import type { DemoProfile, SynthStyle } from '@/data/mock/profiles';
import type { SectionKind, StemKind } from '@/types';

export const SYNTH_SAMPLE_RATE = 22050;

const NOTE: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

export function parseChord(name: string): { root: number; intervals: number[] } {
  const match = /^([A-G][#b]?)(.*)$/.exec(name);
  const root = NOTE[match?.[1] ?? 'C'] ?? 0;
  const q = match?.[2] ?? '';
  let intervals = [0, 4, 7];
  if (q.startsWith('maj7')) intervals = [0, 4, 7, 11];
  else if (q.startsWith('m9')) intervals = [0, 3, 7, 10, 14];
  else if (q.startsWith('m7')) intervals = [0, 3, 7, 10];
  else if (q.startsWith('m')) intervals = [0, 3, 7];
  else if (q.startsWith('7')) intervals = [0, 4, 7, 10];
  return { root, intervals };
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface Bar {
  start: number;
  kind: SectionKind;
  chord: { root: number; intervals: number[] };
  nextChord: { root: number; intervals: number[] };
  indexInSection: number;
  sectionBars: number;
  energy: number;
}

const ENERGY: Record<SectionKind, number> = {
  intro: 0.35, verse: 0.6, pre_chorus: 0.7, chorus: 0.85, bridge: 0.45, drop: 1, breakdown: 0.4, outro: 0.3,
};

function buildBars(p: DemoProfile): Bar[] {
  const barLen = (4 * 60) / p.bpm;
  const bars: Bar[] = [];
  let t = 0;
  p.sections.forEach((s) => {
    const chords = (p.chords[s.kind] ?? p.chords.verse ?? ['C']).map(parseChord);
    for (let i = 0; i < s.bars; i++) {
      bars.push({
        start: t,
        kind: s.kind,
        chord: chords[i % chords.length]!,
        nextChord: chords[(i + 1) % chords.length]!,
        indexInSection: i,
        sectionBars: s.bars,
        energy: ENERGY[s.kind],
      });
      t += barLen;
    }
  });
  return bars;
}

function isActive(p: DemoProfile, stem: StemKind, kind: SectionKind, name?: RegExp): boolean {
  return p.instruments.some((i) => i.stem === stem && i.activeIn.includes(kind) && (!name || name.test(i.name)));
}

function envGain(ctx: BaseAudioContext, dest: AudioNode, t: number, peak: number, attack: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(dest);
  return g;
}

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    d[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  return buf;
}

/* ------------------------------ Batterie ------------------------------ */

function drumPattern(style: SynthStyle, kind: SectionKind) {
  switch (style) {
    case 'trap':
      return { kick: [0, 10], snare: [8], hats: kind === 'chorus' ? 1 : 2, swing: 0 };
    case 'house':
      return { kick: [0, 4, 8, 12], snare: [4, 12], hats: 2, swing: 0, open: [2, 6, 10, 14] };
    case 'soul':
      return { kick: [0, 7, 10], snare: [4, 12], hats: 2, swing: 0.16 };
    case 'boombap':
      return { kick: [0, 3, 10], snare: [4, 12], hats: 2, swing: 0.2 };
  }
}

type OneShot = 'kick' | 'snare' | 'hat' | 'open';

/** Rend une fois chaque son de batterie (quelques centaines de ms) dans un mini contexte. */
async function renderOneShots(p: DemoProfile, sampleRate: number): Promise<Record<OneShot, Float32Array>> {
  const render = async (fn: (ctx: OfflineAudioContext, out: AudioNode) => void, seconds: number) => {
    const ctx = new OfflineAudioContext(1, Math.ceil(seconds * sampleRate), sampleRate);
    fn(ctx, ctx.destination);
    return (await ctx.startRendering()).getChannelData(0);
  };
  const noise = (ctx: OfflineAudioContext, out: AudioNode, type: BiquadFilterType, freq: number, decay: number) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    src.connect(f);
    f.connect(envGain(ctx, out, 0, 1, 0.002, decay));
    src.start(0);
  };
  const [kick, snare, hat, open] = await Promise.all([
    render((ctx, out) => {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(140, 0);
      o.frequency.exponentialRampToValueAtTime(44, 0.11);
      o.connect(envGain(ctx, out, 0, 1, 0.003, p.style === 'house' ? 0.3 : 0.25));
      o.start(0);
    }, 0.4),
    render((ctx, out) => {
      noise(ctx, out, 'bandpass', p.style === 'house' ? 1300 : 1900, 0.16);
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = 190;
      o.connect(envGain(ctx, out, 0, 0.5, 0.002, 0.08));
      o.start(0);
    }, 0.25),
    render((ctx, out) => noise(ctx, out, 'highpass', 7000, 0.035), 0.08),
    render((ctx, out) => noise(ctx, out, 'highpass', 6000, 0.16), 0.22),
  ]);
  return { kick: kick!, snare: snare!, hat: hat!, open: open! };
}

/** Batterie : placement des one-shots directement dans le tampon (rapide, sans graphe audio). */
async function renderDrums(p: DemoProfile, bars: Bar[], length: number, sampleRate: number): Promise<Float32Array> {
  const shots = await renderOneShots(p, sampleRate);
  const out = new Float32Array(length);
  const add = (shot: OneShot, t: number, gain: number) => {
    const data = shots[shot];
    const start = Math.round(t * sampleRate);
    const end = Math.min(length, start + data.length);
    for (let i = start; i < end; i++) out[i]! += (data[i - start] ?? 0) * gain;
  };
  const step = 60 / p.bpm / 4;
  bars.forEach((bar) => {
    if (!isActive(p, 'drums', bar.kind)) return;
    const pat = drumPattern(p.style, bar.kind);
    const lastBarOfSection = bar.indexInSection === bar.sectionBars - 1;
    const hasSnare = isActive(p, 'drums', bar.kind, /snare|clap|kick et snare|batterie/i);
    const hasKick = isActive(p, 'drums', bar.kind, /kick|batterie/i);
    const hasHats = isActive(p, 'drums', bar.kind, /hat|batterie|kick et snare/i);
    const at = (s: number) => bar.start + s * step + (s % 2 === 1 ? pat.swing * step : 0);
    for (let s = 0; s < 16; s++) {
      if (lastBarOfSection && s >= 12 && p.style !== 'house') continue; // coupure avant la section suivante
      if (hasKick && pat.kick.includes(s)) add('kick', at(s), 0.9);
      if (hasSnare && pat.snare.includes(s)) add('snare', at(s), 0.55);
      if (hasHats && s % pat.hats === 0) add('hat', at(s), s % 4 === 0 ? 0.18 : 0.11);
      if (hasHats && pat.open?.includes(s)) add('open', at(s), 0.12);
    }
    // roulement de hi-hats en triolets (trap) toutes les 4 mesures
    if (p.style === 'trap' && hasHats && bar.indexInSection % 4 === 3) {
      for (let k = 0; k < 6; k++) add('hat', bar.start + 12 * step + (k * 4 * step) / 6, 0.1);
    }
  });
  return out;
}

/* -------------------------------- Basse ------------------------------- */

function renderBass(ctx: OfflineAudioContext, p: DemoProfile, bars: Bar[], out: AudioNode) {
  const step = 60 / p.bpm / 4;
  const barLen = step * 16;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = p.style === 'house' ? 420 : 650;
  lp.connect(out);
  bars.forEach((bar) => {
    if (!isActive(p, 'bass', bar.kind)) return;
    const root = 28 + ((bar.chord.root + 12 - 4) % 12); // E1..D#2, classe de hauteur conservée
    if (p.style === 'trap') {
      // 808 tenue avec glissando vers l'accord suivant
      const o = ctx.createOscillator();
      o.type = 'sine';
      const nextRoot = 28 + ((bar.nextChord.root + 12 - 4) % 12);
      o.frequency.setValueAtTime(hz(root), bar.start);
      o.frequency.setValueAtTime(hz(root), bar.start + barLen * 0.82);
      o.frequency.exponentialRampToValueAtTime(hz(nextRoot), bar.start + barLen * 0.95);
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i / 255) * 2 - 1;
        curve[i] = Math.tanh(x * 2.2);
      }
      shaper.curve = curve;
      o.connect(shaper);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, bar.start);
      g.gain.exponentialRampToValueAtTime(0.7, bar.start + 0.01);
      g.gain.setValueAtTime(0.6, bar.start + barLen * 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, bar.start + barLen * 0.99);
      shaper.connect(g);
      g.connect(lp);
      o.start(bar.start);
      o.stop(bar.start + barLen);
      return;
    }
    const steps = p.style === 'house' ? [2, 6, 10, 14] : p.style === 'soul' ? [0, 6, 10, 14] : [0, 7, 10];
    steps.forEach((s, k) => {
      const t = bar.start + s * step;
      const interval = p.style === 'house' ? 0 : [0, 7, 12, 10][k % 4] ?? 0;
      const o = ctx.createOscillator();
      o.type = p.style === 'house' ? 'sawtooth' : 'triangle';
      o.frequency.value = hz(root + interval);
      o.connect(envGain(ctx, lp, t, p.style === 'house' ? 0.45 : 0.6, 0.008, step * (p.style === 'house' ? 1.6 : 2.8)));
      o.start(t);
      o.stop(t + step * 3.2);
    });
  });
}

/* ---------------------------- Autres (harmonie) ---------------------------- */

function renderOther(ctx: OfflineAudioContext, p: DemoProfile, bars: Bar[], out: AudioNode) {
  const step = 60 / p.bpm / 4;
  const barLen = step * 16;
  // Un seul filtre automatisé (un filtre par mesure coûterait très cher au rendu).
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1200;
  lp.connect(out);
  bars.forEach((bar) => {
    if (!isActive(p, 'other', bar.kind)) return;
    const base = 57 + ((bar.chord.root + 12 - 9) % 12);
    const notes = bar.chord.intervals.slice(0, 4).map((i) => base + i);
    const openness = bar.kind === 'intro' || bar.kind === 'outro' ? bar.indexInSection / bar.sectionBars : 1;
    lp.frequency.setValueAtTime(500 + 2200 * bar.energy * (0.3 + 0.7 * openness), bar.start);

    if (p.style === 'soul' || p.style === 'boombap') {
      // « Rhodes » / piano : accords sur les temps 1 et 3 (boombap : boucle syncopée)
      const hits = p.style === 'soul' ? [0, 8] : [0, 6, 10];
      hits.forEach((s) => {
        const t = bar.start + s * step;
        notes.forEach((n) => {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.value = hz(n);
          const o2 = ctx.createOscillator();
          o2.type = 'triangle';
          o2.frequency.value = hz(n + 12);
          const g = envGain(ctx, lp, t, 0.09, 0.01, step * 7);
          o.connect(g);
          const g2 = ctx.createGain();
          g2.gain.value = 0.25;
          o2.connect(g2);
          g2.connect(g);
          o.start(t);
          o2.start(t);
          o.stop(t + step * 8);
          o2.stop(t + step * 8);
        });
      });
      if (p.style === 'soul' && bar.kind === 'chorus') {
        notes.slice(0, 3).forEach((n) => {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = hz(n + 12);
          o.connect(envGain(ctx, lp, bar.start, 0.03, barLen * 0.3, barLen * 0.65));
          o.start(bar.start);
          o.stop(bar.start + barLen);
        });
      }
      return;
    }

    // Nappe : deux oscillateurs désaccordés par note
    notes.forEach((n) => {
      [-6, 6].forEach((detune) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz(n);
        o.detune.value = detune;
        o.connect(envGain(ctx, lp, bar.start, 0.035, barLen * 0.25, barLen * 0.8));
        o.start(bar.start);
        o.stop(bar.start + barLen * 1.08);
      });
    });
    // Arpège (house, drop) ou pluck (trap, refrain)
    const arp = (p.style === 'house' && isActive(p, 'other', bar.kind, /arp/i)) || (p.style === 'trap' && isActive(p, 'other', bar.kind, /pluck/i));
    if (arp) {
      const every = p.style === 'house' ? 1 : 2;
      for (let s = 0; s < 16; s += every) {
        const t = bar.start + s * step;
        const n = (notes[(s / every) % notes.length] ?? base) + 12;
        const o = ctx.createOscillator();
        o.type = p.style === 'house' ? 'square' : 'triangle';
        o.frequency.value = hz(n);
        o.connect(envGain(ctx, lp, t, 0.06, 0.004, step * 1.4));
        o.start(t);
        o.stop(t + step * 2);
      }
    }
  });
}

/* ------------------------- « Voix » (synthé formantique) ------------------------- */

function renderVocals(ctx: OfflineAudioContext, p: DemoProfile, bars: Bar[], out: AudioNode) {
  const step = 60 / p.bpm / 4;
  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass';
  f1.frequency.value = 750;
  f1.Q.value = 6;
  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass';
  f2.frequency.value = 1250;
  f2.Q.value = 8;
  const gF2 = ctx.createGain();
  gF2.gain.value = 0.6;
  f1.connect(out);
  f2.connect(gF2);
  gF2.connect(out);
  const register = p.style === 'trap' || p.style === 'boombap' ? 55 : p.style === 'house' ? 69 : 62;

  bars.forEach((bar) => {
    if (!isActive(p, 'vocals', bar.kind)) return;
    const sung = bar.kind === 'chorus' || bar.kind === 'bridge' || bar.kind === 'pre_chorus' || p.style === 'soul' || p.style === 'house';
    const tones = bar.chord.intervals.map((i) => register + ((bar.chord.root + i + 12 - (register % 12)) % 12));
    const phraseRest = bar.indexInSection % 2 === 1;
    const rhythm = sung
      ? p.style === 'house'
        ? [0, 3, 6, 8, 11]
        : phraseRest ? [0, 4] : [0, 3, 6, 10]
      : phraseRest ? [0, 1, 2, 3, 5, 6, 8, 9] : [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 13, 14];
    rhythm.forEach((s, k) => {
      const t = bar.start + s * step;
      const next = rhythm[k + 1] ?? (phraseRest ? 12 : 16);
      const dur = Math.max(step * 0.7, (next - s) * step * (sung ? 0.95 : 0.7));
      const n = tones[(k * (sung ? 1 : 2) + bar.indexInSection) % tones.length] ?? register;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(n);
      if (sung) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.2;
        const depth = ctx.createGain();
        depth.gain.value = 9;
        lfo.connect(depth);
        depth.connect(o.detune);
        lfo.start(t);
        lfo.stop(t + dur + 0.05);
      }
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(sung ? 0.5 : 0.42, t + 0.02);
      g.gain.setValueAtTime(sung ? 0.42 : 0.3, t + dur * 0.8);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(f1);
      g.connect(f2);
      o.start(t);
      o.stop(t + dur + 0.02);
    });
  });
}

/* ------------------------------ Rendu ------------------------------ */

const STEM_GAIN: Record<StemKind, number> = { drums: 0.75, bass: 0.62, other: 0.5, vocals: 0.55 };
type GraphRenderer = (ctx: OfflineAudioContext, p: DemoProfile, bars: Bar[], out: AudioNode) => void;
const renderers: Record<Exclude<StemKind, 'drums'>, GraphRenderer> = {
  bass: renderBass,
  other: renderOther,
  vocals: renderVocals,
};

/**
 * Rendu d'un stem par blocs de mesures : les nœuds d'un bloc ne sont créés qu'au moment
 * où le rendu l'atteint (OfflineAudioContext.suspend), puis déconnectés. Sans cela,
 * des milliers de nœuds programmés seraient traités pendant toute la durée du rendu.
 */
async function renderGraphStem(kind: Exclude<StemKind, 'drums'>, p: DemoProfile, bars: Bar[], length: number, sampleRate: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, length, sampleRate);
  const master = ctx.createGain();
  master.gain.value = STEM_GAIN[kind];
  master.connect(ctx.destination);
  const CHUNK = 4;
  const chunks: Bar[][] = [];
  for (let i = 0; i < bars.length; i += CHUNK) chunks.push(bars.slice(i, i + CHUNK));
  const live: GainNode[] = [];
  const schedule = (idx: number) => {
    const g = ctx.createGain();
    g.connect(master);
    renderers[kind](ctx, p, chunks[idx] ?? [], g);
    live.push(g);
    if (live.length > 3) live.shift()?.disconnect();
  };
  schedule(0);
  const quantum = 128 / sampleRate;
  let lastT = 0;
  for (let idx = 1; idx < chunks.length; idx++) {
    const start = chunks[idx]?.[0]?.start ?? 0;
    const t = Math.floor(Math.max(0, start - 0.25) / quantum) * quantum;
    if (t <= lastT || t * sampleRate >= length) {
      schedule(idx);
      continue;
    }
    lastT = t;
    void ctx.suspend(t).then(() => {
      schedule(idx);
      void ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  return buf.getChannelData(0);
}

export interface SynthResult {
  sampleRate: number;
  stems: Record<StemKind, Float32Array>;
  mix: Float32Array;
}

export async function renderDemoTrack(p: DemoProfile, sampleRate = SYNTH_SAMPLE_RATE): Promise<SynthResult> {
  const bars = buildBars(p);
  const duration = (bars.length * 4 * 60) / p.bpm;
  const length = Math.ceil(duration * sampleRate);
  const kinds: StemKind[] = ['drums', 'bass', 'other', 'vocals'];
  const rendered = await Promise.all(
    kinds.map(async (kind) => {
      if (kind === 'drums') {
        const d = await renderDrums(p, bars, length, sampleRate);
        for (let i = 0; i < length; i++) d[i]! *= STEM_GAIN.drums;
        return [kind, d] as const;
      }
      const data = await renderGraphStem(kind, p, bars, length, sampleRate);
      return [kind, data] as const;
    }),
  );
  const stems = Object.fromEntries(rendered) as Record<StemKind, Float32Array>;
  const mix = new Float32Array(length);
  for (const kind of kinds) {
    const d = stems[kind];
    for (let i = 0; i < length; i++) mix[i]! += d[i] ?? 0;
  }
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(mix[i] ?? 0));
  const norm = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < length; i++) mix[i]! *= norm;
  for (const kind of kinds) {
    const d = stems[kind];
    for (let i = 0; i < length; i++) d[i]! *= norm;
  }
  return { sampleRate, stems, mix };
}
