import { FlaskConical } from 'lucide-react';
import type { Project } from '@/types';

export function DemoNotice({ project }: { project: Project }) {
  const upload = project.track.source.kind === 'upload' || project.track.source.kind === 'remote';
  const server = project.track.source.kind === 'remote';
  const musical = server && Boolean(project.backend?.musical);
  return (
    <div className="flex items-start gap-3 rounded-xl border border-warning/20 bg-warning/[0.05] px-4 py-3 text-xs leading-relaxed">
      <FlaskConical size={15} className="mt-0.5 shrink-0 text-warning" />
      {musical ? (
        <p className="text-fg-muted" data-testid="demo-notice-musical">
          <span className="font-medium text-fg">Rapport partiellement réel.</span> Tempo, grille rythmique et tonalité sont <strong className="font-medium text-fg">estimés sur votre
          fichier</strong> par le moteur musical du backend SONAR, comme les mesures marquées <span className="text-success">Mesuré</span> (crête, RMS, loudness, waveform). Genre,
          signature, structure, événements et interprétations restent des données de démonstration qui ne décrivent pas votre fichier.
        </p>
      ) : upload ? (
        <p className="text-fg-muted">
          <span className="font-medium text-fg">Rapport d’exemple.</span>{' '}
          {server ? 'Aucun rapport musical n’est disponible pour ce fichier' : 'Aucun moteur d’analyse musicale n’est connecté en mode démo'} : genre, tempo, tonalité, structure et interprétations sont
          des données de démonstration qui <strong className="font-medium text-fg">ne décrivent pas votre fichier</strong>. Les valeurs marquées <span className="text-success">Mesuré</span> (crête,
          RMS, dynamique, stéréo, courbe d’énergie, waveform{server ? ', loudness' : ''}) sont réellement calculées sur votre audio{server ? ' par le backend SONAR' : ''}.
        </p>
      ) : (
        <p className="text-fg-muted">
          <span className="font-medium text-fg">Projet de démonstration.</span> Morceau fictif dont l’audio est synthétisé dans votre navigateur à partir des mêmes paramètres que le rapport
          (tempo, grilles, sections). Les textes et scores de confiance sont des exemples, pas le résultat d’une IA.
        </p>
      )}
    </div>
  );
}
