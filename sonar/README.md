# SONAR — analyse musicale (frontend, mode démo)

SONAR est un SaaS d’analyse musicale : on importe un morceau, on lance une analyse, puis on explore un rapport, un studio multipiste, huit rubriques d’analyse détaillée et un assistant conversationnel.

> **Ce lot est un frontend autonome en mode démonstration.** Aucun backend, aucun moteur d’analyse et aucun modèle de langage ne sont connectés. Tout ce qui relève de l’analyse musicale (genre, BPM, tonalité, structure, stems, interprétations, réponses de l’assistant) provient de **données de démonstration** centralisées, et l’interface l’indique partout (badges « Démo », bandeaux). Seules les mesures de signal faites dans le navigateur sur un fichier importé sont réelles : décodage, crête, RMS, dynamique, corrélation stéréo, écrêtage et forme d’onde.

## Démarrer

Prérequis : Node 20+ (testé avec Node 22).

```bash
cd sonar
npm install
npm run dev          # http://localhost:3000 (redirige vers /dashboard)
```

| Commande | Rôle |
| --- | --- |
| `npm run dev` | serveur de développement (port 3000) |
| `npm run build` puis `npm start` | build de production, puis service sur le port 3000 |
| `npm run typecheck` | `tsc --noEmit` (TypeScript strict) |
| `npm run lint` | ESLint (`next/core-web-vitals` + `next/typescript`), zéro avertissement toléré |
| `npm test` | tests unitaires (runner natif `node --test`) |
| `npm run test:e2e` | 12 scénarios Playwright sur un serveur lancé (`SONAR_URL=http://localhost:3001 npm run test:e2e` pour une autre URL) |
| `npm run check` | typecheck + lint + tests unitaires |

`npm run dev` et `npm run build` écrivent tous deux dans `.next/` : ne les lancez pas en même temps.

## Parcours

1. **/dashboard** : statistiques, analyses en cours et récentes, projets. Quatre projets de démo sont fournis ; l’un est « en file » et son traitement démarre au chargement.
2. **/analyze/new** : glisser-déposer ou sélecteur (MP3, WAV, FLAC, 200 Mo max, 5 s à 20 min). Le fichier est validé (extension, signature binaire), ses métadonnées sont extraites (en-têtes WAV/FLAC/MP3 et ID3), et il est lu par un vrai lecteur HTML5 avec forme d’onde.
3. **/analyze/configure** : type de morceau, genre, profondeur et options avancées. Le lancement crée un projet local.
4. **/projects/[id]/processing** : les étapes, la progression, les modules, les erreurs (échec simulable, avec relance) et les premiers résultats. Les étapes « Réception » et « Décodage & mesures » s’exécutent réellement ; les autres sont simulées.
5. **/projects/[id]/report** : fiche du morceau, synthèses, structure, événements cliquables (saut au timestamp), graphiques.
6. **/projects/[id]/studio** : forme d’onde multipiste (Original, Voix, Batterie, Basse, Autres), transport, zoom, sélection de zone, boucle, mute/solo, panneau contextuel.
7. **/projects/[id]/analysis** : les 8 rubriques d’analyse, chacune avec synthèse, explication accessible, interprétation avancée, mesures, observations horodatées et confiance.
8. **/assistant** : conversations par projet, suggestions, réponses structurées avec références temporelles et extraits écoutables.
9. **/settings** : préférences, stockage local, restauration des démos.

Raccourcis : `Espace` lecture/pause, `←/→` ±5 s, `?` aide.

## Ce qui est réel et ce qui est démo

| Élément | Statut |
| --- | --- |
| Validation, lecture et forme d’onde d’un fichier importé | **réel** (navigateur) |
| Métadonnées (durée, fréquence, canaux, bitrate, tags) | **réel** (lecture des en-têtes et décodage) |
| Crête, RMS, facteur de crête, dynamique, corrélation stéréo, écrêtage, courbe d’énergie | **réel** (badge « Local ») |
| Audio des projets de démo et leurs 4 stems | synthétisés dans le navigateur à partir des profils de démo, donc structure et stems correspondent à ce qu’on entend |
| Stems d’un fichier importé | **indisponibles** (pas de séparation de sources sans backend) |
| Genre, BPM, tonalité, sections, accords, voix, paroles, interprétations | **démo** |
| Réponses de l’assistant | **démo** (aucun LLM connecté) |
| Persistance | `localStorage` pour les projets et les conversations, IndexedDB pour les fichiers audio |

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) : organisation du code, flux de données, points d’extension.
- [`docs/API_CONTRACTS.md`](docs/API_CONTRACTS.md) : contrats du futur backend (proposition, non implémentée).
- [`docs/ROADMAP.md`](docs/ROADMAP.md) : lots suivants et priorités.
- [`docs/PROGRESS.md`](docs/PROGRESS.md) : état d’avancement, vérifications, problèmes connus, comment reprendre.
