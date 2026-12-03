'use client';

import { Info, Loader2, Maximize2, MousePointerClick, Repeat, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlayerHotkeys } from '@/components/audio/player-bar';
import { usePlayer, usePlayerState } from '@/components/audio/player-context';
import { useProjectContext } from '@/components/projects/project-context';
import { RequireAnalysis } from '@/components/projects/project-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Tooltip } from '@/components/ui/tooltip';
import { laneMeta, sectionColor } from '@/config/modules';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import { isLaneAudible } from '@/lib/mixing';
import type { LaneKind, MusicalEvent, ProjectAnalysis, StemKind } from '@/types';
import { BeatNav } from '@/components/reports/musical-analysis-card';
import { beatIndex, formatBpm } from '@/lib/music';
import { BeatCanvas } from './beat-canvas';
import { StudioSidePanel } from './studio-side-panel';
import { WaveCanvas } from './wave-canvas';

const HEADER_W = 184;
const LANE_H = 64;
const LANES: LaneKind[] = ['original', 'vocals', 'drums', 'bass', 'other'];

function tickStep(pps: number): number {
  const candidates = [1, 2, 5, 10, 15, 30, 60];
  return candidates.find((c) => c * pps >= 70) ?? 60;
}

function Playhead({ pps }: { pps: number }) {
  const t = usePlayerState((s) => s.currentTime);
  return <div className="pointer-events-none absolute inset-y-0 z-20 w-px bg-white shadow-[0_0_6px_rgba(255,255,255,0.7)]" style={{ left: HEADER_W + t * pps }} aria-hidden />;
}

function SelectionOverlay({ pps }: { pps: number }) {
  const sel = usePlayerState((s) => s.selection);
  const loop = usePlayerState((s) => s.loop);
  if (!sel) return null;
  return (
    <div
      className={cn('pointer-events-none absolute inset-y-0 z-10 border-x', loop ? 'border-accent bg-accent/15' : 'border-white/40 bg-white/[0.07]')}
      style={{ left: HEADER_W + sel.start * pps, width: (sel.end - sel.start) * pps }}
      aria-hidden
    />
  );
}

function LaneHeader({ lane, status }: { lane: LaneKind; status: 'real' | 'demo' | 'simulated' }) {
  const engine = usePlayer();
  const state = usePlayerState((s) => s.lanes[lane]);
  const lanes = usePlayerState((s) => s.lanes);
  const source = usePlayerState((s) => s.source);
  const stemsStatus = usePlayerState((s) => s.stemsStatus);
  const disabled = status === 'simulated';
  const audible = isLaneAudible(lanes, lane, source);
  const meta = laneMeta[lane];
  const reason = 'Séparation des sources non disponible sans backend : piste simulée, non jouable.';
  return (
    <div className="sticky left-0 z-30 flex shrink-0 flex-col justify-center gap-1.5 border-r border-line bg-bg-2 px-3" style={{ width: HEADER_W, height: LANE_H }}>
      <div className="flex items-center gap-2">
        <span className={cn('h-2 w-2 rounded-full', !audible && 'opacity-30')} style={{ background: meta.color }} />
        <span className={cn('truncate text-xs font-medium', audible ? 'text-fg' : 'text-fg-muted')}>{meta.label}</span>
        {status === 'simulated' && (
          <Tooltip content={reason} side="right">
            <Badge tone="demo">Simulé</Badge>
          </Tooltip>
        )}
        {status === 'demo' && lane !== 'original' && stemsStatus === 'loading' && <Loader2 size={11} className="animate-spin text-fg-faint" />}
      </div>
      <div className="flex items-center gap-1">
        <Tooltip content={disabled ? reason : state.muted ? 'Rétablir' : 'Muet'}>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={state.muted}
            aria-label={`${state.muted ? 'Rétablir' : 'Couper'} ${meta.label}`}
            onClick={() => void engine?.setLane(lane, { muted: !state.muted })}
            className={cn('h-5 w-6 rounded border font-mono text-[10px] font-semibold disabled:opacity-35', state.muted ? 'border-warning/60 bg-warning/20 text-warning' : 'border-line text-fg-muted hover:text-fg')}
          >
            M
          </button>
        </Tooltip>
        <Tooltip content={disabled ? reason : state.solo ? 'Retirer le solo' : 'Solo'}>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={state.solo}
            aria-label={`Solo ${meta.label}`}
            onClick={() => void engine?.setLane(lane, { solo: !state.solo })}
            className={cn('h-5 w-6 rounded border font-mono text-[10px] font-semibold disabled:opacity-35', state.solo ? 'border-accent/60 bg-accent/25 text-accent' : 'border-line text-fg-muted hover:text-fg')}
          >
            S
          </button>
        </Tooltip>
        <input
          type="range"
          min={0}
          max={1.5}
          step={0.01}
          disabled={disabled}
          value={state.volume}
          onChange={(e) => void engine?.setLane(lane, { volume: Number(e.target.value) })}
          aria-label={`Volume ${meta.label}`}
          className="ml-1 h-1 w-full min-w-0 accent-accent disabled:opacity-35"
        />
      </div>
    </div>
  );
}

function StudioContent({ a }: { a: ProjectAnalysis }) {
  const { project } = useProjectContext();
  const engine = usePlayer();
  const params = useSearchParams();
  const status = usePlayerState((s) => s.status);
  const playing = usePlayerState((s) => s.playing);
  const source = usePlayerState((s) => s.source);
  const stemsStatus = usePlayerState((s) => s.stemsStatus);
  const stemsAvailable = usePlayerState((s) => s.stemsAvailable);
  const enginePeaks = usePlayerState((s) => s.peaks);
  const stemPeaks = usePlayerState((s) => s.stemPeaks);
  const selection = usePlayerState((s) => s.selection);
  const loop = usePlayerState((s) => s.loop);
  const duration = a.overview.duration;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(900);
  const [zoom, setZoom] = useState(1); // 1 = ajusté à la largeur
  const [follow, setFollow] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState<MusicalEvent | null>(null);
  const dragRef = useRef<{ x: number; t: number; moved: boolean } | null>(null);
  // Grille rythmique réelle (backend) : affichée seulement si le moteur l'a calculée.
  const musical = project.track.source.kind === 'remote' ? project.backend?.musical : undefined;
  const beats = musical?.beats.status === 'completed' ? musical.beats : null;
  const [showGrid, setShowGrid] = useState(true);

  usePlayerHotkeys(a.structure.sections);
  const maxZoom = Math.max(1, Math.min(24, 16000 / Math.max(1, viewW)));
  useHotkeys({
    '+': () => setZoom((z) => Math.min(maxZoom, z * 1.5)),
    '=': () => setZoom((z) => Math.min(maxZoom, z * 1.5)),
    '-': () => setZoom((z) => Math.max(1, z / 1.5)),
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(Math.max(320, el.clientWidth - HEADER_W - 2)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Stems réels (démo synthétisée) chargés à l'ouverture du studio.
  useEffect(() => {
    if (engine && stemsAvailable) void engine.loadStems();
  }, [engine, stemsAvailable]);

  // Position initiale depuis l'URL (?t=…&event=…)
  const initial = useRef(false);
  useEffect(() => {
    if (initial.current || !engine || status !== 'ready') return;
    initial.current = true;
    const t = Number(params.get('t'));
    if (Number.isFinite(t) && t > 0) engine.seek(t);
    const ev = a.events.find((e) => e.id === params.get('event'));
    if (ev) setSelectedEvent(ev);
  }, [engine, status, params, a.events]);

  const pps = (viewW / duration) * zoom;
  const width = Math.ceil(duration * pps);

  // Suivi de la tête de lecture
  useEffect(() => {
    if (!engine || !follow || !playing) return;
    return engine.subscribe(() => {
      const el = scrollRef.current;
      if (!el) return;
      const x = engine.getState().currentTime * pps;
      if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - HEADER_W - 40) el.scrollLeft = Math.max(0, x - 40);
    });
  }, [engine, follow, playing, pps]);

  const peaksFor = (lane: LaneKind): number[] => {
    if (lane === 'original') return enginePeaks ?? project.local?.peaks ?? a.stems.flatMap(() => []);
    return stemPeaks[lane as StemKind] ?? a.stems.find((s) => s.kind === lane)?.peaks ?? [];
  };
  const laneStatus = (lane: LaneKind): 'real' | 'demo' | 'simulated' => (lane === 'original' ? 'real' : stemsAvailable ? 'demo' : 'simulated');

  const timeAt = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(duration, (clientX - rect.left - HEADER_W + el.scrollLeft) / pps));
  };

  const ticks = useMemo(() => {
    const step = tickStep(pps);
    return Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step);
  }, [pps, duration]);

  return (
    <div className="flex min-h-0 flex-col xl:flex-row">
      <div className="min-w-0 flex-1">
        {/* Barre d'outils */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-2.5 sm:px-6">
          <Segmented
            ariaLabel="Source de lecture"
            size="sm"
            value={source}
            onChange={(v) => void engine?.setSource(v)}
            options={[
              { value: 'original', label: 'Original' },
              { value: 'stems', label: stemsStatus === 'loading' ? 'Stems…' : 'Stems', disabled: !stemsAvailable, title: stemsAvailable ? 'Mixer les stems séparés' : 'Stems indisponibles : aucun moteur de séparation' },
            ]}
          />
          <div className="mx-1 h-5 w-px bg-line" />
          <Button variant="ghost" size="icon-sm" aria-label="Zoom arrière (−)" onClick={() => setZoom((z) => Math.max(1, z / 1.5))} disabled={zoom <= 1}>
            <ZoomOut size={15} />
          </Button>
          <input type="range" min={1} max={maxZoom} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom" className="h-1 w-24 accent-accent" />
          <Button variant="ghost" size="icon-sm" aria-label="Zoom avant (+)" onClick={() => setZoom((z) => Math.min(maxZoom, z * 1.5))} disabled={zoom >= maxZoom}>
            <ZoomIn size={15} />
          </Button>
          <Tooltip content="Ajuster à la largeur">
            <Button variant="ghost" size="icon-sm" aria-label="Ajuster à la largeur" onClick={() => setZoom(1)}>
              <Maximize2 size={14} />
            </Button>
          </Tooltip>
          <label className="ml-1 flex items-center gap-1.5 text-2xs text-fg-muted">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="accent-accent" /> Suivre la lecture
          </label>
          {beats && (
            <>
              <div className="mx-1 h-5 w-px bg-line" />
              <label className="flex items-center gap-1.5 text-2xs text-fg-muted">
                <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} className="accent-accent" /> Grille rythmique
              </label>
              <BeatNav times={beats.times} />
            </>
          )}
          <div className="ml-auto flex items-center gap-2">
            {selection ? (
              <>
                <span className="font-mono text-2xs text-fg-muted" aria-live="polite">
                  Sélection {formatTime(selection.start, { ms: true })} → {formatTime(selection.end, { ms: true })} ({(selection.end - selection.start).toFixed(1)} s)
                </span>
                <Button variant={loop ? 'primary' : 'outline'} size="sm" leftIcon={<Repeat size={13} />} aria-pressed={loop} onClick={() => engine?.toggleLoop()}>
                  Boucle
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Effacer la sélection" onClick={() => engine?.setSelection(null)}>
                  <X size={14} />
                </Button>
              </>
            ) : (
              <span className="hidden items-center gap-1.5 text-2xs text-fg-faint md:flex">
                <MousePointerClick size={12} /> Cliquer pour se placer · glisser pour sélectionner une zone
              </span>
            )}
          </div>
        </div>
        {!stemsAvailable && (
          <div className="flex items-center gap-2 border-b border-line-soft bg-warning/[0.04] px-4 py-2 text-2xs text-fg-muted sm:px-6">
            <Info size={12} className="shrink-0 text-warning" />
            Fichier importé : seule la piste originale est réelle. Aucun stem n’a été séparé (moteur de séparation prévu dans une prochaine version) ; les pistes affichées sont des silhouettes simulées.
          </div>
        )}

        {/* Pistes */}
        <div
          ref={scrollRef}
          className="relative overflow-x-auto overflow-y-hidden"
          onPointerDown={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest('[data-lane-header], button, input')) return;
            if (e.clientX - (scrollRef.current?.getBoundingClientRect().left ?? 0) < HEADER_W) return;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            dragRef.current = { x: e.clientX, t: timeAt(e.clientX), moved: false };
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
            if (d.moved) {
              const t = timeAt(e.clientX);
              engine?.setSelection({ start: Math.min(d.t, t), end: Math.max(d.t, t) });
            }
          }}
          onPointerUp={(e) => {
            const d = dragRef.current;
            dragRef.current = null;
            if (d && !d.moved) engine?.seek(timeAt(e.clientX));
          }}
          role="application"
          aria-label="Pistes du studio"
        >
          <div className="relative" style={{ width: HEADER_W + width }}>
            {/* Règle temporelle */}
            <div className="flex h-7 border-b border-line-soft">
              <div className="sticky left-0 z-30 shrink-0 border-r border-line bg-bg-2" style={{ width: HEADER_W }} />
              <div className="relative" style={{ width }}>
                {ticks.map((t) => (
                  <span key={t} className="absolute top-0 h-full border-l border-line-soft pl-1 pt-1.5 font-mono text-[10px] text-fg-faint" style={{ left: t * pps }}>
                    {formatTime(t)}
                  </span>
                ))}
              </div>
            </div>
            {/* Sections */}
            <div className="flex h-8 border-b border-line-soft">
              <div className="sticky left-0 z-30 flex shrink-0 items-center border-r border-line bg-bg-2 px-3 text-2xs font-medium text-fg-muted" style={{ width: HEADER_W }}>
                Sections
              </div>
              <div className="relative" style={{ width }}>
                {a.structure.sections.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => engine?.setSelection({ start: s.start, end: s.end })}
                    onDoubleClick={() => engine?.seek(s.start)}
                    title={`${s.label} — clic : sélectionner, double-clic : s’y placer`}
                    className="absolute inset-y-1 truncate rounded px-1.5 text-left text-[10px] font-medium text-white/90 hover:brightness-125"
                    style={{ left: s.start * pps + 1, width: Math.max(2, (s.end - s.start) * pps - 2), background: sectionColor[s.kind] }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            {/* Grille rythmique (temps détectés par le backend) */}
            {beats && showGrid && (
              <div className="flex h-7 border-b border-line-soft" data-testid="studio-beat-row">
                <div
                  className="sticky left-0 z-30 flex shrink-0 items-center justify-between gap-1 border-r border-line bg-bg-2 px-3 text-2xs font-medium text-fg-muted"
                  style={{ width: HEADER_W }}
                  title="Temps estimés par le moteur musical du backend (cliquer dans la rangée : temps le plus proche)"
                >
                  <span>Temps</span>
                  {musical?.tempo.bpm != null && <span className="font-mono text-[10px] text-fg-faint">≈ {formatBpm(musical.tempo.bpm)} BPM</span>}
                </div>
                <button
                  type="button"
                  className="relative block cursor-pointer"
                  style={{ width }}
                  aria-label={`Grille rythmique : ${beats.times.length} temps. Cliquer pour se placer sur le temps le plus proche.`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const i = beatIndex(beats.times, (e.clientX - rect.left) / pps);
                    if (i >= 0) engine?.seek(beats.times[i]!);
                  }}
                >
                  <BeatCanvas times={beats.times} strengths={beats.strengths} pps={pps} width={width} height={28} mode="ticks" />
                </button>
              </div>
            )}
            {/* Événements */}
            <div className="flex h-7 border-b border-line-soft">
              <div className="sticky left-0 z-30 flex shrink-0 items-center border-r border-line bg-bg-2 px-3 text-2xs font-medium text-fg-muted" style={{ width: HEADER_W }}>
                Événements
              </div>
              <div className="relative" style={{ width }}>
                {a.events.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => {
                      setSelectedEvent(e);
                      engine?.seek(e.start);
                    }}
                    title={`${formatTime(e.start)} — ${e.title}`}
                    aria-label={`${e.title} à ${formatTime(e.start)}`}
                    className={cn('absolute top-1.5 h-3.5 w-3.5 -translate-x-1/2 rotate-45 rounded-[2px] border', selectedEvent?.id === e.id ? 'z-10 border-white bg-violet' : 'border-violet/60 bg-violet/35 hover:bg-violet/70')}
                    style={{ left: e.start * pps }}
                  />
                ))}
              </div>
            </div>
            {/* Pistes audio */}
            {LANES.map((lane) => (
              <div key={lane} className="flex border-b border-line-soft">
                <div data-lane-header>
                  <LaneHeader lane={lane} status={laneStatus(lane)} />
                </div>
                <div className="relative bg-bg-3/60" style={{ width, height: LANE_H }}>
                  {a.structure.sections.map((s, i) => i > 0 && <div key={s.id} className="absolute inset-y-0 border-l border-dashed border-line-soft" style={{ left: s.start * pps }} />)}
                  <WaveCanvas peaks={peaksFor(lane)} width={width} height={LANE_H} color={laneMeta[lane].color} dim={laneStatus(lane) === 'simulated'} />
                  {beats && showGrid && lane === 'original' && <BeatCanvas times={beats.times} strengths={beats.strengths} pps={pps} width={width} height={LANE_H} mode="lines" />}
                </div>
              </div>
            ))}
            <SelectionOverlay pps={pps} />
            <Playhead pps={pps} />
          </div>
        </div>
      </div>
      <StudioSidePanel analysis={a} selectedEvent={selectedEvent} onSelectEvent={setSelectedEvent} />
    </div>
  );
}

export function StudioView() {
  return <RequireAnalysis>{(a) => <StudioContent a={a} />}</RequireAnalysis>;
}
