# Avancement — SONAR

Ce document répond à « où en est-on, qu’est-ce qui a été vérifié, et comment reprendre ? ». Mis à jour le 2026-12-03.

## Mission 02 : backend, stockage audio et pipeline de traitement — terminée

Parcours réel vérifié de bout en bout (Docker Compose + navigateur) :

1. import d’un fichier ;
2. envoi au backend ;
3. stockage (MinIO + PostgreSQL) ;
4. création du projet ;
5. job asynchrone (Celery) ;
6. progression en direct (SSE) ;
7. état relu depuis l’API ;
8. rapport avec les données techniques réelles ;
9. lecture depuis le backend ;
10. suppression.

| Élément | Statut | Notes |
| --- | --- | --- |
| API FastAPI (`/health`, `/health/ready`, projets, audio, jobs, SSE, OpenAPI) | ✅ | voir `API_CONTRACTS.md` |
| PostgreSQL + migration Alembic `0001` | ✅ | `upgrade` → `downgrade` → `upgrade` et `alembic check` sans écart |
| Stockage MinIO (clés générées par le serveur, en flux, suppression en cascade) | ✅ | abstrait derrière `ObjectStorage` |
| Vérification réelle des formats (signature binaire + ffprobe), taille, durée | ✅ | MP3, WAV, FLAC |
| Pipeline technique : ingest, probe, measure, loudness, prepare | ✅ | aucune donnée musicale produite |
| Échec, reprise automatique, relance, annulation, pas de double traitement | ✅ | testés |
| SSE : snapshot, événements, fin, reprise `Last-Event-ID` / `?after=` | ✅ | testé (Pytest) ; reconnexion côté navigateur via `EventSource` |
| Frontend : mode d’import (Paramètres), envoi avec progression, erreurs explicites | ✅ | backend arrêté → message clair, aucun projet créé |
| Frontend : écran de traitement (« Traitement serveur réel », badges « Serveur », état de connexion) | ✅ | |
| Frontend : rapport (« Données techniques (serveur) », KPI musicaux « Non disponible ») | ✅ | |
| Mode démo et projets de démo | ✅ | inchangés, 12/12 e2e |
| Docker Compose (6 services, volumes persistants, healthchecks) | ✅ | ports liés à 127.0.0.1 |

## Vérifications (dernière exécution : 2026-12-03)

| Vérification | Résultat |
| --- | --- |
| `pytest` (SQLite en mémoire + moto) | ✅ 47/47 |
| `pytest` sur PostgreSQL 16 (`SONAR_TEST_DATABASE_URL`, schéma par migrations) | ✅ 47/47 |
| `ruff check`, `ruff format --check`, `mypy --strict app` | ✅ |
| `docker compose up` : `/health/ready` | ✅ database, redis, storage, ffmpeg |
| `npm run typecheck`, `npm run lint` | ✅ 0 erreur, 0 avertissement |
| `npm test` | ✅ 29/29 (20 existants + 9 nouveaux : client API, conversions, événements SSE, réducteur) |
| `npm run build` | ✅ 14 routes |
| `npm run test:e2e` (mode démo, build de production) | ✅ 12/12 |
| `npm run test:e2e:api` (build de production + stack compose) | ✅ 9/9 |

Les scénarios `e2e/api.cjs` couvrent :

- le backend injoignable (erreur claire, aucun projet créé) ;
- le test de connexion depuis Paramètres ;
- l’import réel d’un WAV de 120 s, avec une progression intermédiaire observée (ex. `3 → 58 → 76 → 100 %`), étapes « Serveur » et aucune étape simulée ;
- la persistance côté API (projet, fichier, ffprobe, résultat, événements, aucune clé `bpm`, `key`, `genre`…) ;
- le rapport (données techniques, « Non disponible », pas de BPM) ;
- la lecture depuis `/audio/{id}/stream` ;
- la suppression côté serveur (404 ensuite) ;
- le mode démo toujours disponible ;
- l’absence d’erreur JavaScript.

Bugs trouvés et corrigés pendant la validation :

- **Course API/worker.** La tâche était publiée avant que le statut `queued` soit validé en base ; un worker rapide l’ignorait et le job restait bloqué en `queued`. Le statut est désormais validé avant la publication (test de régression ajouté).
- **Erreurs 500 sans en-têtes CORS.** Le navigateur ne voyait qu’une « erreur CORS ». Un middleware interne renvoie désormais un 500 JSON avec CORS (test ajouté).
- **`tmpfs` `/tmp/sonar` appartenant à root.** Les uploads échouaient dans les conteneurs non root ; le montage précise maintenant `uid`, `gid` et `mode`.
- **Lecture du pipe ffmpeg par blocs partiels.** Des octets étaient perdus dans les mesures ; ils sont maintenant reportés d’un bloc au suivant.

## Problèmes connus et limites

- **Aucune analyse musicale réelle** :
  - genre, BPM, tonalité, structure, paroles, instruments, stems et interprétations restent des données de démonstration pour les projets de démo et les imports en mode démo ;
  - pour un import traité par le backend, ces valeurs sont « Non disponible » dans l’en-tête, les KPI et la grille des modules ;
  - les rubriques détaillées (`/analysis`) et l’assistant restent consultables à titre d’exemple, sous le bandeau « Rapport d’exemple ».
- **Stems indisponibles** pour tout fichier importé (aucun moteur de séparation).
- **Sécurité** : pas d’authentification, un seul espace de travail, limitation de débit en mémoire. **Ne pas exposer publiquement** (voir `BACKEND.md` › Sécurité).
- **Projets backend** : « Tout effacer » (Paramètres) ne supprime que le miroir local. Les projets serveur sont resynchronisés en mode `api`, et se suppriment un par un.
- **Relance et annulation depuis l’UI** : testées côté API (Pytest), pas encore couvertes par un scénario e2e navigateur.
- **Build Docker en réseau filtré** : `pip` peut exiger le proxy et son certificat (voir `LOCAL_DEVELOPMENT.md`). Dans l’environnement de développement de cette mission, l’image a été construite depuis une copie locale du contexte avec ces réglages ; le `Dockerfile` commité n’en dépend pas.
- **Image MinIO** : `minio/minio` n’est plus sur Docker Hub ; l’image `bitnamilegacy/minio` est figée, à surveiller.
- Lighthouse et axe non exécutés sur les nouveaux écrans. Vérification manuelle : rôles `alert`/`status`/`progressbar`, pas de défilement horizontal à 390 px sur l’écran d’erreur d’envoi.

## Comment reprendre

```bash
# Backend
cd sonar/infra && cp .env.example .env    # adapter les mots de passe
docker compose up -d --build && curl localhost:8000/health/ready
cd ../backend && python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
pytest && ruff check . && mypy app

# Frontend
cd sonar && npm install && npm run check
npm start &                                # après build ; ne pas lancer build pendant dev
npm run test:e2e && npm run test:e2e:api
```

Prochaine action recommandée : **mission 03** (`ROADMAP.md`, lot 3). Elle consiste à brancher un premier moteur musical (par exemple tempo/grille ou loudness par section) comme étape de `backend/app/pipeline/`, à partir du dérivé 22 050 Hz, puis à remplacer la donnée de démo correspondante côté frontend par la valeur `origin: 'backend'`. Avant toute mise en ligne, traiter d’abord le lot 2 bis (authentification).
