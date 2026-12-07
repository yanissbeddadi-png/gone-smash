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

## Mission 03 bis — Validation sur enregistrements réels : livrée

- Benchmark reproductible `sonar/benchmark/` : 59 extraits annotés (GuitarSet, Freesound Loop Dataset, ASAP/MAESTRO), licences vérifiées, aucun audio versionné, split dev/test, métriques `mir_eval`, rapports JSON/Markdown et comparaison de versions.
- Moteur 1.1.0 : peigne métrique du tempo, validation des changements de tempo, grille plus rigide. Sur test : tempo Acc1 51 → 68 %, F des temps 0,53 → 0,60, faux changements de tempo 4 → 0 ; tonalité inchangée (MIREX 0,55).
- Libellés de fiabilité de l’UI alignés sur les mesures. Détails : `MUSICAL_BENCHMARK.md`.

## Objectif actuel — constructeur de sets DJ

Spec : `docs/superpowers/specs/2026-12-07-sonar-dj-set-builder-design.md`. L’outil analyse une playlist et propose un ordre de passage et des transitions, que le DJ joue lui-même (Pioneer DDJ-FLX4 + rekordbox). La mission 03 ter (corpus élargi) est **suspendue** ; son travail sur la mesure est repris ici.

- **Phase 1a — analyse : livrée** (moteur 1.2.0). Mesure et premiers temps, phrases, énergie et sections, notation Camelot, évaluation des premiers temps sur le corpus. Résultat honnête : premiers temps fiables seulement au niveau « élevé ».
- **V1 du constructeur : livrée** (moteur 1.2.1). Page `/sets` : import en lot depuis le navigateur, ordre (Camelot, tempo, intensité ; formes montée/vagues/libre), fiches de transition (fondu long, boucle, écho, coupe) avec gestes FLX4, export XML rekordbox (grille, repères mémoire, hot cues A/B, playlist). Reste ci-dessous ce qui n’y est pas.
- **Phase 1b — constructeur, suite** (à planifier) : import en lot depuis le dossier de musique local (bibliothèque dédupliquée par SHA-256), ordre du set (tonalité, tempo, énergie, durée cible optionnelle), fiches de transition expliquées pour débutant, verrouiller/retirer/réordonner ; repli sur des techniques simples quand les phrases sont incertaines.
- **Phase 1c — export rekordbox, suite** : valider l’import dans rekordbox 7 sous Windows (décalage éventuel des repères MP3), avertissement avant écrasement.
- **Phase 2 — voix et mash-up** (à planifier) : détection des voix, transitions mash-up ; disponibilité des STEMS rekordbox sur le FLX4 à confirmer.

## Lot 3 bis — Suite des moteurs

- **Corpus élargi** (priorité) : morceaux complets mixés avec voix (pop, rap, électro) sous licence libre, annotés tempo/temps/premiers temps/tonalité ; recalibrer ensuite les niveaux de confiance du tempo, qui ne prédisent pas la justesse aujourd’hui.
- Premier temps et signature : livrés en 1.2.0 mais à fiabiliser (erreur de demi-mesure, niveaux moyen et faible) ; mesures composées (6/8), swing (erreurs d’octave du jazz rapide).
- Tonalité : séparation harmonique/percussive avant le chroma (faux positifs sur percussions), modes (funk, mixolydien), refus sur les solos trop pauvres en notes.
- Accords (chroma + modèle de Markov caché ou modèle appris), modes. Sections : rôles énergétiques livrés en 1.2.0 ; couplets/refrains et évaluation sur données réelles restent à faire.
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
