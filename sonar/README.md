# SONAR — analyse musicale (frontend + backend local)

SONAR est un SaaS d’analyse musicale : on importe un morceau, on lance une analyse, puis on explore un rapport, un studio multipiste, huit rubriques d’analyse détaillée et un assistant conversationnel.

> **Deux modes d’import.**
> - **Démonstration** (par défaut) : tout reste dans le navigateur.
> - **Backend SONAR** (mission 02) : le fichier est envoyé à un backend FastAPI. Il y est stocké (MinIO) et traité de façon asynchrone par un worker Celery, avec une progression en direct (SSE).
>
> Le backend fait un **traitement technique réel** (vérification, ffprobe, mesures du signal, loudness EBU R128). Depuis la mission 03, il fait aussi tourner un **premier moteur musical réel**, qui **estime** le tempo, la grille rythmique et la tonalité ; depuis le moteur 1.2.0 (préparation de sets DJ), aussi la mesure, les premiers temps, les phrases et les sections, exposés par l’API mais pas encore affichés. Ces estimations portent un niveau de confiance ; elles sont « Indéterminé » quand le signal ne permet pas de conclure. Fiabilité mesurée sur un petit corpus réel annoté (59 extraits) : voir [`docs/MUSICAL_ANALYSIS.md`](docs/MUSICAL_ANALYSIS.md) et [`docs/MUSICAL_BENCHMARK.md`](docs/MUSICAL_BENCHMARK.md).
>
> **Aucun modèle de langage ni autre moteur n’est connecté.** Dans l’interface, genre, signature, structure, accords, stems, interprétations et réponses de l’assistant sont des **données de démonstration**, signalées partout. Pour un fichier traité par le backend, ces valeurs sont « Non disponible » ou marquées « Démo ».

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
| `npm run test:e2e` | 12 scénarios Playwright en mode démo, sur un serveur lancé (`SONAR_URL=http://localhost:3001 npm run test:e2e` pour une autre URL) |
| `npm run test:e2e:api` | 10 scénarios Playwright contre le backend réel (à démarrer d’abord), dont tempo et tonalité sur un morceau synthétique |
| `npm run check` | typecheck + lint + tests unitaires + build |

Backend (FastAPI, Celery, PostgreSQL, Redis, MinIO, ffmpeg) : `cd infra && cp .env.example .env && docker compose up -d --build`, puis choisir « Backend SONAR » dans **Paramètres**. Détails : [`docs/LOCAL_DEVELOPMENT.md`](docs/LOCAL_DEVELOPMENT.md).

`npm run dev` et `npm run build` écrivent tous deux dans `.next/` : ne les lancez pas en même temps.

## Parcours

1. **/dashboard** : statistiques, analyses en cours et récentes, projets. Quatre projets de démo sont fournis ; l’un est « en file » et son traitement démarre au chargement.
2. **/analyze/new** : glisser-déposer ou sélecteur (MP3, WAV, FLAC, 200 Mo max, 5 s à 20 min). Le fichier est validé (extension, signature binaire), ses métadonnées sont extraites (en-têtes WAV/FLAC/MP3 et ID3), et il est lu par un vrai lecteur HTML5 avec forme d’onde.
3. **/analyze/configure** : type de morceau, genre, profondeur et options avancées. Le lancement crée un projet local (mode démo) ou envoie le fichier au backend avec une progression d’envoi (mode backend) ; en cas d’échec, l’erreur est affichée et rien n’est simulé.
4. **/projects/[id]/processing** : les étapes, la progression, les modules, les erreurs (échec simulable, avec relance) et les premiers résultats. En mode démo, les étapes « Réception » et « Décodage & mesures » s’exécutent réellement et les autres sont simulées. En mode backend, les 10 étapes (5 techniques, 5 musicales) sont exécutées par le serveur (badge « Serveur »).
5. **/projects/[id]/report** : fiche du morceau, synthèses, structure, événements cliquables (saut au timestamp), graphiques. En mode backend, carte « Analyse musicale » : tempo, tonalité, grille rythmique cliquable, chroma.
6. **/projects/[id]/studio** : forme d’onde multipiste (Original, Voix, Batterie, Basse, Autres), transport, zoom, sélection de zone, boucle, mute/solo, panneau contextuel. En mode backend : rangée « Temps » (grille réelle) et navigation temps par temps.
7. **/projects/[id]/analysis** : les 8 rubriques d’analyse, chacune avec synthèse, explication accessible, interprétation avancée, mesures, observations horodatées et confiance.
8. **/assistant** : conversations par projet, suggestions, réponses structurées avec références temporelles et extraits écoutables.
9. **/sets** (mode backend) : constructeur de sets DJ. Import d’un lot de fichiers, analyse, ordre proposé (montée, vagues ou libre ; ouverture et clôture au choix ; réordonnable), fiche de transition par enchaînement avec les gestes sur DDJ-FLX4, export XML pour rekordbox.
10. **/settings** : mode d’import (démo ou backend), URL de l’API et test de connexion, stockage local, restauration des démos.

Raccourcis : `Espace` lecture/pause, `←/→` ±5 s, `?` aide.

## Ce qui est réel et ce qui est démo

| Élément | Statut |
| --- | --- |
| Validation, lecture et forme d’onde d’un fichier importé | **réel** (navigateur) |
| Métadonnées (durée, fréquence, canaux, bitrate, tags) | **réel** (lecture des en-têtes et décodage) |
| Crête, RMS, facteur de crête, dynamique, corrélation stéréo, écrêtage, courbe d’énergie | **réel** (badge « Local ») |
| Audio des projets de démo et leurs 4 stems | synthétisés dans le navigateur à partir des profils de démo, donc structure et stems correspondent à ce qu’on entend |
| Envoi, stockage, métadonnées ffprobe, mesures du signal et loudness LUFS/true peak d’un fichier (mode backend) | **réel** (serveur, badge « Mesuré (serveur) ») |
| Progression du traitement (mode backend) | **réelle** (événements du worker, SSE, reprise après coupure) |
| Tempo (avec ambiguïtés), grille rythmique et tonalité d’un fichier (mode backend) | **estimés** par le moteur `sonar-musical` (badge « Mesuré (serveur) », confiance en mots, « Indéterminé » si non concluant) ; mesurés sur un corpus réel de 59 extraits (`docs/MUSICAL_BENCHMARK.md`) |
| Mesure et premiers temps, phrases, énergie et sections, code Camelot (mode backend, moteur 1.2.0) | **estimés**, exposés par l’API seulement (`/analyses/{id}/structure`) ; premiers temps fiables seulement au niveau « élevé », phrases et sections non évaluées sur morceaux réels |
| Ordre du set et fiches de transition (`/sets`) | **heuristiques** calculées à partir des estimations ci-dessus ; transitions marquées « à vérifier » quand le premier temps n’est pas fiable ; export XML rekordbox pas encore validé dans un vrai rekordbox |
| Stems d’un fichier importé | **indisponibles** (aucun moteur de séparation, y compris côté backend) |
| Genre, accords, voix, paroles, interprétations ; signature et sections dans l’interface ; BPM et tonalité des projets de démo et des imports en mode démo | **démo** |
| Réponses de l’assistant | **démo** (aucun LLM connecté) |
| Persistance | `localStorage` pour les projets et les conversations, IndexedDB pour les fichiers audio |

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) : organisation du code, flux de données, points d’extension.
- [`docs/API_CONTRACTS.md`](docs/API_CONTRACTS.md) : contrats de l’API implémentée (routes, erreurs, événements SSE).
- [`docs/BACKEND.md`](docs/BACKEND.md) : architecture du backend, garanties du pipeline, variables, **limites de sécurité**.
- [`docs/MUSICAL_ANALYSIS.md`](docs/MUSICAL_ANALYSIS.md) : moteur musical (algorithmes, paramètres, sens de la confiance, limites, performances, ajouter un moteur).
- [`docs/MUSICAL_BENCHMARK.md`](docs/MUSICAL_BENCHMARK.md) : corpus réel annoté, licences, métriques, résultats par version et par famille, outil `benchmark/` (`python -m sonar_bench`).
- [`docs/LOCAL_DEVELOPMENT.md`](docs/LOCAL_DEVELOPMENT.md) : lancer backend et frontend, tests, dépannage.
- [`docs/ROADMAP.md`](docs/ROADMAP.md) : lots suivants et priorités.
- [`docs/PROGRESS.md`](docs/PROGRESS.md) : état d’avancement, vérifications, problèmes connus, comment reprendre.

> **Sécurité** : le backend local n’a pas d’authentification. Il n’est **pas prêt pour une exposition publique** (voir `docs/BACKEND.md`).
