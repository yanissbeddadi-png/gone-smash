# Feuille de route SONAR

Ce document fixe l’ordre des lots à venir et leur critère de fin. L’état détaillé du lot courant est dans `PROGRESS.md`.

## Lot 1 — Socle et frontend complet (démo) : livré

Toutes les routes et tous les parcours sont fonctionnels. Les données d’analyse sont de démo, mais la lecture, l’import et les mesures de signal sont réels. Voir `PROGRESS.md`.

## Lot 2 (mission 02) — Backend, stockage audio et pipeline de traitement : livré

Livré :

- FastAPI, PostgreSQL (migrations Alembic), Redis, Celery, MinIO, ffmpeg, Docker Compose ;
- import réel (contrôle du format côté serveur) et job asynchrone de traitement technique ;
- SSE avec reprise après coupure ;
- frontend connecté en mode `api`, le mode démo étant conservé.

Voir `BACKEND.md` et `PROGRESS.md`.

Écarts assumés par rapport au plan initial :

- upload multipart relayé par l’API, et non par URL signée ;
- **pas d’authentification** : la version est locale uniquement.

`ApiAnalysisProvider` attend l’existence de moteurs musicaux (mission 03 : tempo, grille et tonalité disponibles).

## Lot 2 bis — Durcissement avant toute exposition

- Authentification (sessions ou OIDC) et isolation des projets par utilisateur ; quotas.
- URL signées à durée limitée pour la lecture, ou contrôle d’accès sur `/audio/{id}/stream`.
- Limiteur de débit partagé (Redis), proxy TLS, isolement des workers ffmpeg.
- Tests e2e en CI avec la stack compose ; construction et scan des images.

## Lot 3 (mission 03) — Premier moteur musical réel : livré

- Moteur `sonar-musical` 1.0.0 dans le worker : tempo (ambiguïtés moitié/double, stabilité, variations), grille rythmique, tonalité (alternatives, chroma, stabilité). Détails : `MUSICAL_ANALYSIS.md`.
- Cinq étapes réelles (`musical_features` → `persist_analysis`), table versionnée `musical_analyses` (migration 0002), API `/jobs/{id}/analysis`, `/audio/{id}/analysis(es)`, `/analyses/{id}[/beats|/key]`.
- Frontend : KPI tempo et tonalité réels, carte « Analyse musicale », grille rythmique synchronisée et navigation temps par temps dans le Studio.
- Validé sur signaux synthétiques uniquement.

## Lot 3 bis — Suite des moteurs

- **Évaluation sur enregistrements réels** (priorité) : petit corpus annoté sous licence libre, F-mesure des temps, exactitude du tempo (à ±4 %, octave incluse) et score MIREX de la tonalité ; ajuster les seuils, voire calibrer les indices de confiance.
- Temps forts et signature rythmique (premier temps), swing et mesures composées.
- Accords (chroma + modèle de Markov caché ou modèle appris), modes, segmentation en sections.
- Séparation de sources (modèle open source de type Demucs, sur GPU, file Celery dédiée) et stems servis par le backend.
- Balance spectrale, largeur stéréo. La loudness EBU R128 est déjà mesurée.
- Recalcul à la demande (`POST /audio/{id}/analyses`) quand la version du moteur change : la table conserve déjà l’historique.
- Remplacer progressivement les modules `demo` par `backend` : l’UI gère déjà un mélange d’origines par mesure.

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
