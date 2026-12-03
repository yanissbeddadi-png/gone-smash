/**
 * Construction de la structure, des événements et des stems de DÉMONSTRATION
 * à partir d'un profil. Toutes les données produites ici portent `origin: 'demo'`.
 */
import { confidence } from '@/lib/confidence';
import { createRng, hashString } from '@/lib/random';
import type {
  AudioStem,
  MusicalEvent,
  MusicalSection,
  MusicalStructure,
  SectionKind,
  StemKind,
  TimeRef,
} from '@/types';
import type { DemoProfile } from './profiles';

export const sectionKindLabel: Record<SectionKind, string> = {
  intro: 'Intro',
  verse: 'Couplet',
  pre_chorus: 'Pré-refrain',
  chorus: 'Refrain',
  bridge: 'Pont',
  drop: 'Drop',
  breakdown: 'Breakdown',
  outro: 'Outro',
};

const baseEnergy: Record<SectionKind, number> = {
  intro: 0.32,
  verse: 0.58,
  pre_chorus: 0.68,
  chorus: 0.84,
  bridge: 0.44,
  drop: 0.94,
  breakdown: 0.38,
  outro: 0.28,
};

const sectionDescription: Record<SectionKind, string> = {
  intro: 'Installation de l’ambiance, instrumentation réduite.',
  verse: 'Partie narrative, densité modérée laissant de la place à la voix.',
  pre_chorus: 'Montée de tension qui prépare le refrain.',
  chorus: 'Point culminant mélodique, toutes les couches principales sont actives.',
  bridge: 'Rupture de la répétition, changement de couleur avant la reprise.',
  drop: 'Retour du groove complet, énergie maximale.',
  breakdown: 'Suspension de la pulsation, mise en avant des textures.',
  outro: 'Dissolution progressive des éléments.',
};

export function profileDuration(profile: DemoProfile): number {
  const bars = profile.sections.reduce((s, x) => s + x.bars, 0);
  return (bars * 4 * 60) / profile.bpm;
}

export function buildStructure(profile: DemoProfile, duration: number): MusicalStructure {
  const rng = createRng(hashString(profile.id + duration.toFixed(1)));
  const totalBars = profile.sections.reduce((s, x) => s + x.bars, 0);
  const scale = duration / totalBars;
  const counters: Partial<Record<SectionKind, number>> = {};
  const occurrences = profile.sections.reduce<Partial<Record<SectionKind, number>>>((acc, s) => {
    acc[s.kind] = (acc[s.kind] ?? 0) + 1;
    return acc;
  }, {});
  let cursor = 0;
  const sections: MusicalSection[] = profile.sections.map((s, i) => {
    const n = (counters[s.kind] = (counters[s.kind] ?? 0) + 1);
    const start = cursor;
    const end = i === profile.sections.length - 1 ? duration : cursor + s.bars * scale;
    cursor = end;
    const label = (occurrences[s.kind] ?? 0) > 1 ? `${sectionKindLabel[s.kind]} ${n}` : sectionKindLabel[s.kind];
    const instruments = profile.instruments.filter((inst) => inst.activeIn.includes(s.kind)).map((inst) => inst.name);
    return {
      id: `sec-${i + 1}`,
      kind: s.kind,
      label,
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
      bars: s.bars,
      energy: Math.min(1, Math.max(0.05, baseEnergy[s.kind] + (rng() - 0.5) * 0.08 + (n - 1) * 0.03)),
      confidence: confidence(0.72 + rng() * 0.24),
      description: sectionDescription[s.kind],
      instruments,
    };
  });
  const form = sections.map((s) => s.label.replace(/ \d+$/, '')).join(' – ');
  return { form, sections, origin: 'demo' };
}

export function sectionRef(section: MusicalSection): TimeRef {
  return { start: section.start, end: section.end, label: section.label };
}

/** Section active à un instant donné. */
export function sectionAt(sections: MusicalSection[], t: number): MusicalSection | undefined {
  return sections.find((s) => t >= s.start && t < s.end) ?? sections[sections.length - 1];
}

let eventCounter = 0;
function ev(e: Omit<MusicalEvent, 'id' | 'origin'>): MusicalEvent {
  eventCounter += 1;
  return { ...e, id: `evt-${eventCounter}`, origin: 'demo' };
}

export function buildEvents(profile: DemoProfile, structure: MusicalStructure): MusicalEvent[] {
  eventCounter = 0;
  const rng = createRng(hashString(profile.id + 'events'));
  const { sections } = structure;
  const events: MusicalEvent[] = [];
  const barLen = (sections[0] ? (sections[0].end - sections[0].start) / sections[0].bars : 2) || 2;

  sections.forEach((s, i) => {
    if (i === 0) return;
    const prev = sections[i - 1]!;
    const isDrop = s.kind === 'drop' || (s.kind === 'chorus' && prev.kind !== 'chorus');
    events.push(
      ev({
        type: s.kind === 'drop' ? 'drop' : 'transition',
        start: s.start,
        end: Math.min(s.end, s.start + barLen * 2),
        title: s.kind === 'drop' ? `${s.label} : retour du groove` : `Entrée ${s.label.toLowerCase()}`,
        description:
          s.energy > prev.energy
            ? `Hausse d’énergie de ${Math.round((s.energy - prev.energy) * 100)} points par rapport à « ${prev.label} ».`
            : `Baisse d’énergie : la texture s’allège après « ${prev.label} ».`,
        detectedBy: 'Segmentation structurelle',
        provenance: 'algorithmic',
        confidence: s.confidence,
        excerpt: { start: Math.max(0, s.start - barLen * 2), end: Math.min(s.end, s.start + barLen * 4), lane: 'original' },
        technical: { 'Δ énergie': Math.round((s.energy - prev.energy) * 100) / 100, Mesures: s.bars },
      }),
    );
    if (isDrop && s.start - barLen > prev.start) {
      events.push(
        ev({
          type: 'effect',
          start: s.start - barLen,
          end: s.start,
          title: 'Montée avant impact',
          description: 'Filtre et coupure de pulsation sur la dernière mesure pour accentuer l’arrivée de la section.',
          detectedBy: 'Analyse de production',
          provenance: 'ai_interpretation',
          confidence: confidence(0.55 + rng() * 0.2),
          excerpt: { start: s.start - barLen * 2, end: s.start + barLen, lane: 'original' },
          technical: { Durée: `${barLen.toFixed(2)} s` },
        }),
      );
    }
  });

  // Entrées / sorties d'instruments
  profile.instruments.forEach((inst) => {
    const firstIdx = sections.findIndex((s) => inst.activeIn.includes(s.kind));
    const first = sections[firstIdx];
    if (!first || firstIdx === 0) return;
    const lane: StemKind = inst.stem;
    events.push(
      ev({
        type: inst.family === 'voix' ? 'vocal_entry' : 'instrument_entry',
        start: first.start,
        title: `${inst.name} entre`,
        description: `${inst.role}. Première apparition dans « ${first.label} ».`,
        detectedBy: inst.family === 'voix' ? 'Détection vocale' : 'Reconnaissance d’instruments',
        provenance: 'algorithmic',
        confidence: confidence(0.6 + rng() * 0.35),
        excerpt: { start: first.start, end: Math.min(first.end, first.start + barLen * 4), lane },
        technical: { Famille: inst.family, Stem: lane },
      }),
    );
  });

  // Changements harmoniques
  sections.forEach((s, i) => {
    const prev = sections[i - 1];
    if (!prev) return;
    const a = (profile.chords[prev.kind] ?? []).join(' ');
    const b = (profile.chords[s.kind] ?? []).join(' ');
    if (a && b && a !== b && events.filter((e) => e.type === 'harmonic').length < 3) {
      events.push(
        ev({
          type: 'harmonic',
          start: s.start,
          end: s.start + barLen * 4,
          title: `Nouvelle grille : ${(profile.chords[s.kind] ?? []).join(' – ')}`,
          description: `Passage de ${(profile.romans[prev.kind] ?? []).join('–')} à ${(profile.romans[s.kind] ?? []).join('–')}.`,
          detectedBy: 'Analyse harmonique',
          provenance: 'algorithmic',
          confidence: confidence(0.62 + rng() * 0.25),
          excerpt: { start: s.start, end: s.start + barLen * 4, lane: 'other' },
          technical: { Tonalité: `${profile.tonic} ${profile.mode}` },
        }),
      );
    }
  });

  // Pic d'énergie
  const peak = [...sections].sort((a, b) => b.energy - a.energy)[0];
  if (peak) {
    const mid = (peak.start + peak.end) / 2;
    events.push(
      ev({
        type: 'peak',
        start: mid,
        title: 'Pic d’énergie du morceau',
        description: `Moment le plus dense, au cœur de « ${peak.label} ».`,
        detectedBy: 'Analyse d’énergie',
        provenance: 'measurement',
        confidence: confidence(0.85),
        excerpt: { start: Math.max(0, mid - barLen * 2), end: mid + barLen * 2, lane: 'original' },
        technical: { 'Énergie relative': Math.round(peak.energy * 100) / 100 },
      }),
    );
  }

  // Hook des paroles
  const chorus = sections.find((s) => s.kind === 'chorus' || s.kind === 'drop');
  const hook = chorus ? profile.lyrics.bySection[chorus.kind]?.[0] : undefined;
  if (chorus && hook) {
    events.push(
      ev({
        type: 'lyric',
        start: chorus.start,
        end: chorus.start + barLen * 2,
        title: `Hook : « ${hook.text} »`,
        description: 'Phrase la plus répétée du morceau, porteuse de l’identité du titre.',
        detectedBy: 'Analyse des paroles',
        provenance: 'ai_interpretation',
        confidence: confidence(0.7),
        excerpt: { start: chorus.start, end: chorus.start + barLen * 4, lane: 'vocals' },
      }),
    );
  }

  return events.sort((a, b) => a.start - b.start);
}

/** Enveloppe simulée d'un stem, cohérente avec la présence par section. */
export function buildStemPeaks(profile: DemoProfile, structure: MusicalStructure, stem: StemKind, points = 900): number[] {
  const rng = createRng(hashString(profile.id + stem));
  const duration = structure.sections[structure.sections.length - 1]?.end ?? 1;
  const beat = 60 / profile.bpm;
  const out: number[] = [];
  for (let i = 0; i < points; i++) {
    const t = (i / points) * duration;
    const sec = sectionAt(structure.sections, t);
    const active = sec ? profile.instruments.some((inst) => inst.stem === stem && inst.activeIn.includes(sec.kind)) : false;
    if (!active) {
      out.push(0.02 + rng() * 0.02);
      continue;
    }
    const phase = (t % beat) / beat;
    const energy = sec?.energy ?? 0.5;
    let v: number;
    if (stem === 'drums') v = phase < 0.12 ? 0.85 + rng() * 0.15 : 0.15 + rng() * 0.25;
    else if (stem === 'bass') v = 0.45 + 0.35 * Math.exp(-phase * 3) + rng() * 0.1;
    else if (stem === 'vocals') v = (Math.sin(t * 2.1) > -0.6 ? 0.4 + rng() * 0.45 : 0.05);
    else v = 0.35 + 0.15 * Math.sin(t * 0.8) + rng() * 0.15;
    out.push(Math.round(Math.min(1, v * (0.55 + energy * 0.5)) * 1000) / 1000);
  }
  return out;
}

export const stemLabel: Record<StemKind, string> = {
  vocals: 'Voix',
  drums: 'Batterie',
  bass: 'Basse',
  other: 'Autres instruments',
};

export function buildStems(profile: DemoProfile, structure: MusicalStructure, hasRealStems: boolean): AudioStem[] {
  return (['vocals', 'drums', 'bass', 'other'] as StemKind[]).map((kind) => ({
    id: `stem-${kind}`,
    kind,
    label: stemLabel[kind],
    status: hasRealStems ? 'available' : 'simulated',
    origin: 'demo',
    source: hasRealStems ? { kind: 'demo-synth', storageKey: `${profile.id}:${kind}` } : undefined,
    peaks: buildStemPeaks(profile, structure, kind),
  }));
}
