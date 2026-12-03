# Routes

TanStack Start uses **file-based routing**. Every `.tsx` file in this directory
defines a route. Do **not** create `src/pages/`, `src/routes/_app/index.tsx`, or
`app/layout.tsx` — those are Next.js / Remix conventions. The only root layout
is `src/routes/__root.tsx`.

## Conventions

| File | URL |
| --- | --- |
| `index.tsx` | `/` |
| `about.tsx` | `/about` |
| `users/index.tsx` | `/users` |
| `users/$id.tsx` | `/users/:id` (dynamic — bare `$`, no curly braces) |
| `posts/{-$category}.tsx` | `/posts/:category?` (optional segment) |
| `files/$.tsx` | `/files/*` (splat — read via `_splat` param, never `*`) |
| `_layout.tsx` | layout route (renders children via `<Outlet />`) |
| `__root.tsx` | app shell — wraps every page; preserve `<Outlet />` |

`routeTree.gen.ts` is auto-generated. Don't edit it by hand.

## Atelier APEL

### Atelier familial

`/famille/` propose cinq membres cochés et accepte jusqu’à vingt participants.
Les six pauses invitent à discuter sans afficher les réponses des participants.
La séance reste dans `egogramme_famille_v1` sur le navigateur partagé. Le service
de débrief ne reçoit que les six scores moyens et l’accord du groupe. Le PDF
ne contient que le débrief collectif. Avant publication, appliquer
`20261203170000_usage_famille.sql` pour autoriser ce parcours dans les statistiques.

### Atelier professionnel

`/equipe/` réutilise le parcours partagé : trois membres cochés au départ,
fonctions modifiables, ajout de membres jusqu'à six, 60 questions standard
et pauses toutes les dix questions. Le calcul des scores est inchangé.
Les débriefs individuels et collectif et leurs PDF concernent la coopération
au travail, sans diagnostic ou évaluation RH. Le prompt professionnel dédié
ne reprend pas les consignes cliniques des autres parcours.

La séance reprend depuis `egogramme_equipe_v1`, sans écriture dans les séances
APEL, les résultats scouts ou Mon Espace. Les événements de ce parcours ne
sont pas attribués aux compteurs APEL/scouts. Les données des présents sont
transmises au service IA uniquement lors de la génération consentie.
La photo du sommet est fournie et choisie par l'utilisateur.

## Statistiques unifiées (v2)

Appliquer `20261127140000_usage_v2.sql` dans Supabase **avant** la publication.
Cette migration crée les tables privées `usage_events` / `usage_config` et
une tâche pg_cron de suppression quotidienne des événements de plus de 90 jours.
L'activation de pg_cron nécessite les droits administrateur PostgreSQL ; un échec
annule toute la transaction. Vérifier la présence de `usage-v2-retention` dans
`cron.job`, puis tester ingestion et lecture avec la population interne.

`/stats` suit les six parcours via `/api/public/usage`, après accord facultatif
et hors DNT. Les événements sont validés strictement, horodatés au serveur et
dédupliqués par UUID (réessai avec le même UUID). Aucune IP, URL complète,
réponse, score, nom ou texte n'entre dans ces événements. Toutes les pages
sont normalisées ; les paramètres d'URL ne sont jamais conservés.
Une navigation correspond à un onglet, avec expiration après 30 minutes.
Une séance est indépendante de la navigation et persiste pour la reprise.
Une reprise héritée ne crée pas rétroactivement de départ, bloc ou fin de test.
Les six parcours suivent les 60 réponses indépendamment de la demande IA.
Les cohortes mûres ont sept jours complets d'observation ; les récentes sont
séparées. Les bornes serveur sont communes aux données et comparaisons.

Les exports explicites seuls sont comptés (PDF/PNG), pas les rendus pour upload.
Un clic de fichier hébergé ne prouve pas sa sauvegarde sur disque.
Origine, type et lieu d'export sont distincts. Les nouveaux fichiers hébergés
portent une identité aléatoire de rapport dans leur chemin, sans texte analytique.
Les rapports historiques sans identité restent inconnus ; ils ne gonflent pas
le compteur de rapports distincts identifiés. L'empreinte du texte servant
à retrouver une identité reste exclusivement dans le navigateur.
L'administration est reconnue au serveur ; les essais localhost sont signalés
par le client. Les données client ne constituent pas une preuve anti-fraude.

`/api/admin/usage` et `/api/stats` exigent un compte administrateur confirmé.
La pagination a une limite explicite, jamais remplacée par zéro.
Le refus, les blocages réseau et les onglets fermés créent des trous de mesure :
les statistiques décrivent les actions observées, pas tous les visiteurs réels.
Les anciennes routes de collecte renvoient 410 ; l'historique est consultable
séparément et ne s'additionne pas au modèle unifié.

### Ancien historique

Le tableau historique « Téléchargements de rapports » utilisait la migration
`20261119160000_report_downloads.sql`. Chaque export PDF ou PNG déclenché par
l'utilisateur compte une fois, y compris les clics sur les fichiers déjà stockés.
Le téléchargement est attribué à la page d'origine (y compris Mon espace ou
Administration), sans transmettre de nom ni de contenu. Orientation conserve
son compteur PDF historique. Le navigateur ne confirme pas l'écriture sur disque.

Comme `/duo` et `/apel`, `/scout` alimente les courbes de fréquentation de `/stats`
via `page_events` (migration `20261119150000_scout_page_events.sql`). Une visite,
un démarrage validé et un rapport de maîtrise généré sont comptés séparément,
au plus une fois par visiteur et par jour UTC. Les rapports individuels ne sont
pas comptés. Ces indicateurs ne dépendent pas du partage des scores nominatifs.

`/apel` propose un atelier sur un écran partagé pour 2 à 20 membres présents :
60 questions de la variante APEL, pauses toutes les 10 questions (y compris la
dernière), puis rapports personnels et collectif en PDF et lien de partage.

La séance est conservée dans `localStorage` sous `egogramme_apel_v1`, séparément
du solo et du duo. Elle reprend après un rechargement. Le bouton « Effacer cette
séance » supprime les réponses et les rapports de cet appareil. Sur un
ordinateur partagé, les rapports restent accessibles tant que la séance n'est
pas effacée. Les rapports ne sont pas ajoutés à Mon Espace.

La génération, déclenchée explicitement après accord des participants, utilise
`POST /api/analysis/apel-stream`. Le serveur valide les participants et leurs
60 réponses puis calcule les scores avec le mapping partagé. Les fonctions
contextualisent les exemples sans déterminer le profil. Une fois les rapports
générés, la séance est enregistrée anonymisée dans `apel_sessions` via
`POST /api/public/apel-save` : fonctions, scores et rapports, prénoms remplacés
par les fonctions, sans les réponses brutes. Les analyses terminées sont conservées
localement ; la reprise ne relance que les rapports manquants.

Le logo est un asset fourni pour ce parcours indépendant, sans affiliation
officielle. L'atelier ne doit pas servir à évaluer une aptitude à une fonction.

## Orientation au lycée

`/orientation` (également accessible avec un slash final) propose le parcours
validé « Me connaître → Explorer des métiers → En parler → Essayer ». Les quatre
photographies sont des recadrages séparés du montage fourni par l'utilisateur.
Les 60 questions standard sont conservées avec des exemples de vie au lycée ;
le scoring est partagé avec l'atelier APEL dans `egogram-scoring.ts`.

Les pistes sont des hypothèses de réflexion, pas des talents mesurés ou des
scores de compatibilité professionnelle. Les scores identiques ne produisent
pas de dominante arbitraire. Chaque dimension propose des questions distinctes
pour le lycéen et le parent, une situation quotidienne et une expérience.

L'analyse IA est facultative. `POST /api/analysis/orientation-stream` exige un
accord explicite et 60 réponses booléennes, recalcule les scores côté serveur,
puis utilise les trois champs facultatifs d'intérêts et d'expériences. Les notes
de dialogue et le plan d'action ne sont pas transmis à Gemini. Le rapport doit
atteindre son marqueur final avant d'être ajouté au carnet ou au PDF ; un texte
interrompu est signalé comme incomplet.

Sans option de sauvegarde, le carnet reste en mémoire jusqu'au rechargement.
La sauvegarde sur l'appareil est volontaire, isolée sous
`egogramme_orientation_v1`, avec effacement explicite. Aucune écriture du carnet
en base Supabase ni ajout à Mon Espace. L'accord IA n'est pas sauvegardé.
Le PDF contient le bilan terminé, les questions, les notes et le plan d'action.

Tests ciblés : `node --test tests/orientation.test.cjs tests/apel-session.test.cjs`.

### Statistiques Orientation (S2)

Appliquer `supabase/migrations/20261115090000_orientation_events.sql` dans le
SQL Editor du projet Supabase avant de publier cette version. La table privée
`orientation_events` n'est lisible ni inscriptible avec les rôles publics.
`POST /api/public/track-orientation` accepte exclusivement les identifiants
aléatoires, types d'événements et métadonnées contrôlées ; les dates sont définies
par la base. Il refuse tout champ supplémentaire, dont réponses, notes et scores.
Les renvois HTTP conservent le même identifiant d'événement (insertion idempotente).

Le compteur `pdf_downloaded` est envoyé après création réussie du PDF et
déclenchement du téléchargement navigateur. Deux téléchargements ont deux
identifiants distincts, même le même jour sur le même réseau. Cela ne prouve
pas l'enregistrement sur disque. Les échecs de création ne sont pas comptés.
Les erreurs de suivi sont journalisées sans masquer la disponibilité du carnet.

`GET /api/admin/orientation-stats?since=ISO` vérifie le jeton Supabase et l'adresse
administrateur côté serveur. Il pagine les événements de la période jusqu'à un
instant figé, sans tronquer silencieusement les résultats, et retourne aussi le
total PDF depuis le début. L'absence de table affiche une erreur, pas des zéros.
La section `/stats` réutilise les périodes existantes, dont aujourd'hui par heure
par défaut, et dispose d'une actualisation indépendante.

Les visites comptent les ouvertures de page ; les autres étapes sont comptées
par parcours, pas par élève ou adresse IP. Un identifiant reste en mémoire, ou
dans le carnet si sa sauvegarde volontaire est activée. Les carnets version 1
sans identifiant restent compatibles, sans reconstitution d'événements anciens.
Les ouvertures du volet parent ne prouvent pas une discussion.

Les taux de complétion et de premier essai portent sur les mêmes parcours
démarrés dans la période. Un essai préparé exige une action et une échéance
non vides, pas sa réalisation. La progression par blocs est cumulative pour
cette cohorte : atteindre 60 questions implique avoir atteint les blocs précédents.
Les demandes IA ont un identifiant distinct ; seules les demandes de la période
ayant reçu un résultat participent au taux d'échec. La médiane concerne leurs
réussites, et les demandes sans résultat reçu restent séparées. L'IA est facultative.
Le signal navigateur Do Not Track est respecté.

Tests : `node --test tests/orientation-stats.test.cjs tests/orientation.test.cjs tests/apel-session.test.cjs`.
