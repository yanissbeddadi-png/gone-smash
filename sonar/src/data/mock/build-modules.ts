/**
 * Modules d'analyse de DÉMONSTRATION. Les textes sont des gabarits paramétrés par
 * le profil : ils illustrent le format attendu des futurs moteurs, sans analyse réelle.
 * Exception : les mesures `origin: 'local'` proviennent du vrai fichier quand il existe.
 */
import { confidence } from '@/lib/confidence';
import { formatDb, prettyNote } from '@/lib/format';
import { createRng, hashString } from '@/lib/random';
import type {
  AcousticsAnalysis,
  AnalysisModules,
  ArrangementAnalysis,
  CompositionAnalysis,
  IdentityAnalysis,
  LocalAudioMeasurements,
  LyricLine,
  LyricsAnalysis,
  Measure,
  MixAnalysis,
  MusicalSection,
  MusicalStructure,
  Observation,
  ProductionAnalysis,
  Provenance,
  Recommendation,
  TimeRef,
  VocalAnalysis,
} from '@/types';
import type { DemoProfile } from './profiles';
import { sectionRef } from './build-structure';

let seq = 0;
const nid = (p: string) => `${p}-${++seq}`;

function m(label: string, value: number | string, provenance: Provenance, unit?: string, hint?: string): Measure {
  return { id: nid('m'), label, value, unit, provenance, origin: 'demo', hint };
}

function obs(title: string, body: string, provenance: Provenance, conf: number, timestamps: TimeRef[] = []): Observation {
  return {
    id: nid('o'),
    title,
    body,
    provenance,
    confidence: confidence(conf),
    timestamps,
    evidence: timestamps.map((t) => ({ id: nid('ev'), kind: 'timestamp', label: t.label, start: t.start, end: t.end })),
  };
}

function rec(title: string, body: string, timestamps: TimeRef[] = []): Recommendation {
  return { id: nid('r'), title, body, provenance: 'creative_recommendation', timestamps };
}

const first = (sections: MusicalSection[], ...kinds: MusicalSection['kind'][]) => sections.find((s) => kinds.includes(s.kind));
const refsOf = (sections: MusicalSection[], ...kinds: MusicalSection['kind'][]) =>
  sections.filter((s) => kinds.includes(s.kind)).map(sectionRef);

function buildComposition(p: DemoProfile, st: MusicalStructure): CompositionAnalysis {
  const { sections } = st;
  const distinct = new Set(Object.values(p.chords).map((c) => c.join(' '))).size;
  const chorus = first(sections, 'chorus', 'drop');
  const verse = first(sections, 'verse');
  const progressions = sections
    .filter((s, i, arr) => arr.findIndex((x) => x.kind === s.kind) === i)
    .map((s) => ({ sectionId: s.id, chords: p.chords[s.kind] ?? [], roman: p.romans[s.kind] ?? [] }))
    .filter((x) => x.chords.length > 0);
  const key = `${prettyNote(p.tonic)} ${p.mode}`;
  return {
    kind: 'composition',
    title: 'Composition',
    summary: `${key}, ${p.bpm} BPM en 4/4. ${distinct} grilles harmoniques distinctes, un accord par mesure.`,
    plain: `Le morceau est construit autour de la note ${prettyNote(p.tonic)}, dans une couleur ${p.mode === 'mineur' ? 'plutôt sombre (mode mineur)' : 'plutôt lumineuse (mode majeur)'}. Les accords changent à chaque mesure et tournent en boucle de quatre, ce qui rend le morceau facile à mémoriser.`,
    advanced: `Tonalité de ${key} (gamme : ${p.scale.map(prettyNote).join(' ')}). Les couplets reposent sur ${(p.romans.verse ?? p.romans.intro ?? []).join('–')}, ${chorus ? `le ${chorus.label.toLowerCase()} sur ${(p.romans[chorus.kind] ?? []).join('–')}` : 'sans refrain distinct'}. Le rythme harmonique régulier (1 accord / mesure) laisse la mélodie porter les variations.`,
    confidence: confidence(0.82),
    measures: [
      m('Tonalité', key, 'algorithmic'),
      m('Tempo', p.bpm, 'algorithmic', 'BPM'),
      m('Signature', '4/4', 'algorithmic'),
      m('Grilles distinctes', distinct, 'algorithmic'),
      m('Rythme harmonique', '1 accord / mesure', 'algorithmic'),
    ],
    observations: [
      obs(
        'Boucle harmonique principale',
        `Les couplets tournent sur ${(p.chords.verse ?? p.chords.intro ?? []).join(' – ')}, une boucle de quatre accords qui installe la tonalité sans ambiguïté.`,
        'algorithmic',
        0.84,
        verse ? [sectionRef(verse)] : [],
      ),
      ...(chorus
        ? [
            obs(
              'Ouverture du refrain',
              `Le ${chorus.label.toLowerCase()} démarre sur ${(p.chords[chorus.kind] ?? [])[0] ?? '—'} (${(p.romans[chorus.kind] ?? [])[0] ?? '—'}) plutôt que sur la tonique : l’oreille perçoit un élargissement.`,
              'ai_interpretation',
              0.71,
              [sectionRef(chorus)],
            ),
          ]
        : []),
      obs(
        'Tessiture mélodique',
        `La mélodie principale évolue entre ${p.vocal.rangeLow} et ${p.vocal.rangeHigh}, avec les notes les plus hautes réservées aux sections les plus énergiques.`,
        'algorithmic',
        0.66,
        refsOf(sections, 'chorus', 'drop').slice(0, 2),
      ),
    ],
    recommendations: [
      rec(
        'Varier la dernière occurrence',
        'Une substitution d’accord (emprunt au mode parallèle) sur la dernière boucle du refrain renforcerait la sensation de final.',
        refsOf(sections, 'chorus', 'drop').slice(-1),
      ),
    ],
    origin: 'demo',
    details: {
      tonic: p.tonic,
      mode: p.mode,
      scale: p.scale,
      progressions,
      melodicRange: { low: p.vocal.rangeLow, high: p.vocal.rangeHigh },
      harmonicRhythm: '1 accord par mesure',
    },
  };
}

function buildProduction(p: DemoProfile, st: MusicalStructure): ProductionAnalysis {
  const { sections } = st;
  const rng = createRng(hashString(p.id + 'prod'));
  const instruments = p.instruments.map((inst) => ({
    name: inst.name,
    family: inst.family,
    role: inst.role,
    presence: sections.map((s) => (inst.activeIn.includes(s.kind) ? Math.round((0.6 + rng() * 0.4) * 100) / 100 : 0)),
  }));
  const families = [...new Set(p.instruments.map((i) => i.family))];
  const densest = [...sections].sort((a, b) => b.instruments.length - a.instruments.length)[0];
  const effects = [
    { name: 'Réverbération longue', target: p.instruments.find((i) => i.family === 'voix')?.name ?? 'Voix', timestamps: refsOf(sections, 'chorus', 'drop', 'breakdown').slice(0, 2) },
    { name: 'Filtre passe-bas automatisé', target: p.instruments.find((i) => i.family === 'synthés' || i.family === 'claviers')?.name ?? 'Synthés', timestamps: refsOf(sections, 'intro', 'outro') },
    { name: 'Compression parallèle', target: 'Bus batterie', timestamps: refsOf(sections, 'verse').slice(0, 1) },
  ];
  return {
    kind: 'production',
    title: 'Production',
    summary: `${p.instruments.length} sources identifiées sur ${families.length} familles. Signature : ${p.signature[0]?.toLowerCase()}.`,
    plain: `La production, c’est le choix des sons et la manière de les fabriquer. Ce morceau s’appuie surtout sur ${families.slice(0, 3).join(', ')}. Les éléments s’ajoutent et se retirent selon les parties pour créer du relief.`,
    advanced: `Palette dominée par ${p.instruments.slice(0, 3).map((i) => i.name.toLowerCase()).join(', ')}. Densité maximale dans « ${densest?.label ?? '—'} » (${densest?.instruments.length ?? 0} sources simultanées). Traitements notables : ${effects.map((e) => e.name.toLowerCase()).join(', ')}.`,
    confidence: confidence(0.74),
    measures: [
      m('Sources détectées', p.instruments.length, 'algorithmic'),
      m('Familles', families.length, 'algorithmic'),
      m('Densité maximale', densest?.instruments.length ?? 0, 'algorithmic', 'couches'),
      m('Échantillons identifiés', p.style === 'boombap' ? 1 : 0, 'algorithmic'),
    ],
    observations: [
      ...p.signature.slice(0, 2).map((sig, i) =>
        obs(sig, `Élément caractéristique de la production, perceptible dès « ${sections[i + 1]?.label ?? sections[0]?.label ?? ''} ».`, 'ai_interpretation', 0.68, sections[i + 1] ? [sectionRef(sections[i + 1]!)] : []),
      ),
      obs(
        'Contraste de densité',
        `L’écart entre la section la plus dépouillée et la plus chargée est de ${(densest?.instruments.length ?? 0) - Math.min(...sections.map((s) => s.instruments.length))} couches : la production joue sur l’alternance plein / vide.`,
        'algorithmic',
        0.77,
        densest ? [sectionRef(densest)] : [],
      ),
    ],
    recommendations: [
      rec('Élément de surprise', 'Introduire un son unique (texture, foley, sample vocal) dans la seconde moitié pour récompenser l’écoute répétée.', refsOf(sections, 'bridge', 'breakdown').slice(0, 1)),
    ],
    origin: 'demo',
    details: {
      instruments,
      effects,
      sampleUsage: p.style === 'boombap' ? 'Boucle de piano probablement échantillonnée (démo).' : 'Aucun échantillon identifié (démo).',
    },
  };
}

function buildVocals(p: DemoProfile, st: MusicalStructure): VocalAnalysis {
  const { sections } = st;
  const vocalSections = sections.filter((s) => p.vocal.syllablesPerSecond[s.kind] !== undefined);
  const flow = vocalSections.map((s, i) => ({
    sectionId: s.id,
    label: s.label,
    syllablesPerSecond: p.vocal.syllablesPerSecond[s.kind] ?? 0,
    onBeatRatio: Math.round((0.55 + ((i * 37) % 30) / 100) * 100) / 100,
  }));
  const fastest = [...flow].sort((a, b) => b.syllablesPerSecond - a.syllablesPerSecond)[0];
  const fastestSec = sections.find((s) => s.id === fastest?.sectionId);
  return {
    kind: 'vocals',
    title: 'Voix',
    summary: `Tessiture ${p.vocal.rangeLow}–${p.vocal.rangeHigh}, ${p.vocal.layers.length} couche(s) vocale(s), débit maximal ${fastest?.syllablesPerSecond ?? 0} syllabes/s.`,
    plain: `La voix est présente sur ${vocalSections.length} parties du morceau. Elle ${(fastest?.syllablesPerSecond ?? 0) > 4 ? 'accélère nettement' : 'reste posée'} dans « ${fastestSec?.label ?? '—'} ». Les effets et doublures servent à épaissir les phrases importantes.`,
    advanced: `Techniques : ${p.vocal.techniques.join(', ').toLowerCase()}. Le ratio de syllabes placées sur les temps forts varie selon les sections, signe d’un placement rythmique ${flow.some((f) => f.onBeatRatio < 0.65) ? 'volontiers décalé (laid-back)' : 'carré'}.`,
    confidence: confidence(0.7),
    measures: [
      m('Tessiture', `${p.vocal.rangeLow} – ${p.vocal.rangeHigh}`, 'algorithmic'),
      m('Débit maximal', fastest?.syllablesPerSecond ?? 0, 'algorithmic', 'syll/s'),
      m('Sections vocales', vocalSections.length, 'algorithmic'),
      m('Couches', p.vocal.layers.length, 'algorithmic'),
    ],
    observations: [
      ...(fastestSec ? [obs('Section la plus dense', `« ${fastestSec.label} » concentre le débit le plus élevé.`, 'algorithmic', 0.72, [sectionRef(fastestSec)])] : []),
      ...p.vocal.techniques.slice(0, 2).map((t) => obs(t, `Technique repérée de façon récurrente.`, 'ai_interpretation', 0.6, vocalSections.slice(0, 1).map(sectionRef))),
    ],
    recommendations: [rec('Respiration', 'Ménager une mesure sans voix avant le dernier refrain accentuerait son impact.', refsOf(sections, 'chorus').slice(-1))],
    origin: 'demo',
    details: { rangeLow: p.vocal.rangeLow, rangeHigh: p.vocal.rangeHigh, techniques: p.vocal.techniques, layers: p.vocal.layers, flow },
  };
}

function buildLyrics(p: DemoProfile, st: MusicalStructure): LyricsAnalysis {
  const lines: LyricLine[] = [];
  st.sections.forEach((s) => {
    const src = p.lyrics.bySection[s.kind];
    if (!src || src.length === 0) return;
    const repeats = Math.max(1, Math.floor(s.bars / (src.length * 2)));
    const all = Array.from({ length: repeats }, () => src).flat();
    const step = (s.end - s.start) / all.length;
    all.forEach((l, i) => lines.push({ start: Math.round((s.start + i * step) * 100) / 100, text: l.text, rhyme: l.rhyme, sectionId: s.id }));
  });
  const uniqueWords = new Set(
    lines.flatMap((l) => l.text.toLowerCase().replace(/[^\p{L}' ]/gu, ' ').split(/\s+/).filter((w) => w.length > 2)),
  ).size;
  const rhymes = new Set(lines.map((l) => l.rhyme).filter(Boolean)).size;
  const hook = first(st.sections, 'chorus', 'drop');
  return {
    kind: 'lyrics',
    title: 'Paroles',
    summary: `${p.lyrics.language}. Thèmes : ${p.lyrics.themes.join(', ').toLowerCase()}. Schéma : ${p.lyrics.rhymeScheme}.`,
    plain: `Les paroles parlent de ${p.lyrics.themes.join(', ').toLowerCase()}. Les fins de phrases riment entre elles (même couleur = même rime) et le refrain répète une formule courte, facile à retenir.`,
    advanced: `${lines.length} lignes transcrites, ${uniqueWords} mots distincts. Schéma ${p.lyrics.rhymeScheme} ; ${rhymes} familles de rimes. Le hook concentre les répétitions et les voyelles ouvertes, favorables au chant.`,
    confidence: confidence(0.64),
    measures: [
      m('Langue', p.lyrics.language, 'algorithmic'),
      m('Lignes', lines.length, 'algorithmic'),
      m('Mots distincts', uniqueWords, 'measurement', undefined, 'Calculé sur les paroles de démonstration.'),
      m('Familles de rimes', rhymes, 'algorithmic'),
    ],
    observations: [
      obs('Schéma de rimes', p.lyrics.rhymeScheme, 'algorithmic', 0.7, refsOf(st.sections, 'verse').slice(0, 1)),
      ...(hook ? [obs('Hook', `La formule « ${p.lyrics.bySection[hook.kind]?.[0]?.text ?? ''} » ouvre et structure le refrain.`, 'ai_interpretation', 0.68, [sectionRef(hook)])] : []),
    ],
    recommendations: [rec('Image finale', 'Faire évoluer une ligne du dernier refrain (variation de sens) pour conclure le récit.', refsOf(st.sections, 'chorus', 'drop').slice(-1))],
    origin: 'demo',
    details: {
      language: p.lyrics.language,
      themes: p.lyrics.themes,
      rhymeScheme: p.lyrics.rhymeScheme,
      lines,
      disclaimer: 'Paroles inventées pour la démonstration SONAR — aucune transcription réelle n’a été effectuée.',
    },
  };
}

function buildArrangement(p: DemoProfile, st: MusicalStructure): ArrangementAnalysis {
  const density = st.sections.map((s) => ({ sectionId: s.id, label: s.label, layers: s.instruments.length }));
  const build = st.sections.find((s, i) => i > 0 && s.instruments.length > (st.sections[i - 1]?.instruments.length ?? 0));
  return {
    kind: 'arrangement',
    title: 'Arrangement',
    summary: `Forme : ${st.form}. ${st.sections.length} sections, densité de ${Math.min(...density.map((d) => d.layers))} à ${Math.max(...density.map((d) => d.layers))} couches.`,
    plain: `L’arrangement organise qui joue quand. Ici, les instruments arrivent progressivement, puis certains se retirent pour créer des respirations avant les moments forts.`,
    advanced: `Construction par blocs de ${p.style === 'house' ? '8/16' : '4/8'} mesures. Techniques : ajout/retrait de couches, coupures de pulsation avant les impacts, variations d’instrumentation sur les répétitions.`,
    confidence: confidence(0.76),
    measures: [
      m('Sections', st.sections.length, 'algorithmic'),
      m('Mesures', st.sections.reduce((s, x) => s + x.bars, 0), 'algorithmic'),
      m('Densité moyenne', Math.round((density.reduce((s, d) => s + d.layers, 0) / density.length) * 10) / 10, 'algorithmic', 'couches'),
    ],
    observations: [
      ...(build ? [obs('Première montée', `« ${build.label} » ajoute des couches par rapport à la section précédente.`, 'algorithmic', 0.8, [sectionRef(build)])] : []),
      obs('Respiration', 'Les sections dépouillées servent de tremplin aux sections pleines qui suivent.', 'ai_interpretation', 0.66, refsOf(st.sections, 'bridge', 'breakdown', 'intro').slice(0, 2)),
    ],
    recommendations: [rec('Contre-mélodie', 'Ajouter une contre-mélodie discrète sur la deuxième occurrence du couplet pour éviter la répétition.', refsOf(st.sections, 'verse').slice(1, 2))],
    origin: 'demo',
    details: { density, techniques: ['Ajout progressif de couches', 'Coupure avant impact', 'Variation sur les répétitions'] },
  };
}

function buildMix(p: DemoProfile, st: MusicalStructure, local?: LocalAudioMeasurements): MixAnalysis {
  const bands = ['Sub', 'Basses', 'Bas-médium', 'Médium', 'Haut-médium', 'Aigus', 'Air'];
  const ref = [0.72, 0.8, 0.7, 0.62, 0.55, 0.48, 0.32];
  const spectralBalance = bands.map((band, i) => ({
    band,
    reference: ref[i] ?? 0.5,
    value: Math.round(Math.min(1, Math.max(0.1, (ref[i] ?? 0.5) + p.mix.tilt * (i - 3) * 0.05 + (i === 0 && p.style === 'trap' ? 0.15 : 0))) * 100) / 100,
  }));
  const stereoWidth = bands.map((band, i) => ({ band, width: Math.round(Math.min(1, i < 2 ? 0.1 : p.mix.width * (0.6 + i * 0.1)) * 100) / 100 }));
  const localMeasures: Measure[] = local
    ? [
        { id: nid('m'), label: 'Crête mesurée', value: formatDb(local.peakDbfs).replace(' dB', ''), unit: 'dBFS', provenance: 'measurement', origin: local.origin },
        { id: nid('m'), label: 'RMS mesuré', value: formatDb(local.rmsDbfs).replace(' dB', ''), unit: 'dBFS', provenance: 'measurement', origin: local.origin },
        { id: nid('m'), label: 'Facteur de crête', value: local.crestDb, unit: 'dB', provenance: 'measurement', origin: local.origin },
        ...(local.stereoCorrelation !== null
          ? [{ id: nid('m'), label: 'Corrélation stéréo', value: local.stereoCorrelation, provenance: 'measurement' as const, origin: local.origin }]
          : []),
      ]
    : [];
  return {
    kind: 'mix',
    title: 'Mixage & mastering',
    summary: `${p.mix.integratedLufs} LUFS intégrés (démo), true peak ${p.mix.truePeakDbtp} dBTP, plage dynamique ${p.mix.lra} LU.`,
    plain: `Le mixage équilibre le volume de chaque élément ; le mastering fixe le volume global. Ce morceau est ${p.mix.integratedLufs > -10 ? 'mastérisé fort, typique des plateformes de streaming et des clubs' : 'mastérisé avec de la marge, ce qui préserve les nuances'}.`,
    advanced: `Balance spectrale ${p.mix.tilt < 0 ? 'chaude (pente descendante)' : 'brillante'}, image stéréo ${p.mix.width > 0.6 ? 'large' : 'resserrée'} au-dessus de 300 Hz, basses mono. LRA de ${p.mix.lra} LU.`,
    confidence: confidence(0.79),
    measures: [
      ...localMeasures,
      m('Loudness intégré', p.mix.integratedLufs, 'measurement', 'LUFS', 'Valeur de démonstration.'),
      m('True peak', p.mix.truePeakDbtp, 'measurement', 'dBTP', 'Valeur de démonstration.'),
      m('Plage dynamique (LRA)', p.mix.lra, 'measurement', 'LU', 'Valeur de démonstration.'),
      m('Largeur stéréo', Math.round(p.mix.width * 100), 'measurement', '%', 'Valeur de démonstration.'),
    ],
    observations: [
      obs('Basses centrées', 'Les fréquences sous 120 Hz sont quasiment mono, ce qui garantit l’impact sur systèmes club et mobile.', 'measurement', 0.83),
      obs('Voix en avant', 'La voix lead occupe le haut-médium avec peu de masquage des instruments.', 'ai_interpretation', 0.69, refsOf(st.sections, 'verse', 'chorus').slice(0, 2)),
    ],
    recommendations: [rec('Contrôle des sibilantes', 'Un de-esser léger sur la voix lead adoucirait la zone 6–8 kHz sur les refrains.', refsOf(st.sections, 'chorus').slice(0, 1))],
    origin: 'demo',
    details: { spectralBalance, stereoWidth, loudness: { integratedLufs: p.mix.integratedLufs, truePeakDbtp: p.mix.truePeakDbtp, lra: p.mix.lra } },
  };
}

function buildIdentity(p: DemoProfile, st: MusicalStructure): IdentityAnalysis {
  const rng = createRng(hashString(p.id + 'id'));
  const avgEnergy = st.sections.reduce((s, x) => s + x.energy, 0) / Math.max(1, st.sections.length);
  const moods = [
    { axis: 'Énergie', value: Math.round(avgEnergy * 100) },
    { axis: 'Luminosité', value: p.mode === 'majeur' ? 70 : 35 },
    { axis: 'Organique', value: p.style === 'soul' || p.style === 'boombap' ? 78 : 28 },
    { axis: 'Tension', value: Math.round(40 + rng() * 40) },
    { axis: 'Intimité', value: p.style === 'soul' ? 82 : Math.round(30 + rng() * 40) },
    { axis: 'Dansabilité', value: p.style === 'house' ? 88 : Math.round(45 + rng() * 30) },
  ];
  return {
    kind: 'identity',
    title: 'Identité artistique',
    summary: `${p.moods.slice(0, 3).join(', ')}. Univers : ${p.references[0]?.toLowerCase()}.`,
    plain: `L’identité artistique décrit ce qui rend le morceau reconnaissable : son ambiance (${p.moods.join(', ').toLowerCase()}) et ses marqueurs (${p.signature.join(', ').toLowerCase()}).`,
    advanced: `Le titre s’inscrit dans ${p.references.join(', ').toLowerCase()}. Ses marqueurs distinctifs sont ${p.signature.join(', ').toLowerCase()}. Les références citées sont des esthétiques générales, pas des comparaisons à des œuvres précises.`,
    confidence: confidence(0.58),
    measures: moods.map((x) => m(x.axis, x.value, 'ai_interpretation', '/100')),
    observations: p.signature.map((s) => obs(s, 'Marqueur stylistique récurrent sur l’ensemble du morceau.', 'ai_interpretation', 0.6)),
    recommendations: [rec('Renforcer la signature', `Systématiser « ${p.signature[0]?.toLowerCase()} » sur les prochains titres pour ancrer l’identité.`)],
    origin: 'demo',
    details: { moods, references: p.references, signature: p.signature },
  };
}

function buildAcoustics(p: DemoProfile, st: MusicalStructure, local?: LocalAudioMeasurements): AcousticsAnalysis {
  const rng = createRng(hashString(p.id + 'ac'));
  const duration = st.sections[st.sections.length - 1]?.end ?? 1;
  const spectralCentroid = Array.from({ length: 60 }, (_, i) => {
    const t = (i / 59) * duration;
    const sec = st.sections.find((s) => t >= s.start && t <= s.end);
    return { t: Math.round(t * 10) / 10, hz: Math.round(1200 + (sec?.energy ?? 0.5) * 1800 + (rng() - 0.5) * 300) };
  });
  const bands = ['20–60', '60–250', '250–500', '500–2k', '2k–4k', '4k–8k', '8k–20k'].map((band, i) => ({
    band,
    energy: Math.round(Math.max(0.05, 0.9 - i * 0.11 + (rng() - 0.5) * 0.1) * 100) / 100,
  }));
  const localMeasures: Measure[] = local
    ? [
        { id: nid('m'), label: 'Dispersion dynamique', value: local.dynamicSpreadDb, unit: 'dB', provenance: 'measurement', origin: local.origin, hint: 'Écart P95–P10 du RMS court terme.' },
        { id: nid('m'), label: 'Écrêtage', value: Math.round(local.clippedRatio * 100000) / 1000, unit: '%', provenance: 'measurement', origin: local.origin },
        { id: nid('m'), label: 'Fréquence décodée', value: local.decodedSampleRate, unit: 'Hz', provenance: 'measurement', origin: local.origin },
      ]
    : [];
  return {
    kind: 'acoustics',
    title: 'Analyse acoustique',
    summary: `Centroïde spectral moyen ${Math.round(spectralCentroid.reduce((s, x) => s + x.hz, 0) / spectralCentroid.length)} Hz (démo).${local ? ' Mesures locales disponibles.' : ''}`,
    plain: 'L’analyse acoustique décrit le son lui-même : où se situe l’énergie dans les graves et les aigus, et comment elle évolue dans le temps.',
    advanced: 'Le centroïde spectral suit la courbe d’énergie : il monte sur les sections pleines (plus d’harmoniques aiguës) et redescend sur les sections dépouillées.',
    confidence: confidence(0.81),
    measures: [...localMeasures, m('Bande dominante', bands[0]?.band ?? '', 'measurement', 'Hz', 'Valeur de démonstration.')],
    observations: [obs('Brillance liée à l’énergie', 'Corrélation forte entre énergie et centroïde spectral.', 'measurement', 0.74, refsOf(st.sections, 'chorus', 'drop').slice(0, 1))],
    recommendations: [],
    origin: 'demo',
    details: { spectralCentroid, bands },
  };
}

export function buildModules(p: DemoProfile, st: MusicalStructure, local?: LocalAudioMeasurements): AnalysisModules {
  seq = 0;
  return {
    production: buildProduction(p, st),
    composition: buildComposition(p, st),
    vocals: buildVocals(p, st),
    lyrics: buildLyrics(p, st),
    arrangement: buildArrangement(p, st),
    mix: buildMix(p, st, local),
    identity: buildIdentity(p, st),
    acoustics: buildAcoustics(p, st, local),
  };
}
