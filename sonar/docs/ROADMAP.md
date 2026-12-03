# Feuille de route SONAR

Ce document fixe l’ordre des lots à venir et leur critère de fin. L’état détaillé du lot courant est dans `PROGRESS.md`.

## Lot 1 — Socle et frontend complet (démo) : livré

Toutes les routes et tous les parcours sont fonctionnels. Les données d’analyse sont de démo, mais la lecture, l’import et les mesures de signal sont réels. Voir `PROGRESS.md`.

## Lot 2 — Backend minimal et upload réel

But : un fichier importé est stocké côté serveur et le job tourne réellement (même si les modules restent partiels).

1. Service FastAPI : `POST /projects`, upload par URL signée (S3 ou MinIO en local), `upload/complete`, `GET /projects/{id}/audio`.
2. File de jobs (Redis avec RQ, Celery ou Arq) et flux SSE `GET /jobs/{id}/events` conforme à `API_CONTRACTS.md`.
3. Côté frontend : `ApiJobRunner`, `ApiAnalysisProvider` (asynchrone : `useAnalysis` passe en chargement et erreur), `ApiAudioStore`, choix par `NEXT_PUBLIC_SONAR_DATA_MODE`.
4. Authentification (mécanisme à choisir) et isolation des projets par utilisateur.

Critère de fin : un WAV importé produit un job `runner: "backend"` dont les étapes `ingest` et `decode` s’exécutent sur le serveur, avec une reprise après rechargement par `Last-Event-ID`.

## Lot 3 — Moteur d’analyse, première vague (détections algorithmiques)

- Séparation de sources (modèle open source de type Demucs, sur GPU) et stems servis par URL signée.
- Tempo et grille (beat tracking), tonalité et accords (chroma), segmentation en sections, loudness (EBU R128 / LUFS), balance spectrale, largeur stéréo.
- Remplacer progressivement les modules `demo` par `backend`, module par module : l’UI gère déjà un mélange d’origines par mesure.
- Jeu d’évaluation interne (morceaux annotés) pour calibrer `ConfidenceScore`.

## Lot 4 — Interprétations et assistant

- Couche d’interprétation par LLM, **côté serveur uniquement**. Elle part des mesures et détections, et chaque affirmation cite ses preuves (`AnalysisEvidence`, timestamps).
- `POST /assistant/messages` en streaming ; `AssistantProvider` LLM côté client.
- Transcription des paroles (ASR) avec alignement temporel, dans le respect des droits : extraits limités, aucune redistribution.

## Lot 5 — Produit

- Comptes, équipes, partage de rapports, export PDF.
- Comparaison de versions d’un même morceau (mix v1 et v2).
- Quotas, facturation et observabilité.

## Dette et améliorations frontend connues

- Tests de composants (React Testing Library) en plus des tests unitaires et e2e.
- Virtualisation des longues listes d’événements et de paroles si le backend renvoie beaucoup d’éléments.
- Internationalisation : l’interface est en français, avec des textes en dur dans les composants.
- Mode clair : la palette est pensée sombre uniquement.
