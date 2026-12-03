import { formatBytes, formatTime } from '@/lib/format';
import type { AudioMetadata } from '@/types';

export function metadataRows(m: AudioMetadata): [string, string][] {
  const rows: [string, string | undefined][] = [
    ['Fichier', m.fileName],
    ['Taille', formatBytes(m.fileSize)],
    ['Format', m.format.toUpperCase()],
    ['Codec', m.codec],
    ['Durée', formatTime(m.duration)],
    ['Fréquence', m.sampleRate ? `${(m.sampleRate / 1000).toFixed(1).replace('.', ',')} kHz` : undefined],
    ['Résolution', m.bitDepth ? `${m.bitDepth} bits` : undefined],
    ['Débit', m.bitrateKbps ? `${m.bitrateKbps} kb/s` : undefined],
    ['Canaux', m.channels ? (m.channels === 1 ? 'Mono' : m.channels === 2 ? 'Stéréo' : String(m.channels)) : undefined],
    ['Titre (tag)', m.title],
    ['Artiste (tag)', m.artist],
    ['Album (tag)', m.album],
    ['Année (tag)', m.year],
    ['Genre (tag)', m.genreTag],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}

export function MetadataList({ metadata }: { metadata: AudioMetadata }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
      {metadataRows(metadata).map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-2xs uppercase tracking-wider text-fg-faint">{k}</dt>
          <dd className="truncate font-mono text-xs text-fg" title={v}>
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}
