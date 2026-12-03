# Avancement — SONAR

Ce document répond à « où en est-on, qu’est-ce qui a été vérifié, et comment reprendre ? ». Mis à jour le 2026-12-03.

## Lot 1 : socle et frontend complet (mode démo) — terminé

| Écran | Statut | Notes |
| --- | --- | --- |
| `/dashboard` | ✅ | stats, en cours, récents, projets, accès assistant, graphique des genres |
| `/projects` | ✅ | recherche, filtres (dont favoris) |
| `/analyze/new` | ✅ | glisser-déposer, validation (extension, signature, taille, durée), métadonnées, lecteur HTML5 et Wavesurfer, révocation des URL |
| `/analyze/configure` | ✅ | type, genre (auto ou imposé), profondeur, 6 options avancées, échec simulable |
| `/projects/[id]/processing` | ✅ | étapes, progression, modules, insights, erreurs, relance, annulation ; badge « simulateur démo » |
| `/projects/[id]/report` | ✅ | fiche, synthèses, structure, événements → timestamp, graphiques, liens vers les modules |
| `/projects/[id]/studio` | ✅ | 5 pistes (stems réels pour les démos), transport, zoom, suivi, sélection, boucle, M/S/volume, panneau contextuel, `?t=` et `?event=` |
| `/projects/[id]/analysis` | ✅ | 8 rubriques, chacune avec synthèse, explication accessible, interprétation avancée, mesures, observations, recommandations et confiance |
| `/assistant` | ✅ | historique, choix du projet, suggestions, réponses structurées, timestamps, extraits ; démo, sans LLM |
| `/settings` | ✅ | préférences, stockage local, restauration des démos, purge |

## Vérifications (dernière exécution : 2026-12-03)

| Vérification | Résultat |
| --- | --- |
| `npm run typecheck` | ✅ 0 erreur |
| `npm run lint` | ✅ 0 erreur, 0 avertissement |
| `npm test` | ✅ 20/20 (validation et parsing audio, mesures signal, réducteur de jobs, formatage, mute/solo, RNG, encodage WAV) |
| `npm run build` | ✅ 14 routes |
| `npm run test:e2e` sur `next dev` | ✅ 12/12 |
| `npm run test:e2e` sur `next start` (build de production) | ✅ 12/12 |
| `npm audit` | ✅ 0 vulnérabilité au moment de l’installation |

Les scénarios e2e (`e2e/run.cjs`) couvrent :

- toutes les routes ;
- l’ouverture d’un projet ;
- la lecture réelle de l’audio de démo et le saut via un événement ;
- le studio (stems, solo, sélection, boucle) ;
- les 8 rubriques ;
- le refus de fichiers invalides ;
- l’import d’un WAV jusqu’au rapport, avec mesures locales et avertissement ;
- l’assistant ;
- la suppression d’un projet et la page « introuvable » ;
- l’absence de défilement horizontal à 390 px ;
- l’absence d’erreur JavaScript en console.

## Problèmes connus et limites

- **Analyse musicale non réelle** : pour un fichier importé, genre, BPM, tonalité, structure et interprétations sont un exemple générique (profil démo), signalé dans l’UI. Seules les mesures `local` sont calculées sur le fichier.
- **Stems indisponibles pour les imports** : sans backend, il n’y a pas de séparation de sources ; la source « Stems » du studio est désactivée (« Stems indisponibles sans backend »).
- **Persistance locale uniquement** : vider les données du site efface projets et fichiers.
- Le premier chargement d’un projet de démo synthétise l’audio (environ 2–3 s, mis en cache en mémoire ensuite).
- Pas de tests de composants (seulement unitaires et e2e) ; l’e2e exige un serveur lancé.
- Lighthouse et audit d’accessibilité automatisé (axe) **non exécutés** dans ce lot. Les vérifications a11y ont été manuelles : libellés ARIA, focus visible, `aria-current`, dialogues natifs, `sr-only` dans les tableaux.
- Interface uniquement en français, thème sombre uniquement.

## Comment reprendre

```bash
cd sonar && npm install
npm run check                    # typecheck + lint + unitaires
npm run dev &                    # puis, dans un autre terminal :
npm run test:e2e                 # 12 scénarios (Chromium Playwright requis)
```

- Ne lancez pas `npm run build` pendant que `npm run dev` tourne : les deux écrivent dans `.next/`, ce qui casse le serveur de dev. Pour tester la prod : `npm run build && npx next start -p 3001`, puis `SONAR_URL=http://localhost:3001 npm run test:e2e`.
- Prochaine étape recommandée : **lot 2** de `ROADMAP.md`. Commencez par `ApiJobRunner` (SSE) et `ApiAnalysisProvider` derrière `NEXT_PUBLIC_SONAR_DATA_MODE`, en suivant `API_CONTRACTS.md`. Les interfaces à implémenter sont listées dans `ARCHITECTURE.md` (« Points d’extension »).
- Pour ajouter un morceau de démo : ajoutez un profil dans `src/data/mock/profiles.ts` et une entrée dans `seed-projects.ts` ; l’audio, les stems, la structure et les modules en dérivent automatiquement.
