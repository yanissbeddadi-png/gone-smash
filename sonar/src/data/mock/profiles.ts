/**
 * Profils musicaux de DÉMONSTRATION.
 *
 * Chaque profil décrit un morceau fictif. L'audio correspondant est synthétisé dans
 * le navigateur à partir de ces mêmes paramètres (voir services/audio/demo-synth.ts),
 * ce qui garantit que la structure affichée correspond à ce que l'on entend.
 * Les artistes, titres et paroles sont inventés pour SONAR.
 */
import type { InstrumentPresence, SectionKind, StemKind } from '@/types';

export type SynthStyle = 'trap' | 'house' | 'soul' | 'boombap';

export interface ProfileInstrument {
  name: string;
  family: InstrumentPresence['family'];
  role: string;
  stem: StemKind;
  activeIn: SectionKind[];
}

export interface DemoProfile {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: string;
  hue: number;
  style: SynthStyle;
  genre: string;
  subgenres: string[];
  bpm: number;
  tonic: string;
  mode: 'majeur' | 'mineur';
  scale: string[];
  sections: { kind: SectionKind; bars: number }[];
  chords: Partial<Record<SectionKind, string[]>>;
  romans: Partial<Record<SectionKind, string[]>>;
  instruments: ProfileInstrument[];
  moods: string[];
  artisticSummary: string;
  technicalSummary: string;
  highlights: string[];
  signature: string[];
  references: string[];
  vocal: {
    rangeLow: string;
    rangeHigh: string;
    techniques: string[];
    layers: { name: string; description: string }[];
    syllablesPerSecond: Partial<Record<SectionKind, number>>;
  };
  lyrics: {
    language: string;
    themes: string[];
    rhymeScheme: string;
    bySection: Partial<Record<SectionKind, { text: string; rhyme: string | null }[]>>;
  };
  mix: { integratedLufs: number; truePeakDbtp: number; lra: number; tilt: number; width: number };
  tags: string[];
}

const L = (text: string, rhyme: string | null = null) => ({ text, rhyme });

export const demoProfiles: DemoProfile[] = [
  {
    id: 'nuit-blanche',
    title: 'Nuit Blanche',
    artist: 'Lyna Vos',
    album: 'Halogène (démo)',
    year: '2026',
    hue: 222,
    style: 'trap',
    genre: 'Rap',
    subgenres: ['Trap mélodique', 'Cloud rap'],
    bpm: 140,
    tonic: 'F#',
    mode: 'mineur',
    scale: ['F#', 'G#', 'A', 'B', 'C#', 'D', 'E'],
    sections: [
      { kind: 'intro', bars: 8 },
      { kind: 'verse', bars: 16 },
      { kind: 'chorus', bars: 16 },
      { kind: 'verse', bars: 16 },
      { kind: 'chorus', bars: 16 },
      { kind: 'bridge', bars: 8 },
      { kind: 'chorus', bars: 16 },
      { kind: 'outro', bars: 8 },
    ],
    chords: {
      intro: ['F#m', 'D', 'A', 'E'],
      verse: ['F#m', 'D', 'A', 'E'],
      chorus: ['D', 'E', 'F#m', 'C#m'],
      bridge: ['Bm', 'A', 'D', 'E'],
      outro: ['F#m', 'D', 'A', 'E'],
    },
    romans: {
      intro: ['i', 'VI', 'III', 'VII'],
      verse: ['i', 'VI', 'III', 'VII'],
      chorus: ['VI', 'VII', 'i', 'v'],
      bridge: ['iv', 'III', 'VI', 'VII'],
      outro: ['i', 'VI', 'III', 'VII'],
    },
    instruments: [
      { name: 'Kick 808', family: 'percussions', role: 'Pulsation et sub', stem: 'drums', activeIn: ['verse', 'chorus', 'bridge'] },
      { name: 'Snare / clap', family: 'percussions', role: 'Contretemps en half-time', stem: 'drums', activeIn: ['verse', 'chorus'] },
      { name: 'Hi-hats roulés', family: 'percussions', role: 'Subdivision en doubles-croches', stem: 'drums', activeIn: ['verse', 'chorus', 'bridge'] },
      { name: 'Basse 808 glissée', family: 'basses', role: 'Fondamentale et glides', stem: 'bass', activeIn: ['verse', 'chorus', 'bridge'] },
      { name: 'Nappe granuleuse', family: 'synthés', role: 'Lit harmonique', stem: 'other', activeIn: ['intro', 'verse', 'chorus', 'bridge', 'outro'] },
      { name: 'Pluck cristallin', family: 'synthés', role: 'Contre-chant', stem: 'other', activeIn: ['chorus'] },
      { name: 'Voix lead', family: 'voix', role: 'Couplets rappés, refrain chanté', stem: 'vocals', activeIn: ['verse', 'chorus', 'bridge'] },
    ],
    moods: ['Nocturne', 'Mélancolique', 'Tendu', 'Introspectif'],
    artisticSummary:
      'Un morceau de trap mélodique nocturne qui oppose des couplets rappés serrés à un refrain chanté plus aérien. L’ambiance repose sur une nappe granuleuse en fa dièse mineur et une 808 très présente qui glisse entre les notes, donnant une sensation de vertige contenu.',
    technicalSummary:
      'Tempo de 140 BPM ressenti en half-time, grille i–VI–III–VII sur les couplets, refrain qui démarre sur le VI pour créer une ouverture. Mix centré sur le sub (40–60 Hz) avec des hi-hats très larges et une voix lead compressée et proche.',
    highlights: [
      'Bascule couplet → refrain sur le VIe degré : ouverture harmonique nette.',
      'Pont dépouillé (snare coupée) qui relance le dernier refrain.',
      'Glides de 808 utilisés comme ponctuations en fin de phrase.',
    ],
    signature: ['808 glissée comme élément mélodique', 'Contraste rappé / chanté', 'Textures granuleuses lo-fi'],
    references: ['Trap mélodique francophone fin 2010s', 'Cloud rap', 'Esthétique lo-fi nocturne'],
    vocal: {
      rangeLow: 'A2',
      rangeHigh: 'E4',
      techniques: ['Flow en triolets', 'Ad-libs en écho', 'Voix doublée sur les fins de phrase', 'Autotune léger sur le refrain'],
      layers: [
        { name: 'Lead', description: 'Voix principale, très présente au centre.' },
        { name: 'Doubles', description: 'Doublures serrées sur les mots-clés du refrain.' },
        { name: 'Ad-libs', description: 'Interjections spatialisées, réverb longue.' },
      ],
      syllablesPerSecond: { verse: 5.6, chorus: 3.2, bridge: 2.4 },
    },
    lyrics: {
      language: 'Français',
      themes: ['Insomnie', 'Ambition', 'Solitude urbaine'],
      rhymeScheme: 'AABB sur les couplets, ABAB sur le refrain',
      bySection: {
        verse: [
          L('Les néons grésillent au bout de ma rue', 'A'),
          L('J’compte les étages, j’ai la tête perdue', 'A'),
          L('Le bitume garde la chaleur du jour', 'B'),
          L('Et moi j’garde les mots pour plus tard, pour toujours', 'B'),
          L('Trois heures du mat’, l’écran comme seul phare', 'C'),
          L('J’écris des plans sur la buée du miroir', 'C'),
          L('Ils dorment tous, moi j’entends le moteur', 'D'),
          L('De cette ville qui tourne à contre-cœur', 'D'),
        ],
        chorus: [
          L('Nuit blanche, je reste éveillée', 'A'),
          L('Les phares dessinent ce que j’ai rêvé', 'B'),
          L('Nuit blanche, rien n’est oublié', 'A'),
          L('Je tiens debout tant que la ville est réveillée', 'B'),
        ],
        bridge: [L('Et si le jour se lève sans moi', 'A'), L('Je garderai la nuit au bout des doigts', 'A')],
      },
    },
    mix: { integratedLufs: -8.4, truePeakDbtp: -0.6, lra: 5.1, tilt: -0.2, width: 0.62 },
    tags: ['Rap', 'Trap', 'Démo'],
  },
  {
    id: 'glass-horizon',
    title: 'Glass Horizon',
    artist: 'Aurelle',
    album: 'Horizons (démo)',
    year: '2026',
    hue: 262,
    style: 'house',
    genre: 'Électronique',
    subgenres: ['Deep house', 'Melodic house'],
    bpm: 122,
    tonic: 'A',
    mode: 'mineur',
    scale: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    sections: [
      { kind: 'intro', bars: 16 },
      { kind: 'verse', bars: 16 },
      { kind: 'breakdown', bars: 8 },
      { kind: 'drop', bars: 16 },
      { kind: 'bridge', bars: 8 },
      { kind: 'breakdown', bars: 8 },
      { kind: 'drop', bars: 16 },
      { kind: 'outro', bars: 8 },
    ],
    chords: {
      intro: ['Am7', 'Fmaj7', 'C', 'G'],
      verse: ['Am7', 'Fmaj7', 'C', 'G'],
      breakdown: ['Fmaj7', 'G', 'Em7', 'Am7'],
      drop: ['Am7', 'Fmaj7', 'Dm7', 'Em7'],
      bridge: ['Dm7', 'Em7', 'Fmaj7', 'G'],
      outro: ['Am7', 'Fmaj7', 'C', 'G'],
    },
    romans: {
      intro: ['i7', 'VImaj7', 'III', 'VII'],
      verse: ['i7', 'VImaj7', 'III', 'VII'],
      breakdown: ['VImaj7', 'VII', 'v7', 'i7'],
      drop: ['i7', 'VImaj7', 'iv7', 'v7'],
      bridge: ['iv7', 'v7', 'VImaj7', 'VII'],
      outro: ['i7', 'VImaj7', 'III', 'VII'],
    },
    instruments: [
      { name: 'Kick four-on-the-floor', family: 'percussions', role: 'Pulsation continue', stem: 'drums', activeIn: ['intro', 'verse', 'drop', 'bridge', 'outro'] },
      { name: 'Hi-hat ouvert', family: 'percussions', role: 'Contretemps', stem: 'drums', activeIn: ['verse', 'drop', 'bridge'] },
      { name: 'Clap', family: 'percussions', role: 'Temps 2 et 4', stem: 'drums', activeIn: ['verse', 'drop'] },
      { name: 'Basse sub pulsée', family: 'basses', role: 'Ostinato en croches décalées', stem: 'bass', activeIn: ['verse', 'drop', 'bridge'] },
      { name: 'Pad analogique', family: 'synthés', role: 'Accords tenus, filtre ouvert progressivement', stem: 'other', activeIn: ['intro', 'verse', 'breakdown', 'drop', 'bridge', 'outro'] },
      { name: 'Arpège', family: 'synthés', role: 'Moteur rythmique mélodique', stem: 'other', activeIn: ['drop', 'bridge'] },
      { name: 'Vocal chops', family: 'voix', role: 'Hook découpé et pitché', stem: 'vocals', activeIn: ['breakdown', 'drop'] },
    ],
    moods: ['Hypnotique', 'Lumineux', 'Aérien', 'Euphorique'],
    artisticSummary:
      'Une deep house mélodique construite sur une montée lente : le pad s’ouvre par paliers, les breakdowns suspendent la pulsation et les drops réinstallent le groove avec un arpège qui donne l’impression d’avancer vers la lumière.',
    technicalSummary:
      '122 BPM, structure DJ-friendly en blocs de 8 et 16 mesures, la mineur avec accords de septième. Kick et basse alternés (sidechain marqué), image stéréo très large sur pad et arpège, intro et outro mixables.',
    highlights: [
      'Intro de 16 mesures pensée pour le mix DJ.',
      'Breakdown sans kick qui fait respirer les vocal chops.',
      'Drop 2 identique au drop 1 mais avec arpège plus filtré-ouvert.',
    ],
    signature: ['Ouverture progressive du filtre', 'Vocal chops comme hook', 'Groove kick/basse en sidechain'],
    references: ['Deep house mélodique européenne', 'Musique de club progressive', 'Esthétique « sunrise set »'],
    vocal: {
      rangeLow: 'E4',
      rangeHigh: 'A5',
      techniques: ['Chops découpés au 1/8', 'Pitch +12 sur les répétitions', 'Réverb gelée en fin de breakdown'],
      layers: [
        { name: 'Chops principaux', description: 'Fragments de voix rythmiques, au centre.' },
        { name: 'Échos', description: 'Delay ping-pong au 3/16 très large.' },
      ],
      syllablesPerSecond: { breakdown: 1.6, drop: 2.8 },
    },
    lyrics: {
      language: 'Anglais (fragments)',
      themes: ['Horizon', 'Lumière', 'Mouvement'],
      rhymeScheme: 'Répétitions (hook)',
      bySection: {
        breakdown: [L('Hold the light', 'A'), L('Through the glass', 'B'), L('Hold the light', 'A'), L('Let it pass', 'B')],
        drop: [L('Glass — horizon', 'A'), L('Hold the light', 'B'), L('Glass — horizon', 'A'), L('Hold the light', 'B')],
      },
    },
    mix: { integratedLufs: -9.1, truePeakDbtp: -1.0, lra: 6.4, tilt: 0.1, width: 0.78 },
    tags: ['House', 'Club', 'Démo'],
  },
  {
    id: 'velours',
    title: 'Velours',
    artist: 'Maé Sorel',
    album: 'Lumière basse (démo)',
    year: '2025',
    hue: 32,
    style: 'soul',
    genre: 'R&B / Soul',
    subgenres: ['Neo-soul', 'R&B alternatif'],
    bpm: 84,
    tonic: 'Eb',
    mode: 'majeur',
    scale: ['Eb', 'F', 'G', 'Ab', 'Bb', 'C', 'D'],
    sections: [
      { kind: 'intro', bars: 4 },
      { kind: 'verse', bars: 8 },
      { kind: 'pre_chorus', bars: 4 },
      { kind: 'chorus', bars: 8 },
      { kind: 'verse', bars: 8 },
      { kind: 'pre_chorus', bars: 4 },
      { kind: 'chorus', bars: 8 },
      { kind: 'bridge', bars: 4 },
      { kind: 'chorus', bars: 8 },
      { kind: 'outro', bars: 4 },
    ],
    chords: {
      intro: ['Ebmaj7', 'Cm7', 'Fm7', 'Bb7'],
      verse: ['Ebmaj7', 'Cm7', 'Fm7', 'Bb7'],
      pre_chorus: ['Abmaj7', 'Gm7', 'Fm7', 'Bb7'],
      chorus: ['Abmaj7', 'Bb7', 'Gm7', 'Cm7'],
      bridge: ['Cm7', 'Abmaj7', 'Fm7', 'Bb7'],
      outro: ['Ebmaj7', 'Cm7', 'Fm7', 'Bb7'],
    },
    romans: {
      intro: ['Imaj7', 'vi7', 'ii7', 'V7'],
      verse: ['Imaj7', 'vi7', 'ii7', 'V7'],
      pre_chorus: ['IVmaj7', 'iii7', 'ii7', 'V7'],
      chorus: ['IVmaj7', 'V7', 'iii7', 'vi7'],
      bridge: ['vi7', 'IVmaj7', 'ii7', 'V7'],
      outro: ['Imaj7', 'vi7', 'ii7', 'V7'],
    },
    instruments: [
      { name: 'Batterie acoustique swinguée', family: 'percussions', role: 'Groove laid-back', stem: 'drums', activeIn: ['verse', 'pre_chorus', 'chorus', 'bridge'] },
      { name: 'Basse électrique', family: 'basses', role: 'Lignes mélodiques, notes fantômes', stem: 'bass', activeIn: ['verse', 'pre_chorus', 'chorus', 'bridge', 'outro'] },
      { name: 'Rhodes', family: 'claviers', role: 'Accords étendus, trémolo', stem: 'other', activeIn: ['intro', 'verse', 'pre_chorus', 'chorus', 'bridge', 'outro'] },
      { name: 'Cordes', family: 'cordes', role: 'Tenues sur les refrains', stem: 'other', activeIn: ['chorus'] },
      { name: 'Voix lead', family: 'voix', role: 'Chant intime, mélismes', stem: 'vocals', activeIn: ['verse', 'pre_chorus', 'chorus', 'bridge'] },
      { name: 'Chœurs', family: 'voix', role: 'Harmonies à trois voix', stem: 'vocals', activeIn: ['chorus'] },
    ],
    moods: ['Chaleureux', 'Sensuel', 'Apaisé', 'Nostalgique'],
    artisticSummary:
      'Une neo-soul intime et feutrée : la voix reste proche, presque chuchotée sur les couplets, puis s’ouvre en harmonies sur le refrain. Le Rhodes et la basse dialoguent avec beaucoup d’espace, dans un groove volontairement en retard sur le temps.',
    technicalSummary:
      '84 BPM avec swing de doubles-croches (~58 %), mi bémol majeur, cadences ii–V et accords de septième majeure. Dynamique préservée (LRA élevé), bas-médium chaud, voix légèrement saturée à bande.',
    highlights: [
      'Pré-refrain sur le IVe degré qui prépare l’ouverture.',
      'Refrain finissant sur vi7 : résolution volontairement suspendue.',
      'Pont réduit au Rhodes et à la voix avant le dernier refrain.',
    ],
    signature: ['Groove en retard sur le temps', 'Harmonies vocales serrées', 'Rhodes avec trémolo'],
    references: ['Neo-soul début 2000s', 'R&B alternatif contemporain', 'Production organique « live room »'],
    vocal: {
      rangeLow: 'G3',
      rangeHigh: 'C5',
      techniques: ['Mélismes en fin de phrase', 'Voix soufflée sur les couplets', 'Harmonies en tierces', 'Vibrato tardif'],
      layers: [
        { name: 'Lead', description: 'Voix principale, compressée doucement.' },
        { name: 'Chœurs', description: 'Trois voix en tierces, panoramisées.' },
        { name: 'Doubles', description: 'Doublure à l’octave sur le dernier refrain.' },
      ],
      syllablesPerSecond: { verse: 2.6, pre_chorus: 2.2, chorus: 1.9, bridge: 1.5 },
    },
    lyrics: {
      language: 'Français',
      themes: ['Tendresse', 'Souvenir', 'Lenteur'],
      rhymeScheme: 'ABAB',
      bySection: {
        verse: [
          L('Tes mots posés comme une lampe', 'A'),
          L('Sur le bord de la fenêtre', 'B'),
          L('La ville se tait, rien ne campe', 'A'),
          L('Que l’envie de disparaître', 'B'),
        ],
        pre_chorus: [L('Encore un peu, reste encore', 'A'), L('Le temps ralentit dehors', 'A')],
        chorus: [
          L('Velours, velours', 'A'),
          L('Ta voix en contre-jour', 'A'),
          L('Velours, velours', 'A'),
          L('Rien ne presse, mon amour', 'A'),
        ],
        bridge: [L('Et si demain ressemble à ça', 'A'), L('Je ne demanderai pas', 'A')],
      },
    },
    mix: { integratedLufs: -12.2, truePeakDbtp: -1.2, lra: 8.9, tilt: -0.4, width: 0.55 },
    tags: ['Soul', 'R&B', 'Démo'],
  },
  {
    id: 'lignes-de-fuite',
    title: 'Lignes de fuite',
    artist: 'Kōda',
    album: 'Perspective (démo)',
    year: '2026',
    hue: 168,
    style: 'boombap',
    genre: 'Hip-hop',
    subgenres: ['Boom bap', 'Jazz rap'],
    bpm: 90,
    tonic: 'D',
    mode: 'mineur',
    scale: ['D', 'E', 'F', 'G', 'A', 'Bb', 'C'],
    sections: [
      { kind: 'intro', bars: 4 },
      { kind: 'verse', bars: 16 },
      { kind: 'chorus', bars: 8 },
      { kind: 'verse', bars: 16 },
      { kind: 'chorus', bars: 8 },
      { kind: 'outro', bars: 8 },
    ],
    chords: {
      intro: ['Dm7', 'Bbmaj7', 'Gm7', 'A7'],
      verse: ['Dm7', 'Bbmaj7', 'Gm7', 'A7'],
      chorus: ['Gm7', 'A7', 'Dm7', 'Bbmaj7'],
      outro: ['Dm7', 'Bbmaj7', 'Gm7', 'A7'],
    },
    romans: {
      intro: ['i7', 'VImaj7', 'iv7', 'V7'],
      verse: ['i7', 'VImaj7', 'iv7', 'V7'],
      chorus: ['iv7', 'V7', 'i7', 'VImaj7'],
      outro: ['i7', 'VImaj7', 'iv7', 'V7'],
    },
    instruments: [
      { name: 'Kick et snare échantillonnés', family: 'percussions', role: 'Boom bap swingué', stem: 'drums', activeIn: ['verse', 'chorus', 'outro'] },
      { name: 'Contrebasse', family: 'basses', role: 'Walking simplifiée', stem: 'bass', activeIn: ['verse', 'chorus', 'outro'] },
      { name: 'Piano jazz (sample)', family: 'claviers', role: 'Boucle principale', stem: 'other', activeIn: ['intro', 'verse', 'chorus', 'outro'] },
      { name: 'Scratchs', family: 'fx', role: 'Ponctuation du refrain', stem: 'other', activeIn: ['chorus'] },
      { name: 'Voix rappée', family: 'voix', role: 'Couplets denses, refrain scandé', stem: 'vocals', activeIn: ['verse', 'chorus'] },
    ],
    moods: ['Réfléchi', 'Urbain', 'Feutré'],
    artisticSummary:
      'Un boom bap jazz au tempo posé, centré sur l’écriture : la boucle de piano tourne sans relâche pendant que la voix déroule des couplets denses aux multisyllabiques travaillées.',
    technicalSummary:
      '90 BPM avec swing prononcé, ré mineur, boucle de quatre accords avec dominante A7 (couleur harmonique mineure). Saturation à bande sur le bus batterie, voix sèche très en avant.',
    highlights: ['Boucle de piano constante comme fil conducteur.', 'Refrain scandé ponctué de scratchs.', 'Outro instrumentale de 8 mesures.'],
    signature: ['Boucle jazz', 'Rimes multisyllabiques', 'Batterie saturée'],
    references: ['Jazz rap des années 1990', 'Boom bap contemporain'],
    vocal: {
      rangeLow: 'G2',
      rangeHigh: 'C4',
      techniques: ['Multisyllabiques', 'Placement en retard sur le temps', 'Respirations audibles'],
      layers: [{ name: 'Lead', description: 'Voix sèche, centrée.' }],
      syllablesPerSecond: { verse: 4.8, chorus: 3.0 },
    },
    lyrics: {
      language: 'Français',
      themes: ['Perspective', 'Ville', 'Transmission'],
      rhymeScheme: 'AAAA (rimes suivies multisyllabiques)',
      bySection: {
        verse: [
          L('Je trace des lignes de fuite sur un carnet usé', 'A'),
          L('Les angles de la ville me regardent m’amuser', 'A'),
          L('Chaque rue est un vers, chaque pas une virgule', 'B'),
          L('Le point de vue change quand la lumière recule', 'B'),
        ],
        chorus: [L('Lignes de fuite, je regarde au loin', 'A'), L('Le point de fuite au bout de mes mains', 'A')],
      },
    },
    mix: { integratedLufs: -10.3, truePeakDbtp: -0.8, lra: 6.9, tilt: -0.3, width: 0.48 },
    tags: ['Hip-hop', 'Boom bap', 'Démo'],
  },
];

/**
 * Profil générique utilisé pour les fichiers importés : les valeurs musicales sont
 * des EXEMPLES de démonstration, sans lien avec le contenu réel du fichier.
 */
export const genericProfile: DemoProfile = {
  ...demoProfiles[0]!,
  id: 'generic',
  title: 'Morceau importé',
  artist: 'Artiste inconnu',
  album: '',
  year: '',
  genre: 'Exemple de démonstration',
  subgenres: ['Non analysé'],
  artisticSummary:
    'Exemple de synthèse artistique. Aucun moteur d’analyse n’est encore connecté : ce texte illustre le format du rapport final et ne décrit pas votre fichier.',
  technicalSummary:
    'Exemple de synthèse technique. Seules les mesures marquées « Mesuré » (crête, RMS, dynamique, corrélation stéréo, courbe d’énergie) proviennent réellement de votre fichier.',
  highlights: [
    'Exemple d’événement remarquable (démonstration).',
    'Les sections sont réparties proportionnellement à la durée réelle du fichier.',
    'Le backend SONAR remplacera ces valeurs par une véritable analyse.',
  ],
  tags: ['Import'],
};

export function getProfile(id: string): DemoProfile {
  return demoProfiles.find((p) => p.id === id) ?? genericProfile;
}

export const genreOptions = [
  { id: 'auto', label: 'Détection automatique' },
  { id: 'rap', label: 'Rap / Hip-hop' },
  { id: 'rnb', label: 'R&B / Soul' },
  { id: 'pop', label: 'Pop' },
  { id: 'electronic', label: 'Électronique' },
  { id: 'rock', label: 'Rock' },
  { id: 'jazz', label: 'Jazz' },
  { id: 'classical', label: 'Classique' },
  { id: 'world', label: 'Musiques du monde' },
] as const;
