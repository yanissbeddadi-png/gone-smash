/**
 * Moteur de lecture d'un projet.
 *
 * - L'élément <audio> « original » est l'horloge maîtresse (HTMLAudioElement natif).
 * - En mode « stems », les stems réels (démo synthétisée aujourd'hui, fichiers du
 *   backend demain) sont joués par des éléments synchronisés sur l'horloge maîtresse ;
 *   l'original continue de tourner à volume nul pour garder l'horloge.
 * - L'état est exposé via subscribe/getState (useSyncExternalStore côté React).
 */
import type { AudioSource, LaneKind, StemKind } from '@/types';
import { isLaneAudible, type LaneState, type PlaybackSource } from '@/lib/mixing';
import { acquireAudio } from './audio-source';

export type { LaneState, PlaybackSource };

export interface EngineState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error?: string;
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  rate: number;
  selection: { start: number; end: number } | null;
  loop: boolean;
  source: PlaybackSource;
  stemsAvailable: boolean;
  stemsStatus: 'idle' | 'loading' | 'ready' | 'error';
  lanes: Record<LaneKind, LaneState>;
  peaks: number[] | null;
  stemPeaks: Partial<Record<StemKind, number[]>>;
  /** Extrait en cours de lecture (s'arrête automatiquement à `end`). */
  excerpt: { start: number; end: number; lane: LaneKind } | null;
}

const STEMS: StemKind[] = ['vocals', 'drums', 'bass', 'other'];
const defaultLane = (): LaneState => ({ muted: false, solo: false, volume: 1 });

export function initialEngineState(): EngineState {
  return {
    status: 'idle',
    playing: false,
    currentTime: 0,
    duration: 0,
    volume: 0.9,
    muted: false,
    rate: 1,
    selection: null,
    loop: false,
    source: 'original',
    stemsAvailable: false,
    stemsStatus: 'idle',
    lanes: { original: defaultLane(), vocals: defaultLane(), drums: defaultLane(), bass: defaultLane(), other: defaultLane() },
    peaks: null,
    stemPeaks: {},
    excerpt: null,
  };
}

export class AudioEngine {
  private state: EngineState = initialEngineState();
  private listeners = new Set<() => void>();
  private master: HTMLAudioElement | null = null;
  private stems: Partial<Record<StemKind, HTMLAudioElement>> = {};
  private releases: (() => void)[] = [];
  private raf = 0;
  private source: AudioSource | null = null;
  private savedLanes: { lanes: Record<LaneKind, LaneState>; source: PlaybackSource } | null = null;
  private destroyed = false;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = () => this.state;

  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  load(source: AudioSource, opts: { duration: number; stemsAvailable: boolean }) {
    this.source = source;
    this.set({ status: 'loading', duration: opts.duration, stemsAvailable: opts.stemsAvailable });
    const { promise, release } = acquireAudio(source, 'mix');
    this.releases.push(release);
    promise
      .then((res) => {
        if (this.destroyed) return;
        const el = new Audio();
        el.preload = 'auto';
        el.src = res.url;
        el.volume = this.state.volume;
        el.addEventListener('loadedmetadata', () => this.set({ duration: el.duration || this.state.duration, status: 'ready' }));
        el.addEventListener('play', () => {
          this.set({ playing: true });
          this.loop();
        });
        el.addEventListener('pause', () => {
          this.set({ playing: false, currentTime: el.currentTime });
          this.forEachStem((s) => s.pause());
        });
        el.addEventListener('ended', () => this.set({ playing: false, excerpt: null }));
        el.addEventListener('seeked', () => this.set({ currentTime: el.currentTime }));
        el.addEventListener('error', () => this.set({ status: 'error', error: 'Lecture impossible : le fichier n’a pas pu être chargé.' }));
        this.master = el;
        if (res.peaks) this.set({ peaks: res.peaks });
        if (el.readyState >= 1) this.set({ status: 'ready', duration: el.duration });
      })
      .catch((e: unknown) => {
        if (this.destroyed) return;
        this.set({ status: 'error', error: e instanceof Error ? e.message : 'Audio indisponible.' });
      });
  }

  private stemsPromise: Promise<boolean> | null = null;

  /** Charge les stems réels (si disponibles). Appels concurrents : même promesse. */
  loadStems(): Promise<boolean> {
    if (!this.source || !this.state.stemsAvailable) return Promise.resolve(false);
    if (this.stemsPromise) return this.stemsPromise;
    const source = this.source;
    this.set({ stemsStatus: 'loading' });
    this.stemsPromise = Promise.all(
      STEMS.map((kind) => {
        const { promise, release } = acquireAudio(source, kind);
        this.releases.push(release);
        return promise.then((r) => [kind, r] as const);
      }),
    )
      .then((results) => {
        if (this.destroyed) return false;
        const stemPeaks: Partial<Record<StemKind, number[]>> = {};
        results.forEach(([kind, r]) => {
          const el = new Audio();
          el.preload = 'auto';
          el.src = r.url;
          this.stems[kind] = el;
          if (r.peaks) stemPeaks[kind] = r.peaks;
        });
        this.set({ stemsStatus: 'ready', stemPeaks });
        this.applyGains();
        return true;
      })
      .catch(() => {
        this.stemsPromise = null;
        this.set({ stemsStatus: 'error' });
        return false;
      });
    return this.stemsPromise;
  }

  private forEachStem(fn: (el: HTMLAudioElement, kind: StemKind) => void) {
    STEMS.forEach((k) => {
      const el = this.stems[k];
      if (el) fn(el, k);
    });
  }

  private applyGains() {
    const { lanes, source, volume, muted } = this.state;
    const master = this.master;
    const stemsLive = source === 'stems' && this.state.stemsStatus === 'ready';
    if (master) {
      master.muted = muted;
      master.volume = !stemsLive && isLaneAudible(lanes, 'original', 'original') ? volume * lanes.original.volume : 0;
    }
    this.forEachStem((el, k) => {
      el.muted = muted;
      el.volume = stemsLive && isLaneAudible(lanes, k, 'stems') ? Math.min(1, volume * lanes[k].volume) : 0;
      el.playbackRate = this.state.rate;
      if (stemsLive && master && !master.paused && el.paused) {
        el.currentTime = master.currentTime;
        void el.play().catch(() => undefined);
      }
      if (!stemsLive && !el.paused) el.pause();
    });
  }

  private loop = () => {
    cancelAnimationFrame(this.raf);
    const tick = () => {
      const m = this.master;
      if (!m || m.paused) return;
      const t = m.currentTime;
      const { selection, loop, excerpt } = this.state;
      if (excerpt && t >= excerpt.end) {
        this.endExcerpt();
        return;
      }
      if (loop && selection && t >= selection.end) {
        this.seek(selection.start);
      }
      if (this.state.source === 'stems') {
        this.forEachStem((el) => {
          if (!el.paused && Math.abs(el.currentTime - t) > 0.06) el.currentTime = t;
        });
      }
      if (Math.abs(t - this.state.currentTime) > 0.03) this.set({ currentTime: t });
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  };

  async play() {
    const m = this.master;
    if (!m) return;
    if (this.state.loop && this.state.selection && (m.currentTime < this.state.selection.start || m.currentTime >= this.state.selection.end)) {
      m.currentTime = this.state.selection.start;
    }
    try {
      await m.play();
      this.applyGains();
    } catch {
      this.set({ error: 'Le navigateur a bloqué la lecture. Cliquez à nouveau sur Lecture.' });
    }
  }

  pause() {
    this.master?.pause();
  }

  toggle() {
    if (this.master?.paused === false) this.pause();
    else void this.play();
  }

  seek(t: number) {
    const m = this.master;
    const time = Math.max(0, Math.min(this.state.duration || m?.duration || 0, t));
    if (m) m.currentTime = time;
    this.forEachStem((el) => (el.currentTime = time));
    this.set({ currentTime: time });
  }

  skip(delta: number) {
    this.seek((this.master?.currentTime ?? this.state.currentTime) + delta);
  }

  setVolume(v: number) {
    this.set({ volume: Math.max(0, Math.min(1, v)), muted: false });
    this.applyGains();
  }

  toggleMute() {
    this.set({ muted: !this.state.muted });
    this.applyGains();
  }

  setRate(rate: number) {
    if (this.master) this.master.playbackRate = rate;
    this.set({ rate });
    this.applyGains();
  }

  setSelection(sel: { start: number; end: number } | null) {
    if (sel && sel.end - sel.start < 0.2) sel = null;
    this.set({ selection: sel, loop: sel ? this.state.loop : false });
  }

  toggleLoop() {
    if (!this.state.selection) return;
    this.set({ loop: !this.state.loop });
  }

  async setSource(source: PlaybackSource) {
    if (source === 'stems') {
      const ok = await this.loadStems();
      if (!ok) return;
    }
    this.set({ source });
    this.applyGains();
  }

  async setLane(kind: LaneKind, patch: Partial<LaneState>) {
    const lanes = { ...this.state.lanes, [kind]: { ...this.state.lanes[kind], ...patch } };
    this.set({ lanes });
    if (kind !== 'original' && (patch.solo !== undefined || patch.muted !== undefined) && this.state.source !== 'stems') {
      await this.setSource('stems');
    } else if (kind === 'original' && patch.solo) {
      await this.setSource('original');
    }
    this.applyGains();
  }

  /** Lit un extrait ; sur une piste séparée, la met en solo le temps de l'extrait. */
  async playExcerpt(start: number, end: number, lane: LaneKind) {
    this.savedLanes = this.savedLanes ?? { lanes: this.state.lanes, source: this.state.source };
    if (lane !== 'original' && this.state.stemsAvailable) {
      const ok = await this.loadStems();
      if (ok) {
        const lanes = { ...this.state.lanes };
        (Object.keys(lanes) as LaneKind[]).forEach((k) => (lanes[k] = { ...lanes[k], solo: k === lane }));
        this.set({ lanes, source: 'stems' });
      }
    }
    this.set({ excerpt: { start, end, lane } });
    this.seek(start);
    await this.play();
  }

  endExcerpt() {
    this.pause();
    if (this.savedLanes) {
      this.set({ lanes: this.savedLanes.lanes, source: this.savedLanes.source });
      this.savedLanes = null;
    }
    this.set({ excerpt: null });
    this.applyGains();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.master?.pause();
    this.master?.removeAttribute('src');
    this.forEachStem((el) => {
      el.pause();
      el.removeAttribute('src');
    });
    this.releases.forEach((r) => r());
    this.releases = [];
    this.listeners.clear();
  }
}
