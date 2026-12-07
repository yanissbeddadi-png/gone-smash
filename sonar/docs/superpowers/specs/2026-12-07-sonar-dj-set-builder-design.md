# SONAR — Assistant de préparation de sets DJ : document de conception

Date : 2026-12-07 · Statut : en attente de validation

## 1. Intention

Le propriétaire du projet se lance dans le DJing sur un **Pioneer DDJ-FLX4** (rekordbox).
SONAR change d'objectif : il devient un outil qui **prépare des sets** que le DJ **joue
lui-même aux platines**.

Le DJ envoie des morceaux ou une playlist entière. SONAR les analyse tous, puis propose
un set complet : l'ordre des morceaux et, pour chaque enchaînement, la transition à faire
(technique, point de sortie, point d'entrée, durée, gestes). Le set est exporté dans
rekordbox pour être joué sur la FLX4.

Exigences exprimées par le propriétaire :
- **Tous les styles** de musique : l'outil s'adapte à ce qu'il entend, d'où le maintien
  de l'analyse audio SONAR comme socle (pas de recette fixe par genre).
- **Transitions techniques, résultat « pro » à chaque fois** : mélanges longs, boucles et
  échos de sortie, et à terme mash-ups (voix d'un morceau sur l'instru d'un autre).

Interprétation retenue pour « pro à chaque fois » (proposition de Claude, acceptée dans
la discussion) : une analyse reste une estimation ; le résultat est pro si **chaque
transition proposée est jouable telle quelle**, et si SONAR **signale explicitement** les
cas où il n'est pas sûr (grille, premier temps, phrase, tonalité) au lieu de proposer une
transition fausse présentée comme fiable.

## 2. Objectifs, non-objectifs, anti-objectifs

### Objectifs
1. Importer un lot de morceaux (sélection multiple ou dossier) et les analyser en tâche
   de fond.
2. Pour chaque morceau : tempo, grille de temps, **premier temps de mesure**, **phrases**
   (blocs de 8/16/32 mesures), **structure** (zones calmes, montées, parties pleines,
   breaks, sorties), **courbe d'énergie par mesure**, tonalité (notation Camelot en plus
   de la notation actuelle), avec fiabilité.
3. Construire automatiquement un set ordonné, avec une transition choisie pour chaque
   paire selon les deux morceaux.
4. Laisser le contrôle au DJ : bloquer un morceau à une position, en retirer, réordonner ;
   SONAR recalcule les transitions touchées.
5. Exporter le set validé vers rekordbox (XML) : playlist ordonnée, grille, repères,
   commentaires.
6. Phase 2 : détecter voix / instrumental par mesure et proposer des mash-ups.

### Non-objectifs
- Produire un mix audio rendu (le DJ joue lui-même).
- Piloter la FLX4 ou rekordbox en direct.
- Export Serato (pas d'import équivalent à l'XML rekordbox).
- Morceaux de services de streaming (pas de fichier à analyser).
- Classer les morceaux par genre (l'outil s'adapte aux mesures, pas aux étiquettes).
- Séparation de pistes intégrée à SONAR en phase 1 (cf. approches).

### Anti-objectifs (échec même si « ça marche »)
- Une transition présentée comme sûre alors que la grille ou le premier temps est faux.
- Une tonalité, une grille ou une phrase inventée ; une tonalité indéterminée traitée
  comme compatible.
- Un outil qui impose son set : le DJ doit pouvoir tout modifier avant l'export.
- Un export qui écrase ou abîme la bibliothèque rekordbox existante du DJ.

## 3. Contraintes

- **Socle existant conservé** : Next.js 15 (front), FastAPI + Celery + PostgreSQL +
  Redis + MinIO (back), moteur musical `backend/app/analysis/` en version 1.1.0. Ne pas
  casser les API existantes ; ajouts additifs ; migration Alembic seulement pour les
  nouvelles tables (sets, transitions, données par mesure si besoin).
- Règles du moteur maintenues : estimations, statut `unavailable`/indéterminé si non
  concluant, confiance jamais exprimée en %, aucune donnée musicale inventée, table
  `musical_analyses` jamais écrasée.
- Dépendances : rester sur librosa/numpy/scipy autant que possible. Toute dépendance
  lourde (PyTorch, modèle de séparation) doit être justifiée par une comparaison.
- **Pas d'authentification complète** : usage local et personnel uniquement, aucune mise
  en ligne publique. Les morceaux du DJ restent sur son instance ; aucun fichier audio
  dans Git.
- Matériel : DDJ-FLX4 sous rekordbox 7. Pitch réglable (±6/10/16 % dans rekordbox).
  À vérifier : l'accès aux STEMS de rekordbox avec la FLX4 sans abonnement (les sources
  consultées ne le confirment pas clairement).
- Machine de travail : 4 cœurs, 15 Go de RAM, pas de GPU.
- Banc d'essai : règles de la mission 03 bis conservées (dev/test séparés, références
  jamais modifiées, résultats versionnés, aucun audio commercial téléchargé).
- La mission 03 ter est suspendue : son travail sur le premier temps et la mesure est
  repris ici ; son étude de corpus est réorientée vers les besoins DJ.

## 4. Approches envisagées

| | Approche | Compromis |
|---|---|---|
| **A** ✅ | **Par étapes.** Phase 1 : grille + premier temps + phrases + structure + énergie, construction du set, mélange long / coupe sur la phrase / boucle / écho, export rekordbox. Phase 2 : détection voix/instru et mash-ups, en s'appuyant sur les STEMS de rekordbox si disponibles. | Set utilisable rapidement ; chaque brique repose sur une analyse évaluée. Les mash-ups arrivent plus tard. |
| B | Tout d'un coup, avec séparation de pistes intégrée (ex. Demucs). | PyTorch, plusieurs minutes par morceau sans GPU, premier set utilisable beaucoup plus tard. |
| C | Reprendre l'analyse faite par rekordbox au lieu de la refaire. | Rapide, mais abandonne l'analyse SONAR que le propriétaire veut garder. Écartée. |

**Choix : A.** Le propriétaire a demandé la recommandation de Claude et l'a suivie.

## 5. Conception

### 5.1 Parcours du DJ
1. Nouvelle section **« Sets »** dans l'app. Il dépose des morceaux (multi-sélection ou
   dossier). Chaque morceau passe dans le pipeline existant (une tâche par morceau,
   parallélisée par Celery) ; un morceau déjà analysé (même empreinte sha256) n'est pas
   réanalysé.
2. Il voit la liste avec l'état d'analyse et, par morceau : BPM, Camelot, énergie,
   fiabilité, alertes (« grille irrégulière », « tonalité indéterminée »…).
3. Il lance « Construire le set » avec quelques réglages facultatifs (durée visée,
   morceau d'ouverture / de clôture, forme d'énergie).
4. SONAR affiche le set : une frise des morceaux, et entre chaque paire une **fiche de
   transition**. Il peut bloquer, retirer, réordonner, demander une autre transition ;
   seules les transitions touchées sont recalculées.
5. Il valide et télécharge l'XML rekordbox, l'importe, et joue.

### 5.2 Analyse (évolution du moteur, nouvelle version 1.2.0)
Modules spécialisés dans `backend/app/analysis/`, branchés après `beat_grid` :
- `meter.py` — premier temps de mesure et signature (priorité 4/4, puis 3/4 ; autres
  signatures → indéterminé). Choix de la phase par accents par position dans la mesure
  (énergie basse fréquence, changements harmoniques, nouveautés), jamais par la seule
  règle « grosse caisse = premier temps ». Résultat : estimation + fiabilité +
  alternative + indéterminé.
- `phrases.py` — limites de phrases alignées sur les mesures (8/16/32), par nouveauté
  sur matrices d'autosimilarité (chroma, timbre, énergie) quantifiée à la mesure.
- `energy.py` — courbe d'énergie par mesure (RMS, flux spectral, part de basses) et
  rôles de sections : `intro`, `montée`, `pleine`, `break`, `outro`. Ce sont des rôles
  énergétiques, pas des étiquettes de genre.
- `key.py` — inchangé sur le fond ; ajout de la notation Camelot. Les améliorations
  identifiées en 03 ter (faux positifs sur percussions, séparation harmonique/percussive)
  ne sont intégrées qu'après comparaison sur dev.
- Phase 2 : `vocals.py` — présence de voix par mesure.

Les résultats par mesure sont stockés avec l'analyse (champ `extra` de
`musical_analyses` ou table dédiée si le volume l'impose — choix au constructeur).
Le schéma des résultats reste additif : les clients actuels ne voient aucun changement.

### 5.3 Construction du set
- **Score de chaque paire (A → B)** : écart de tempo atteignable au pitch (y compris
  demi/double tempo), compatibilité Camelot (même clé, ±1, relative, +2 en montée
  d'énergie ; tonalité indéterminée = pas de bonus, jamais « compatible »), écart
  d'énergie par rapport à la courbe visée, existence de fenêtres de sortie (A) et
  d'entrée (B) propres et assez longues, fiabilité des analyses en jeu.
- **Ordre** : recherche heuristique (recherche en faisceau ou équivalent) sur les scores,
  sous contraintes (morceaux bloqués, ouverture/clôture). Lots visés : jusqu'à ~100
  morceaux.
- **Choix de la technique par paire** :
  - *Mélange long* (16 ou 32 mesures, échange des basses) : tempos proches, phrases
    fiables des deux côtés, fenêtres calmes disponibles.
  - *Coupe sur la phrase* : tempos éloignés ou structures courtes (rap, open format).
  - *Boucle de sortie* : la sortie de A est trop courte ou trop chargée.
  - *Écho / filtre de sortie* : changement de tempo ou de tonalité trop grand pour un
    mélange.
  - Si la fiabilité ne permet aucune technique précise : transition marquée
    **« à vérifier »** avec la raison.
- **Fiche de transition** : technique, point de sortie de A (mesure + temps), point
  d'entrée de B, durée en mesures, réglage de pitch, étapes (« mesure 1 : entrer B basses
  coupées ; mesure 17 : échanger les basses ; mesure 33 : sortir A »), raisons du choix,
  alertes.

### 5.4 Export rekordbox
- Fichier XML de bibliothèque rekordbox : `COLLECTION` (morceaux), `TEMPO` (grille
  SONAR), `POSITION_MARK` (repères mémoire et hot cues nommés aux points d'entrée et de
  sortie, boucles), commentaires, et une playlist ordonnée sous `PLAYLISTS`.
- **Chemin des fichiers** : rekordbox a besoin du chemin du fichier sur l'ordinateur du
  DJ, que SONAR ne connaît pas (les fichiers sont envoyés par le navigateur). Le DJ
  indique une fois le dossier racine de sa musique ; SONAR reconstitue les chemins à
  partir du nom de fichier d'origine et signale les ambiguïtés.
- L'export n'écrit jamais dans la base rekordbox elle-même : le DJ importe l'XML.
- Risque connu : décalage des repères sur certains MP3 (délai d'encodage). À mesurer
  sur de vrais fichiers et compenser si nécessaire.
- Format à valider sur un XML réellement exporté par rekordbox 7.

### 5.5 Interface
- Section « Sets » : liste des morceaux, construction, frise du set, fiches de
  transition, boutons bloquer/retirer/réordonner, export.
- Vue morceau : forme d'onde avec temps, premiers temps de mesure, phrases, sections et
  énergie, synchronisée avec le lecteur existant ; zones incertaines visibles.
- Écoute d'une transition : lecture de la fin de A puis du début de B aux points prévus
  (pas de mixage audio, simple aperçu des deux points).
- Le mode démo existant est conservé.

### 5.6 Évaluation
- Le banc d'essai existant est étendu : premier temps, signature, phrases et sections,
  avec résultats versionnés et séparation dev/test.
- Difficulté connue (diagnostic 03 ter) : peu de morceaux complets, sous licence
  ouverte, annotés en premier temps / phrases. Les références disponibles (GuitarSet,
  ASAP pour le premier temps) sont exploitées ; tout corpus synthétique est documenté
  comme tel.
- Validation pratique (facultative, cf. § 5.8) : le propriétaire joue des sets générés et peut noter chaque transition
  (« jouée telle quelle », « ajustée », « inutilisable ») ; ces retours servent à juger
  le constructeur de set, pas à modifier les références du banc d'essai.

### 5.7 Découpage
- **Phase 1a** : premier temps + mesure, phrases, énergie/sections, Camelot ; banc d'essai.
- **Phase 1b** : import par lot, construction du set, fiches de transition, interface.
- **Phase 1c** : export rekordbox, test d'import réel.
- **Phase 2** : voix/instru par mesure, suggestions de mash-up, STEMS rekordbox.

### 5.8 Réponses du propriétaire (relecture du document)
- **Machine** : SONAR tourne sur le **même PC Windows** que rekordbox et la musique.
  → Import principal **depuis le dossier de musique** (monté en lecture seule dans les
  conteneurs), chemins exacts, plus d'envoi par le navigateur pour ce cas (l'envoi
  existant reste disponible). `Location` au format Windows
  (`file://localhost/C:/…`). Remplace la reconstitution de chemins du § 5.4.
  Le développement se fait sous Linux ; l'installation sous Windows (Docker Desktop)
  doit être documentée et testée par le propriétaire.
- **rekordbox** : bibliothèque **vide**, rien à protéger aujourd'hui. → L'export inclut
  la grille SONAR (`TEMPO`), des repères mémoire et des hot cues. Garde-fou conservé :
  si un morceau existe déjà dans la collection, SONAR prévient avant d'écraser.
- **Niveau** : **débutant**. → Chaque fiche de transition explique tout, avec les
  commandes de la FLX4 (EQ LOW/MID/HI, filtre CFX, Beat FX ECHO, boutons de boucle,
  pitch, SYNC), pourquoi la technique a été choisie, et un **niveau de difficulté**.
  Les techniques simples sont privilégiées par défaut ; les mélanges longs restent
  proposés avec leur niveau. Hypothèse d'usage de SYNC/quantize → la fiabilité de la
  grille est un critère strict : grille douteuse = transition « à vérifier ».
- **Évaluation** : **pas d'utilisation des morceaux du propriétaire** pour l'évaluation.
  → Le banc d'essai reste sur données ouvertes. La fiabilité du premier temps et des
  phrases sur sa musique n'est **pas chiffrable** : on le dit, et « à vérifier » sera
  fréquent au début. (Le bouton de retour par transition du § 5.6 devient facultatif,
  reste local et ne sert qu'à afficher un bilan au propriétaire.)

### 5.9 Décisions prises par Claude (à relire par le propriétaire)
- **Bibliothèque globale** : un morceau analysé appartient à une bibliothèque commune,
  réutilisable par plusieurs sets ; dédoublonnage par sha256 calculé avant l'envoi
  (dans le navigateur), pour ne pas renvoyer ni réanalyser un morceau connu.
- **Sélection** : sans durée visée, le set ordonne tous les morceaux importés ; avec une
  durée visée, SONAR choisit le sous-ensemble qui la remplit le mieux et liste les
  morceaux écartés avec la raison. Un morceau est joué jusqu'à sa fenêtre de sortie
  choisie (pas forcément jusqu'à la fin), ce qui fixe la durée estimée du set.
- **Si l'analyse de premier temps / phrases s'avère faible après la phase 1a** : on
  continue la phase 1b, mais le constructeur se replie sur les techniques qui n'exigent
  pas de phrases fiables (coupe sur le temps, écho, boucle courte) et marque « à
  vérifier » ; le rapport de la phase 1a dit clairement où en est la fiabilité.

## 6. Laissé au constructeur
- Stockage des données par mesure (`extra` ou table dédiée).
- Algorithme exact d'ordonnancement et pondération des scores (réglés sur des cas
  concrets, documentés).
- Seuils de fiabilité, sur données dev uniquement.
- Détail visuel des écrans, dans le style actuel de SONAR.
- Paramètres de parallélisme Celery et limites de taille de lot.
