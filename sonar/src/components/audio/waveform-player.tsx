'use client';

import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type WaveSurfer from 'wavesurfer.js';
import { Button } from '@/components/ui/button';
import { formatTime } from '@/lib/format';

/**
 * Lecteur HTML5 + waveform Wavesurfer.js. L'élément <audio> natif est la source de
 * vérité ; Wavesurfer l'utilise via l'option `media` et reçoit l'enveloppe précalculée
 * (`peaks`) pour éviter un second décodage.
 */
export function WaveformPlayer({ url, peaks, duration, height = 96 }: { url: string; peaks?: number[]; duration: number; height?: number }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const media = audioRef.current;
    const container = containerRef.current;
    if (!media || !container) return;
    let disposed = false;
    void import('wavesurfer.js').then(({ default: WS }) => {
      if (disposed) return;
      wsRef.current = WS.create({
        container,
        media,
        height,
        waveColor: '#3A4558',
        progressColor: '#5488FF',
        cursorColor: '#F3F4F6',
        cursorWidth: 1,
        barWidth: 2,
        barGap: 1,
        barRadius: 2,
        normalize: true,
        dragToSeek: true,
        ...(peaks && peaks.length ? { peaks: [peaks], duration } : {}),
      });
    });
    return () => {
      disposed = true;
      wsRef.current?.destroy();
      wsRef.current = null;
    };
  }, [url, peaks, duration, height]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.volume = volume;
    a.muted = muted;
  }, [volume, muted]);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setError('Lecture impossible : le navigateur a refusé de lire ce fichier.'));
    else a.pause();
  };

  return (
    <div>
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onError={() => setError('Le fichier ne peut pas être lu par ce navigateur.')}
        className="hidden"
      />
      <div ref={containerRef} className="w-full cursor-pointer" aria-label="Forme d’onde — cliquer pour se déplacer" />
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      <div className="mt-3 flex items-center gap-3">
        <Button variant="primary" size="icon" onClick={toggle} aria-label={playing ? 'Pause' : 'Lecture'}>
          {playing ? <Pause size={16} /> : <Play size={16} className="translate-x-px" />}
        </Button>
        <span className="font-mono text-xs tabular text-fg-muted">
          {formatTime(time)} / {formatTime(duration)}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Rétablir le son' : 'Couper le son'}>
            {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </Button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(e) => {
              setVolume(Number(e.target.value));
              setMuted(false);
            }}
            aria-label="Volume"
            className="h-1 w-24 accent-accent"
          />
        </div>
      </div>
    </div>
  );
}
