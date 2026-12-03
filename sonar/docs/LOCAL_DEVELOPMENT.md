# Développement local — SONAR (frontend + backend)

Deux façons de lancer le backend :

- **A. tout en Docker Compose** : recommandé ;
- **B. API et worker sur la machine**, avec seulement Postgres, Redis et MinIO en Docker.

Le frontend tourne dans les deux cas avec `npm run dev`.

## Prérequis

- Node 20+ (testé avec Node 22) pour le frontend.
- Docker avec le plugin Compose v2.
- Pour l’option B et les tests backend : Python 3.12 ou 3.13, et `ffmpeg`/`ffprobe` dans le `PATH`.

## A. Backend complet en Docker Compose

```bash
cd sonar/infra
cp .env.example .env              # puis remplacer les mots de passe (fichier ignoré par git)
docker compose build              # construit sonar-backend:dev (API + worker + migrations)
docker compose up -d              # postgres, redis, minio, migrate (alembic upgrade head), api, worker
curl http://localhost:8000/health/ready   # {"status":"ready", checks database/redis/storage/ffmpeg ok}
```

- **API** : <http://localhost:8000>, documentation OpenAPI sur <http://localhost:8000/docs>.
- **Console MinIO** : <http://localhost:9001> (identifiants `MINIO_ROOT_*` de `infra/.env`).
- **Journaux** : `docker compose logs -f api worker` (JSON, une ligne par événement).
- **Arrêt** : `docker compose down` (les volumes sont conservés) ou `docker compose down -v` (efface aussi base, file et fichiers).
- **Après une modification du code backend** : `docker compose build && docker compose up -d`.

**Image MinIO.** `minio/minio` n’est plus distribuée sur Docker Hub, d’où `bitnamilegacy/minio:2025.4.22` par défaut. Pour une autre image, définissez `MINIO_IMAGE` dans `infra/.env`. Une image non Bitnami (par exemple `quay.io/minio/minio`) impose d’adapter le volume (`/data`), la commande (`server /data --console-address :9001`) et le healthcheck : le bucket est de toute façon créé par l’API au démarrage.

**Réseau restreint (proxy d’entreprise).** Si `docker compose build` échoue sur `pip install`, passez le proxy au build :

```bash
docker build --network host --build-arg https_proxy=$HTTPS_PROXY -t sonar-backend:dev ../backend
```

Si ce proxy intercepte le TLS, ajoutez son certificat dans une copie locale du contexte de build (`COPY ca.crt` puis `ENV PIP_CERT=…`). Ne committez pas ce certificat.

## B. API et worker hors Docker

```bash
cd sonar/infra && cp .env.example .env && docker compose up -d postgres redis minio
cd ../backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env               # mêmes mots de passe que infra/.env
set -a && . ./.env && set +a
alembic upgrade head
uvicorn app.main:app --reload --port 8000          # terminal 1
celery -A app.worker worker -l info -Q sonar.processing -c 2    # terminal 2
```

## Frontend

```bash
cd sonar
npm install
npm run dev                         # http://localhost:3000
```

| Variable (frontend, `.env.local`) | Défaut | Rôle |
| --- | --- | --- |
| `NEXT_PUBLIC_SONAR_DATA_MODE` | `demo` | mode d’import par défaut : `demo` (navigateur) ou `api` (backend) |
| `NEXT_PUBLIC_SONAR_API_URL` | `http://localhost:8000/api/v1` | URL de l’API, préfixe `/api/v1` compris |

Les deux valeurs se changent aussi dans **Paramètres** (enregistrées dans `localStorage` `sonar.v1.connection`), où le bouton **Tester la connexion** appelle `/health/ready`.

**Parcours réel** : Paramètres → « Backend SONAR » → Nouvelle analyse → importer un MP3/WAV/FLAC → « Envoyer et traiter ».

- La progression affichée vient du serveur (SSE).
- Le rapport affiche la carte « Données techniques (serveur) ».
- La lecture se fait depuis le backend.

Les projets de démonstration restent disponibles dans les deux modes. Si le backend est arrêté, l’envoi échoue avec un message explicite (« Impossible de joindre le backend SONAR… ») et aucun projet n’est créé.

## Vérifications

```bash
# Backend (depuis sonar/backend, venv activé)
pytest                                   # 95 tests ; S3 simulé (moto), SQLite en mémoire
ruff check . && ruff format --check . && mypy app
# Mêmes tests sur PostgreSQL (schéma créé par les migrations) :
docker compose -f ../infra/docker-compose.yml exec postgres createdb -U sonar sonar_test
SONAR_TEST_DATABASE_URL=postgresql+psycopg://sonar:<mot de passe>@localhost:5432/sonar_test pytest

# Frontend (depuis sonar/)
npm run check                            # typecheck + lint + 35 tests unitaires + build
npm run build && npm start &             # ne pas lancer build pendant `npm run dev`
npm run test:e2e                         # 12 scénarios, mode démo
npm run test:e2e:api                     # 10 scénarios, backend réel (A ou B démarré)
```

`test:e2e:api` refuse de démarrer si `/health/ready` ne répond pas. Variables : `SONAR_URL` (frontend), `SONAR_API_URL` (API).

## Dépannage

| Symptôme | Cause probable |
| --- | --- |
| « Impossible de joindre le backend SONAR » dans l’interface | API arrêtée, mauvaise URL dans Paramètres, ou origine absente de `SONAR_CORS_ORIGINS` |
| `/health/ready` → 503 `storage` | MinIO non démarré ou identifiants `SONAR_S3_*` différents de `MINIO_ROOT_*` |
| job bloqué en `queued` | worker arrêté (`docker compose logs worker`) ; le job reprend dès qu’un worker consomme la file |
| `PermissionError` dans `/tmp/sonar` | `tmpfs` sans `uid=10001` (voir `infra/docker-compose.yml`) |
| `docker compose up` refuse de démarrer | `infra/.env` absent ou mot de passe manquant (variables obligatoires) |
