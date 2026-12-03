/**
 * Assistant SONAR — couche d'abstraction.
 *
 * `DemoAssistantProvider` répond par correspondance d'intentions à partir du rapport
 * de démonstration du projet sélectionné. Aucun modèle de langage n'est appelé.
 * Un futur `LlmAssistantProvider` implémentera la même interface (POST /assistant/messages
 * en streaming, voir docs/API_CONTRACTS.md).
 */
import { moduleMeta } from '@/config/modules';
import { formatDb, formatTime } from '@/lib/format';
import type { AnalysisModule, AssistantBlock, ChatMessage, Project, ProjectAnalysis } from '@/types';

export interface AssistantRequest {
  question: string;
  history: ChatMessage[];
  project: Project | null;
  analysis: ProjectAnalysis | null;
}

export interface AssistantProvider {
  readonly kind: 'demo' | 'llm';
  readonly label: string;
  /** Émet les blocs de réponse au fil de l'eau. */
  respond(req: AssistantRequest, onBlock: (block: AssistantBlock) => void, signal: AbortSignal): Promise<void>;
}

export const DEMO_NOTE =
  'Réponse de démonstration construite à partir des données d’exemple du projet. Aucun modèle de langage n’est connecté.';

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

type Intent =
  | 'tempo'
  | 'harmony'
  | 'structure'
  | 'vocals'
  | 'lyrics'
  | 'mix'
  | 'production'
  | 'highlights'
  | 'identity'
  | 'advice'
  | 'summary';

const INTENTS: { intent: Intent; words: string[] }[] = [
  { intent: 'advice', words: ['conseil', 'ameliorer', 'suggest', 'recommand', 'idee', 'que changer', 'retravailler'] },
  { intent: 'tempo', words: ['bpm', 'tempo', 'rythme', 'vitesse', 'signature', 'mesure'] },
  { intent: 'harmony', words: ['tonalite', 'accord', 'harmon', 'gamme', 'grille', 'cle', 'mineur', 'majeur', 'progression'] },
  { intent: 'lyrics', words: ['parole', 'rime', 'texte', 'theme', 'ecriture', 'hook', 'lyric'] },
  { intent: 'vocals', words: ['voix', 'chant', 'flow', 'tessiture', 'vocal', 'rappe', 'interpret'] },
  { intent: 'mix', words: ['mix', 'master', 'loudness', 'lufs', 'volume', 'stereo', 'crete', 'dynamique', 'rms'] },
  { intent: 'production', words: ['production', 'instrument', 'son', '808', 'synth', 'batterie', 'basse', 'sample', 'effet'] },
  { intent: 'structure', words: ['structure', 'section', 'refrain', 'couplet', 'forme', 'pont', 'intro', 'outro', 'drop', 'arrangement'] },
  { intent: 'highlights', words: ['moment', 'pic', 'energie', 'remarquable', 'evenement', 'fort'] },
  { intent: 'identity', words: ['identite', 'ambiance', 'style', 'genre', 'univers', 'mood', 'humeur', 'influence'] },
  { intent: 'summary', words: ['resume', 'synthese', 'global', 'apercu', 'presente', 'parle moi', 'de quoi'] },
];

export function detectIntent(question: string): Intent | null {
  const q = normalize(question);
  for (const { intent, words } of INTENTS) if (words.some((w) => q.includes(w))) return intent;
  return null;
}

export const suggestedQuestions = [
  'Fais-moi un résumé du morceau',
  'Quel est le BPM et la signature rythmique ?',
  'Quelle est la tonalité et la grille d’accords ?',
  'Comment est construite la structure ?',
  'Analyse la voix et le flow',
  'Quels sont les moments forts ?',
  'Que dit le mixage ?',
  'Quels conseils pour améliorer le titre ?',
];

function answer(intent: Intent | null, a: ProjectAnalysis, project: Project): AssistantBlock[] {
  const { overview, structure, modules, events } = a;
  const sections = structure.sections;
  const firstOf = (...kinds: string[]) => sections.find((s) => kinds.includes(s.kind));
  const ref = (s?: (typeof sections)[number]) => (s ? [{ start: s.start, end: s.end, label: s.label }] : []);

  switch (intent) {
    case 'tempo': {
      const verse = firstOf('verse');
      return [
        { type: 'paragraph', text: `« ${project.name} » tourne à ${overview.bpm.value} BPM en ${overview.timeSignature.value}.` },
        {
          type: 'metrics',
          items: [
            { label: 'Tempo', value: `${overview.bpm.value} BPM` },
            { label: 'Signature', value: overview.timeSignature.value },
            { label: 'Durée', value: formatTime(overview.duration) },
            { label: 'Mesures', value: String(sections.reduce((s, x) => s + x.bars, 0)) },
          ],
        },
        { type: 'paragraph', text: modules.vocals.details.flow.length ? `Côté placement, le débit vocal culmine à ${Math.max(...modules.vocals.details.flow.map((f) => f.syllablesPerSecond))} syllabes/s.` : 'Le morceau ne comporte pas de flow vocal marqué.' },
        ...(verse ? [{ type: 'excerpt' as const, label: `Groove — ${verse.label}`, start: verse.start, end: Math.min(verse.end, verse.start + 8), lane: 'drums' as const }] : []),
      ];
    }
    case 'harmony': {
      const c = modules.composition;
      return [
        { type: 'paragraph', text: c.summary },
        { type: 'heading', text: 'Grilles par section' },
        { type: 'list', items: c.details.progressions.map((p) => `${sections.find((s) => s.id === p.sectionId)?.label ?? ''} : ${p.chords.join(' – ')} (${p.roman.join('–')})`) },
        { type: 'paragraph', text: c.advanced },
        { type: 'timestamps', refs: c.observations.flatMap((o) => o.timestamps).slice(0, 4) },
      ];
    }
    case 'structure':
      return [
        { type: 'paragraph', text: `Forme : ${structure.form}.` },
        { type: 'timestamps', refs: sections.map((s) => ({ start: s.start, end: s.end, label: s.label })) },
        { type: 'paragraph', text: modules.arrangement.plain },
      ];
    case 'vocals': {
      const v = modules.vocals;
      const sec = sections.find((s) => s.id === v.details.flow[0]?.sectionId);
      return [
        { type: 'paragraph', text: v.summary },
        { type: 'list', items: v.details.techniques },
        { type: 'paragraph', text: v.advanced },
        ...(sec ? [{ type: 'excerpt' as const, label: `Voix — ${sec.label}`, start: sec.start, end: Math.min(sec.end, sec.start + 10), lane: 'vocals' as const }] : []),
      ];
    }
    case 'lyrics': {
      const l = modules.lyrics;
      return [
        { type: 'paragraph', text: l.summary },
        { type: 'list', items: l.details.lines.slice(0, 4).map((x) => `${formatTime(x.start)} — ${x.text}${x.rhyme ? ` (${x.rhyme})` : ''}`) },
        { type: 'timestamps', refs: l.details.lines.slice(0, 4).map((x) => ({ start: x.start, label: x.text.slice(0, 32) })) },
        { type: 'note', text: l.details.disclaimer },
      ];
    }
    case 'mix': {
      const mx = modules.mix;
      const local = a.local;
      return [
        { type: 'paragraph', text: mx.summary },
        {
          type: 'metrics',
          items: [
            { label: 'LUFS intégré (démo)', value: String(mx.details.loudness.integratedLufs) },
            { label: 'True peak (démo)', value: `${mx.details.loudness.truePeakDbtp} dBTP` },
            ...(local
              ? [
                  { label: 'Crête mesurée', value: formatDb(local.peakDbfs) + 'FS' },
                  { label: 'RMS mesuré', value: formatDb(local.rmsDbfs) + 'FS' },
                ]
              : []),
          ],
        },
        { type: 'paragraph', text: mx.advanced },
        ...(local ? [] : [{ type: 'note' as const, text: 'Aucune mesure locale pour ce projet : les valeurs de loudness sont des exemples.' }]),
      ];
    }
    case 'production': {
      const p = modules.production;
      return [
        { type: 'paragraph', text: p.summary },
        { type: 'list', items: p.details.instruments.map((i) => `${i.name} — ${i.role}`) },
        { type: 'paragraph', text: p.advanced },
      ];
    }
    case 'highlights': {
      const top = events.filter((e) => ['drop', 'peak', 'transition', 'vocal_entry'].includes(e.type)).slice(0, 5);
      const peak = events.find((e) => e.type === 'peak');
      return [
        { type: 'paragraph', text: 'Voici les moments les plus marquants détectés dans le rapport :' },
        { type: 'timestamps', refs: top.map((e) => ({ start: e.start, end: e.end, label: e.title })) },
        { type: 'list', items: overview.highlights },
        ...(peak ? [{ type: 'excerpt' as const, label: peak.title, start: peak.excerpt.start, end: peak.excerpt.end, lane: peak.excerpt.lane }] : []),
      ];
    }
    case 'identity': {
      const id = modules.identity;
      return [
        { type: 'paragraph', text: `${overview.genre.primary} — ${overview.genre.subgenres.join(', ')}.` },
        { type: 'paragraph', text: id.advanced },
        { type: 'metrics', items: id.details.moods.map((m) => ({ label: m.axis, value: `${m.value}/100` })) },
      ];
    }
    case 'advice': {
      const all: AnalysisModule[] = Object.values(modules);
      const recs = all.flatMap((m) => m.recommendations.map((r) => ({ ...r, module: moduleMeta[m.kind].label })));
      return [
        { type: 'paragraph', text: 'Pistes créatives issues des différents modules (recommandations, pas des vérités) :' },
        { type: 'list', items: recs.slice(0, 5).map((r) => `${r.module} — ${r.title} : ${r.body}`) },
        { type: 'timestamps', refs: recs.flatMap((r) => r.timestamps).slice(0, 4) },
      ];
    }
    case 'summary':
      return [
        { type: 'paragraph', text: overview.artisticSummary },
        { type: 'paragraph', text: overview.technicalSummary },
        {
          type: 'metrics',
          items: [
            { label: 'Genre', value: overview.genre.primary },
            { label: 'Tempo', value: `${overview.bpm.value} BPM` },
            { label: 'Tonalité', value: overview.key.value },
            { label: 'Durée', value: formatTime(overview.duration) },
          ],
        },
        { type: 'timestamps', refs: ref(firstOf('chorus', 'drop')) },
      ];
    default:
      return [
        { type: 'paragraph', text: 'Je n’ai pas de réponse de démonstration pour cette question. En mode démo, je sais répondre sur :' },
        { type: 'list', items: ['le tempo et le rythme', 'la tonalité et les accords', 'la structure', 'la voix et les paroles', 'la production et le mixage', 'les moments forts', 'des pistes d’amélioration'] },
      ];
  }
}

export function buildDemoAnswer(req: AssistantRequest): AssistantBlock[] {
  const intent = detectIntent(req.question);
  if (!req.project || !req.analysis) {
    return [
      { type: 'paragraph', text: 'Sélectionnez un projet analysé pour que je puisse m’appuyer sur son rapport.' },
      { type: 'paragraph', text: 'L’assistant SONAR relie chaque réponse à des passages précis du morceau (références temporelles cliquables et extraits à écouter).' },
      { type: 'note', text: DEMO_NOTE },
    ];
  }
  const blocks = answer(intent, req.analysis, req.project).filter((b) => b.type !== 'timestamps' || b.refs.length > 0);
  if (req.project.track.source.kind === 'upload' || req.project.track.source.kind === 'remote') {
    blocks.push({ type: 'note', text: 'Ce projet est un fichier importé : seules les mesures « mesurées » proviennent de votre fichier, le reste est un exemple.' });
  }
  blocks.push({ type: 'note', text: DEMO_NOTE });
  return blocks;
}

export const demoAssistantProvider: AssistantProvider = {
  kind: 'demo',
  label: 'Assistant de démonstration',
  async respond(req, onBlock, signal) {
    const blocks = buildDemoAnswer(req);
    for (const block of blocks) {
      await new Promise((r) => setTimeout(r, 260 + Math.min(500, JSON.stringify(block).length)));
      if (signal.aborted) return;
      onBlock(block);
    }
  },
};

export const assistantProvider: AssistantProvider = demoAssistantProvider;
