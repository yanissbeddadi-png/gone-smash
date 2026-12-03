/** 125.4 → "2:05" ; avec `ms` → "2:05.4". */
export function formatTime(seconds: number, opts: { ms?: boolean } = {}): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const base = `${m}:${s.toString().padStart(2, '0')}`;
  if (!opts.ms) return base;
  const tenths = Math.floor((seconds % 1) * 10);
  return `${base}.${tenths}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / 1024 ** i;
  return `${v.toFixed(i === 0 ? 0 : v < 10 ? 1 : 0).replace('.', ',')} ${units[i]}`;
}

export function formatPercent(v: number, digits = 0): string {
  return `${(v * 100).toFixed(digits)} %`;
}

export function formatDb(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '−∞ dB';
  return `${v.toFixed(digits).replace('-', '−')} dB`;
}

const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });

export function formatRelative(iso: string, now: number = Date.now()): string {
  const diff = (new Date(iso).getTime() - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return 'à l’instant';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** "f#" → "F♯", "Eb" → "E♭". */
export function prettyNote(note: string): string {
  return note.replace('#', '♯').replace(/([A-G])b/, '$1♭');
}
