'use client';

import { FileAudio, UploadCloud } from 'lucide-react';
import { useRef, useState } from 'react';
import { uploadConfig } from '@/config/app';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';

export function Dropzone({ onFile, busy, compact = false }: { onFile: (file: File, extraCount: number) => void; busy?: boolean; compact?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const open = () => inputRef.current?.click();

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Importer un fichier audio : glisser-déposer ou appuyer sur Entrée pour parcourir"
      aria-busy={busy}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files[0]) onFile(files[0], files.length - 1);
      }}
      className={cn(
        'group flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
        compact ? 'px-6 py-6' : 'px-6 py-16',
        over ? 'border-accent bg-accent/[0.06]' : 'border-line-strong bg-bg-2/60 hover:border-accent/60 hover:bg-bg-2',
        busy && 'pointer-events-none opacity-60',
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={uploadConfig.accept}
        className="hidden"
        data-testid="file-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f, (e.target.files?.length ?? 1) - 1);
          e.target.value = '';
        }}
      />
      <div className={cn('flex items-center justify-center rounded-xl border border-line bg-card text-fg-muted transition-colors group-hover:text-accent', compact ? 'h-10 w-10' : 'h-14 w-14')}>
        {over ? <FileAudio size={compact ? 18 : 24} /> : <UploadCloud size={compact ? 18 : 24} />}
      </div>
      <p className={cn('font-medium text-fg', compact ? 'mt-3 text-sm' : 'mt-5 text-base')}>
        {over ? 'Déposez le fichier' : 'Glissez un morceau ici ou cliquez pour parcourir'}
      </p>
      <p className="mt-1.5 text-xs text-fg-muted">
        MP3, WAV ou FLAC · {formatBytes(uploadConfig.maxFileSizeBytes)} maximum · {uploadConfig.minDurationSeconds} s à {uploadConfig.maxDurationSeconds / 60} min
      </p>
    </div>
  );
}
