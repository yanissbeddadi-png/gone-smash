'use client';

import { AudioLines, ChevronLeft, ChevronRight, Info } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { usePlayer, usePlayerState } from '@/components/audio/player-context';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { OriginBadge } from '@/components/ui/data-badges';
import { formatTime } from '@/lib/format';
import { beatIndex, formatBpm, keyNameFr, levelLabel, PITCH_CLASSES, relationWord, stabilityWord } from '@/lib/music';
import type { MusicalConfidence, MusicalReport } from '@/types';

const levelTone: Record<MusicalConfidence, BadgeTone> = { high: 'success', medium: 'accent', low: 'warning', insufficient: 'neutral' };

const levelHelp = {
  tempo:
    'Clarté de la pulsation (indice heuristique non calibré) : elle dit si un rythme régulier se dégage, pas si le BPM est juste. Le BPM peut être au double ou à la moitié du tempo ressenti.',
  key: 'Indice heuristique non calibré, ce n’est pas une probabilité. Même élevé, une confusion avec la tonalité relative ou voisine reste possible.',
} as const;

/** Niveau en mots — jamais en pourcentage (indice heuristique, non calibré). */
export function ConfidenceLevel({ level, kind }: { level?: MusicalConfidence; kind: 'tempo' | 'key' }) {
  if (!level) return null;
  return (
    <Badge tone={levelTone[level]} title={levelHelp[kind]}>
      {levelLabel(kind, level)}
    </Badge>
  );
}

function Undetermined({ label, message }: { label: string; message?: string }) {
  return (
    <div>
      <p className="font-mono text-lg text-fg-muted">{label}</p>
      {message && <p className="mt-1 text-xs text-fg-faint">{message}</p>}
    </div>
  );
}

/** Grille rythmique sur une frise : un trait par temps (hauteur = force de l'attaque), tête de lecture. */
export function BeatStrip({ times, strengths, duration, height = 44 }: { times: number[]; strengths: number[]; duration: number; height?: number }) {
  const engine = usePlayer();
  const current = usePlayerState((s) => s.currentTime);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const w = canvas.clientWidth;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.floor(height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx || duration <= 0) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, height);
      ctx.fillStyle = 'rgb(94 234 212)';
      times.forEach((t, i) => {
        const h = 6 + (strengths[i] ?? 0.5) * (height - 10);
        ctx.globalAlpha = 0.35 + 0.6 * (strengths[i] ?? 0.5);
        ctx.fillRect((t / duration) * w, height - h, 1, h);
      });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [times, strengths, duration, height]);
  const left = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  return (
    <div className="relative">
      <canvas
        ref={ref}
        style={{ height }}
        className="block w-full cursor-pointer rounded-md bg-bg-3/60"
        role="img"
        aria-label={`Grille rythmique : ${times.length} temps détectés`}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const i = beatIndex(times, ((e.clientX - rect.left) / rect.width) * duration);
          if (i >= 0) engine?.seek(times[i]!);
        }}
      />
      <span className="pointer-events-none absolute inset-y-0 w-px bg-white/80" style={{ left: `${left}%` }} aria-hidden />
    </div>
  );
}

/** Boutons temps précédent / suivant (navigation sur la grille réelle). */
export function BeatNav({ times }: { times: number[] }) {
  const engine = usePlayer();
  const go = (dir: 'next' | 'prev') => {
    if (!engine) return;
    const i = beatIndex(times, engine.getState().currentTime, dir);
    if (i >= 0) engine.seek(times[i]!);
  };
  return (
    <span className="inline-flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" aria-label="Temps précédent" onClick={() => go('prev')} disabled={times.length === 0}>
        <ChevronLeft size={15} />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Temps suivant" onClick={() => go('next')} disabled={times.length === 0}>
        <ChevronRight size={15} />
      </Button>
    </span>
  );
}

function ChromaBars({ chroma, highlight }: { chroma: number[]; highlight?: number }) {
  const max = Math.max(...chroma, 1e-6);
  return (
    <div className="flex h-24 items-end gap-1" role="img" aria-label="Distribution des classes de hauteur (chroma)">
      {chroma.map((v, i) => (
        <div key={PITCH_CLASSES[i]} className="flex flex-1 flex-col items-center gap-1">
          <div className={i === highlight ? 'w-full rounded-sm bg-violet' : 'w-full rounded-sm bg-violet/40'} style={{ height: `${Math.max(2, (v / max) * 72)}px` }} title={`${PITCH_CLASSES[i]} : ${(v * 100).toFixed(1)} % de l’énergie`} />
          <span className="text-[9px] text-fg-faint">{PITCH_CLASSES[i]}</span>
        </div>
      ))}
    </div>
  );
}

export function MusicalAnalysisCard({ m, duration }: { m: MusicalReport; duration: number }) {
  const { tempo, beats, key } = m;
  return (
    <Card data-testid="musical-analysis">
      <CardHeader
        title="Analyse musicale (serveur)"
        description={`Estimations calculées par le moteur ${m.engine} sur le fichier. Ce sont des estimations algorithmiques, pas des vérités.`}
        icon={<AudioLines size={15} className="text-accent" />}
        action={<OriginBadge origin="backend" />}
      />
      <CardBody className="space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          <section aria-label="Tempo">
            <h3 className="text-2xs uppercase tracking-wider text-fg-faint">Tempo</h3>
            <div className="mt-2">
              {tempo.status === 'completed' && tempo.bpm != null ? (
                <>
                  <p className="font-mono text-2xl text-fg" data-testid="musical-tempo">
                    ≈ {formatBpm(tempo.bpm)} BPM
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <ConfidenceLevel kind="tempo" level={tempo.confidence} />
                    {tempo.stability && <Badge>Tempo {stabilityWord[tempo.stability]}</Badge>}
                  </div>
                  {tempo.ambiguous && tempo.alternatives.length > 0 && (
                    <p className="mt-2 text-xs text-fg-muted" data-testid="tempo-ambiguity">
                      Lecture ambiguë : le morceau peut aussi se compter à{' '}
                      {tempo.alternatives.map((a) => `${formatBpm(a.bpm)} BPM (${relationWord[a.relation] ?? a.relation})`).join(' ou ')}.
                    </p>
                  )}
                  {tempo.segments.length > 1 && (
                    <ul className="mt-2 space-y-0.5 text-xs text-fg-muted">
                      {tempo.segments.map((s) => (
                        <li key={s.start}>
                          {formatTime(s.start)} → {formatTime(s.end)} : ≈ {formatBpm(s.bpm)} BPM
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <Undetermined label="Indéterminé" message={tempo.message ?? 'Confiance insuffisante.'} />
              )}
            </div>
          </section>
          <section aria-label="Tonalité">
            <h3 className="text-2xs uppercase tracking-wider text-fg-faint">Tonalité</h3>
            <div className="mt-2">
              {key.status === 'completed' && key.tonic != null && key.mode ? (
                <>
                  <p className="font-mono text-2xl text-fg" data-testid="musical-key">
                    {keyNameFr(key.tonic, key.mode)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <ConfidenceLevel kind="key" level={key.confidence} />
                    {key.agreement != null && <Badge>Stable sur {Math.round(key.agreement * 100)} % des fenêtres</Badge>}
                  </div>
                  {key.alternatives.length > 0 && (
                    <p className="mt-2 text-xs text-fg-muted">
                      Alternatives proches : {key.alternatives.map((a) => `${keyNameFr(a.tonic, a.mode)}${a.relation ? ` (${relationWord[a.relation] ?? a.relation})` : ''}`).join(', ')}.
                    </p>
                  )}
                </>
              ) : (
                <Undetermined label="Indéterminée" message={key.message ?? 'Confiance insuffisante.'} />
              )}
              {key.status !== 'completed' && key.segments.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-fg-muted">
                  {key.segments.map((s) => (
                    <li key={s.start}>
                      {formatTime(s.start)} → {formatTime(s.end)} : {keyNameFr(s.tonic, s.mode)} (local)
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        <section aria-label="Grille rythmique">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-2xs uppercase tracking-wider text-fg-faint">Grille rythmique</h3>
            {beats.status === 'completed' && <BeatNav times={beats.times} />}
          </div>
          {beats.status === 'completed' ? (
            <>
              <div className="mt-2">
                <BeatStrip times={beats.times} strengths={beats.strengths} duration={duration} />
              </div>
              <p className="mt-1.5 text-2xs text-fg-faint">
                {beats.times.length} temps détectés
                {beats.medianInterval ? ` · intervalle médian ${(beats.medianInterval * 1000).toFixed(0)} ms` : ''} · cliquer pour se placer sur le temps le plus proche. Les temps forts
                (mesures) ne sont pas estimés dans cette version.
              </p>
            </>
          ) : (
            <p className="mt-2 text-xs text-fg-muted">Grille indisponible{beats.message ? ` : ${beats.message}` : '.'}</p>
          )}
        </section>

        {key.chroma.length === 12 && (
          <section aria-label="Profil de hauteurs">
            <h3 className="mb-2 text-2xs uppercase tracking-wider text-fg-faint">Profil des classes de hauteur (chroma)</h3>
            <ChromaBars chroma={key.chroma} highlight={key.status === 'completed' ? key.tonic : undefined} />
          </section>
        )}

        <p className="flex gap-2 text-2xs leading-relaxed text-fg-faint">
          <Info size={12} className="mt-0.5 shrink-0" />
          Les niveaux affichés résument des indices heuristiques, non calibrés : ce ne sont pas des probabilités. Sur un corpus de validation de 59 extraits réels
          (guitare, boucles électro et hip-hop, piano classique), le tempo est juste à 4 % près dans 7 cas sur 10 et la tonalité exacte dans 1 cas sur 2 environ ; le
          piano classique (rubato) est le cas le plus difficile. Erreurs typiques : tempo moitié ou double, tonalité relative ou voisine. Quand le signal ne permet pas
          de conclure, le résultat reste « Indéterminé ».
        </p>
      </CardBody>
    </Card>
  );
}
