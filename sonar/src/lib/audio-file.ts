/**
 * Validation et lecture des en-têtes de fichiers audio — fonctions pures, testées
 * dans tests/audio-file.test.ts. Aucune dépendance au DOM.
 */
import type { AudioFormat } from '@/types';

export interface FileLike {
  name: string;
  size: number;
  type: string;
}

export type ValidationResult =
  | { ok: true; format: AudioFormat }
  | { ok: false; code: 'format' | 'size' | 'empty'; message: string };

const EXT_TO_FORMAT: Record<string, AudioFormat> = { mp3: 'mp3', wav: 'wav', wave: 'wav', flac: 'flac' };
const MIME_TO_FORMAT: Record<string, AudioFormat> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
};

export function detectFormat(file: Pick<FileLike, 'name' | 'type'>): AudioFormat | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TO_FORMAT[ext] ?? MIME_TO_FORMAT[file.type.toLowerCase()] ?? null;
}

export function validateAudioFile(file: FileLike, maxBytes: number): ValidationResult {
  const format = detectFormat(file);
  if (!format) {
    return {
      ok: false,
      code: 'format',
      message: `« ${file.name} » n’est pas un format pris en charge. Formats acceptés : MP3, WAV, FLAC.`,
    };
  }
  if (file.size === 0) {
    return { ok: false, code: 'empty', message: `« ${file.name} » est vide.` };
  }
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return { ok: false, code: 'size', message: `« ${file.name} » dépasse la taille maximale de ${mb} Mo.` };
  }
  return { ok: true, format };
}

/** Vérifie la signature binaire réelle (le nom de fichier peut mentir). */
export function sniffFormat(bytes: Uint8Array): AudioFormat | null {
  const ascii = (o: number, n: number) => String.fromCharCode(...bytes.subarray(o, o + n));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return 'wav';
  if (bytes.length >= 4 && ascii(0, 4) === 'fLaC') return 'flac';
  if (bytes.length >= 3 && ascii(0, 3) === 'ID3') return 'mp3';
  if (bytes.length >= 2 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0) return 'mp3';
  return null;
}

export interface HeaderMetadata {
  sampleRate?: number;
  bitDepth?: number;
  channels?: number;
  bitrateKbps?: number;
  codec?: string;
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  genreTag?: string;
  /** Durée déduite de l'en-tête quand c'est possible (WAV, FLAC). */
  duration?: number;
}

function u32le(b: Uint8Array, o: number): number {
  return ((b[o] ?? 0) | ((b[o + 1] ?? 0) << 8) | ((b[o + 2] ?? 0) << 16) | ((b[o + 3] ?? 0) << 24)) >>> 0;
}
function u16le(b: Uint8Array, o: number): number {
  return (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
}
function u32be(b: Uint8Array, o: number): number {
  return (((b[o] ?? 0) << 24) | ((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0)) >>> 0;
}

function parseWav(b: Uint8Array): HeaderMetadata {
  const meta: HeaderMetadata = { codec: 'PCM' };
  let offset = 12;
  let byteRate = 0;
  while (offset + 8 <= b.length) {
    const id = String.fromCharCode(...b.subarray(offset, offset + 4));
    const size = u32le(b, offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      const audioFormat = u16le(b, body);
      meta.codec = audioFormat === 3 ? 'PCM flottant' : audioFormat === 1 ? 'PCM' : `WAV (${audioFormat})`;
      meta.channels = u16le(b, body + 2);
      meta.sampleRate = u32le(b, body + 4);
      byteRate = u32le(b, body + 8);
      meta.bitDepth = u16le(b, body + 14);
      meta.bitrateKbps = Math.round((byteRate * 8) / 1000);
    } else if (id === 'data') {
      if (byteRate > 0 && size > 0 && size !== 0xffffffff) meta.duration = size / byteRate;
      break;
    } else if (id === 'LIST' && String.fromCharCode(...b.subarray(body, body + 4)) === 'INFO') {
      let p = body + 4;
      const end = Math.min(b.length, body + size);
      while (p + 8 <= end) {
        const tag = String.fromCharCode(...b.subarray(p, p + 4));
        const len = u32le(b, p + 4);
        const text = new TextDecoder().decode(b.subarray(p + 8, p + 8 + len)).replace(/\0+$/, '').trim();
        if (tag === 'INAM') meta.title = text;
        if (tag === 'IART') meta.artist = text;
        if (tag === 'IPRD') meta.album = text;
        if (tag === 'ICRD') meta.year = text;
        if (tag === 'IGNR') meta.genreTag = text;
        p += 8 + len + (len % 2);
      }
    }
    offset = body + size + (size % 2);
  }
  return meta;
}

function parseFlac(b: Uint8Array): HeaderMetadata {
  const meta: HeaderMetadata = { codec: 'FLAC' };
  let offset = 4;
  let last = false;
  while (!last && offset + 4 <= b.length) {
    const header = b[offset] ?? 0;
    last = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const len = ((b[offset + 1] ?? 0) << 16) | ((b[offset + 2] ?? 0) << 8) | (b[offset + 3] ?? 0);
    const body = offset + 4;
    if (type === 0 && body + 18 <= b.length) {
      // STREAMINFO : 20 bits sample rate, 3 bits canaux-1, 5 bits bits-1, 36 bits total samples
      const sr = ((b[body + 10] ?? 0) << 12) | ((b[body + 11] ?? 0) << 4) | ((b[body + 12] ?? 0) >> 4);
      const ch = (((b[body + 12] ?? 0) >> 1) & 0x07) + 1;
      const bps = ((((b[body + 12] ?? 0) & 0x01) << 4) | ((b[body + 13] ?? 0) >> 4)) + 1;
      const totalHigh = (b[body + 13] ?? 0) & 0x0f;
      const total = totalHigh * 2 ** 32 + u32be(b, body + 14);
      meta.sampleRate = sr;
      meta.channels = ch;
      meta.bitDepth = bps;
      if (sr > 0 && total > 0) meta.duration = total / sr;
    } else if (type === 4) {
      // VORBIS_COMMENT (little-endian)
      let p = body;
      const vendorLen = u32le(b, p);
      p += 4 + vendorLen;
      const count = u32le(b, p);
      p += 4;
      for (let i = 0; i < count && p + 4 <= body + len; i++) {
        const l = u32le(b, p);
        const entry = new TextDecoder().decode(b.subarray(p + 4, p + 4 + l));
        p += 4 + l;
        const eq = entry.indexOf('=');
        if (eq < 0) continue;
        const key = entry.slice(0, eq).toUpperCase();
        const value = entry.slice(eq + 1).trim();
        if (key === 'TITLE') meta.title = value;
        if (key === 'ARTIST') meta.artist = value;
        if (key === 'ALBUM') meta.album = value;
        if (key === 'DATE') meta.year = value;
        if (key === 'GENRE') meta.genreTag = value;
      }
    }
    offset = body + len;
  }
  return meta;
}

function decodeId3Text(frame: Uint8Array): string {
  const enc = frame[0];
  const data = frame.subarray(1);
  const label = enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : enc === 3 ? 'utf-8' : 'latin1';
  return new TextDecoder(label).decode(data).replace(/\0+/g, ' ').trim();
}

const MP3_BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const MP3_SR: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function parseMp3(b: Uint8Array): HeaderMetadata {
  const meta: HeaderMetadata = { codec: 'MPEG Layer III' };
  let offset = 0;
  if (String.fromCharCode(...b.subarray(0, 3)) === 'ID3') {
    const major = b[3] ?? 3;
    const size = (((b[6] ?? 0) & 0x7f) << 21) | (((b[7] ?? 0) & 0x7f) << 14) | (((b[8] ?? 0) & 0x7f) << 7) | ((b[9] ?? 0) & 0x7f);
    let p = 10;
    const end = Math.min(b.length, 10 + size);
    while (p + 10 <= end) {
      const id = String.fromCharCode(...b.subarray(p, p + 4));
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const fsize =
        major >= 4
          ? (((b[p + 4] ?? 0) & 0x7f) << 21) | (((b[p + 5] ?? 0) & 0x7f) << 14) | (((b[p + 6] ?? 0) & 0x7f) << 7) | ((b[p + 7] ?? 0) & 0x7f)
          : u32be(b, p + 4);
      const frame = b.subarray(p + 10, p + 10 + fsize);
      if (id === 'TIT2') meta.title = decodeId3Text(frame);
      if (id === 'TPE1') meta.artist = decodeId3Text(frame);
      if (id === 'TALB') meta.album = decodeId3Text(frame);
      if (id === 'TYER' || id === 'TDRC') meta.year = decodeId3Text(frame);
      if (id === 'TCON') meta.genreTag = decodeId3Text(frame).replace(/^\(\d+\)/, '') || undefined;
      p += 10 + fsize;
    }
    offset = 10 + size;
  }
  // Premier en-tête de frame MPEG
  for (let i = offset; i + 4 <= b.length && i < offset + 64 * 1024; i++) {
    if (b[i] !== 0xff || ((b[i + 1] ?? 0) & 0xe0) !== 0xe0) continue;
    const version = ((b[i + 1] ?? 0) >> 3) & 0x03;
    const layer = ((b[i + 1] ?? 0) >> 1) & 0x03;
    const brIdx = ((b[i + 2] ?? 0) >> 4) & 0x0f;
    const srIdx = ((b[i + 2] ?? 0) >> 2) & 0x03;
    if (version === 1 || layer !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) continue;
    const table = version === 3 ? MP3_BITRATES_V1_L3 : MP3_BITRATES_V2_L3;
    meta.bitrateKbps = table[brIdx];
    meta.sampleRate = MP3_SR[version]?.[srIdx];
    meta.channels = (((b[i + 3] ?? 0) >> 6) & 0x03) === 3 ? 1 : 2;
    break;
  }
  return meta;
}

/** Lit les métadonnées disponibles dans les premiers octets du fichier. */
export function parseAudioHeader(bytes: Uint8Array, format: AudioFormat): HeaderMetadata {
  try {
    if (format === 'wav') return parseWav(bytes);
    if (format === 'flac') return parseFlac(bytes);
    return parseMp3(bytes);
  } catch {
    return {};
  }
}

/** Nom lisible à partir du nom de fichier : "01 - mon_titre.mp3" → "mon titre". */
export function titleFromFileName(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/^\d{1,3}\s*[-_.]\s*/, '')
    .replace(/[_]+/g, ' ')
    .trim() || 'Sans titre';
}
