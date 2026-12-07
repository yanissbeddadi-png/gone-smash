# SONAR — dossier de reprise (pour un autre assistant)

Mis à jour le 2026-12-07. Branche : `claude/sonar-frontend-build-dzjnpm` (dépôt `gone-smash`, dossier `sonar/`).

## 1. Le projet

SONAR prépare des sets DJ. L'utilisateur joue lui-même sur un **Pioneer DDJ-FLX4 avec rekordbox**, sur un seul PC Windows. Il débute et sa bibliothèque rekordbox est vide. L'outil doit marcher quel que soit le style de musique et proposer des transitions de niveau pro : fondu long, mash-up (phase 2), boucle, écho.

SONAR analyse une playlist, propose un ordre de passage et une fiche par transition, puis exporte un XML que rekordbox importe. Rien n'est écrit directement dans la base de rekordbox.

## 2. Stack

- Frontend : Next.js 15, TypeScript, stores zustand persistés. Deux modes : démo et backend (`api`).
- Backend : FastAPI, Celery, PostgreSQL, Redis et un stockage S3 (MinIO avec Docker ; en local sans Docker, l'outil moto avec `AWS_REQUEST_CHECKSUM_CALCULATION=when_required` et `AWS_RESPONSE_CHECKSUM_VALIDATION=when_required`).
- Moteur musical `backend/app/analysis/`, version 1.2.1. Il produit :
  - le tempo et la grille des temps ;
  - la tonalité et son code Camelot ;
  - la mesure et les premiers temps ;
  - les phrases, l'énergie et les sections (intro, build, main, break, outro).
- Benchmark réel `sonar/benchmark/` : 59 extraits sous licence libre, découpés en dev et test, audio hors Git. Commandes : `python -m sonar_bench fetch|run|compare`.

## 3. État actuel

- **Phase 1a (analyse)** : faite. Mesure, premiers temps, phrases, énergie, sections, Camelot.
- **V1 du constructeur de sets** : faite et poussée (commits `eaff310` et `981ac25`).
  - Backend `backend/app/sets/` :
    - `builder.py` : faits par morceau, relations Camelot, tempo (double et moitié compris), intensité relative au lot (rang du BPM 0,35 + rang de la densité d'attaques 0,65), ordre par recherche en faisceau (largeur 12), fiches de transition ;
    - `rekordbox.py` : export XML.
  - Routes : `POST /api/v1/sets/tracks`, `/build` et `/rekordbox` (voir `docs/API_CONTRACTS.md`).
  - Frontend : page `/sets` (`src/components/sets/sets-view.tsx`, store `src/store/sets-store.ts`, client `src/services/api/sets-api.ts`, utilitaires `src/lib/sets.ts`).
  - Choix de la technique :
    - grille absente ou pas fiable → coupe ;
    - écart de pitch > 6 % ou tonalités en conflit → écho ;
    - pas d'outro sur le morceau A → boucle de 4 temps ;
    - sinon fondu long sur 16 mesures.
    - Une fiche est « à vérifier » sauf si le premier temps est au niveau « élevé » et la grille stable.
  - XML : `TEMPO` part du premier temps ; repères mémoire (Num −1) ; hot cues A (entrée, vert) et B (sortie, rouge) ; boucles (Type 4) ; chemins `file://localhost/C:/…`.
- Limite d'envois de l'API : 300 POST/DELETE par minute (pour les imports en lot). Le frontend réessaie s'il reçoit une erreur 429.

## 4. Vérifications (dernière exécution)

| Vérification | Résultat |
| --- | --- |
| `cd sonar/backend && pytest && ruff check . && mypy app` | 163/163, ruff et mypy OK |
| `cd sonar && npm run check` | 43 tests unitaires OK |
| `npm run test:e2e` (mode démo) | 12/12 |
| `npm run test:e2e:api` (serveurs lancés) | 11/11 |

## 5. Limites connues

- Le XML n'a jamais été importé dans un vrai rekordbox 7. Les repères des MP3 peuvent être décalés.
- Le premier temps n'est fiable qu'au niveau « élevé ». Sur le test : couverture 46 %, F 0,34. Beaucoup de fiches sont donc « à vérifier ».
- Phrases et sections n'ont été évaluées que sur des sons de synthèse.
- Les doublons sont repérés par nom et taille seulement, dans le navigateur, sans empreinte SHA-256.
- Pas d'import direct d'un dossier de musique ; pas d'écoute de la transition dans SONAR.
- Le projet « Sets DJ » apparaît dans la liste des projets.
- Points mineurs reportés :
  - la doc dit que mesure et sections ne sont visibles que par l'API, alors que l'écran de traitement les montre ;
  - `FUTURE_ENGINES` liste encore « structure » ;
  - `windowsTotal == windowsAnalyzed` dans les résultats de la mesure ;
  - aucun test ne vérifie qu'un `phaseChanges` implique une zone incertaine.

## 6. Prochaines étapes

1. L'utilisateur teste l'import du XML dans rekordbox sur Windows avec 3 ou 4 morceaux (repères, grille, playlist).
2. Écrire la doc d'installation Windows avec Docker.
3. Phase 1b, suite : import d'un dossier de musique, bibliothèque dédupliquée par SHA-256, durée cible du set, verrouiller ou retirer un morceau.
4. Phase 1c, suite : corriger le décalage éventuel des repères MP3, avertir avant d'écraser.
5. Phase 2 : détection des voix, transitions mash-up (disponibilité des STEMS rekordbox sur le FLX4 à confirmer).
6. Spec et plans : `sonar/docs/superpowers/`. La mission 03 ter (corpus élargi) est suspendue.

## 7. Règles à respecter

- Ne jamais inventer de donnée musicale. Si l'analyse ne conclut pas, le résultat est `unavailable`.
- Confiance exprimée en mots, jamais en pourcentage ni en probabilité (scores d'ordre compris).
- Ne jamais écraser la table `musical_analyses` ; ne jamais modifier les références ni le manifeste du benchmark ; ne jamais mélanger dev et test (régler sur dev, juger sur test).
- Pas d'audio dans Git, pas d'audio commercial téléchargé, pas d'évaluation sur les morceaux personnels de l'utilisateur.
- Aucun secret commité (`infra/.env`, `backend/.env` sont ignorés).
- Ne pas supprimer de tests pour obtenir une suite verte ; ne pas pousser de code non testé ; ne pas déclarer une mission finie s'il reste des étapes importantes.
- Usage local uniquement. Ne pas lancer `npm run build` pendant `npm run dev`.
- Ne pas toucher au projet GONE SMASH (racine du dépôt). Laisser l'écart de formatage existant dans `backend/app/analysis/beats.py`.

## 8. Documentation de référence

- `sonar/README.md`
- `sonar/docs/` :
  - `ARCHITECTURE.md`, `API_CONTRACTS.md`, `BACKEND.md` ;
  - `MUSICAL_ANALYSIS.md`, `MUSICAL_BENCHMARK.md` ;
  - `LOCAL_DEVELOPMENT.md` ;
  - `ROADMAP.md`, `PROGRESS.md` (l'historique détaillé des missions et des décisions est dans `PROGRESS.md`).
