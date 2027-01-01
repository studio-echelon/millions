![Millions : votre Supabase, sur votre serveur, pour moins de 30 € par mois](docs/banniere.svg)

Millions installe les briques libres de Supabase (base PostgreSQL, comptes, API, temps réel, fichiers, fonctions), les met derrière HTTPS, les sauvegarde toutes les heures, les surveille et ajoute sa propre console en français. La bibliothèque `@supabase/supabase-js` marche sans changement : dans vos sites, seules l'adresse et la clé changent.

![La console en mouvement](docs/console.gif)

Le diamant est fait de milliers de points. Chaque service en tient une part : s'il tombe en panne, sa part se détache et tombe.

![Deux services en panne](docs/panne.png)

Dans la console :

- **Ctrl K** : chercher une page, une table, une colonne ou une action.
- **Schéma** : toutes les tables et leurs liens sur une carte qu'on déplace et qu'on agrandit.
- **Requêtes** : couleurs, propositions au clavier, historique gardé dans votre navigateur, résultat en tableau ou en barres, export CSV.
- **Tables** : créer une table sans écrire de SQL, modifier une ligne sur le côté, voir colonnes, règles d'accès et index.
- **Réglages** : adresse du site, connexion avec Google, GitHub ou cinq autres, courriels, alertes, paiements, clés des fonctions. Rien à taper sur le serveur.
- **Activité** : requêtes, connexions, processeur et mémoire, une mesure par minute sur 24 heures. Elle repart de zéro si la console redémarre.
- **Clair ou sombre**, sur ordinateur et sur téléphone.

![La carte des tables, en sombre](docs/schema.png)

## Ce que ça coûte

Prix TTC relevés le 31 décembre 2026, « à partir de ». Vérifiez la durée d'engagement avant de commander.

| | Pour démarrer | Plus au large |
|---|---|---|
| Serveur OVHcloud | VPS-3, 6 cœurs, 12 Go : 12,48 € | VPS-4, 8 cœurs, 24 Go : 23,95 € |
| Sauvegarde quotidienne OVHcloud | 1,32 € | 1,32 € |
| Copie ailleurs, Hetzner Storage Box | 3,84 € | 3,84 € |
| **Par mois** | **17,64 €** | **29,11 €** |

Le nom de domaine et l'envoi de courriels sont en plus.

### À 0 € par mois

Tous les logiciels sont gratuits. Seul le serveur se paie, et Oracle Cloud en prête un sans limite de durée (offre « Always Free », Ampere A1) : 2 cœurs et 12 Go de mémoire d'après les annonces de 2026. Vérifiez l'offre du jour, elle a été réduite de moitié en juin 2026.

1. Créez une machine **VM.Standard.A1.Flex** avec **Ubuntu**, 2 cœurs, 12 Go.
2. Dans la liste de sécurité du réseau, ouvrez les ports 80 et 443.
3. Sans nom de domaine, utilisez `203-0-113-10.sslip.io`, avec l'adresse de votre serveur.

Ce que ce choix coûte autrement : Oracle demande une carte bancaire, les machines gratuites manquent souvent, et Oracle peut arrêter une machine trop peu utilisée ou changer l'offre. Copiez vos sauvegardes ailleurs. C'est bien pour essayer ou pour un petit site, moins pour le site d'un client. Cette voie n'a pas encore été essayée.

La 3D tourne dans l'ordinateur du visiteur, pas sur le serveur : celui-ci ne fait qu'envoyer les fichiers. Ce qui compte est donc leur poids. Compressez vos modèles (Draco ou Meshopt, textures KTX2).

## Installer avec Claude

Dans Claude Code, sur votre ordinateur :

```
/plugin marketplace add studio-echelon/millions
/plugin install millions@millions
```

Puis dites « installe Millions sur mon VPS ». Claude vérifie le serveur, installe tout, contrôle que ça répond et se branche dessus. Il ne voit ni vos mots de passe ni vos clés Supabase. Une fois branché, [il fait le travail à votre place](#brancher-claude-mcp). Il faut pouvoir se connecter au serveur avec une clé SSH.

## Installer à la main

Il faut un serveur Ubuntu ou Debian (neuf, ou [avec déjà un site dessus](#sur-un-serveur-qui-a-déjà-un-site)), et trois noms chez votre hébergeur de domaine qui mènent à son adresse : `api.exemple.fr`, `console.exemple.fr` et `studio.exemple.fr`.

```sh
git clone https://github.com/studio-echelon/millions.git && cd millions
sudo sh installer.sh --domaine exemple.fr --cout 17.64
```

Coupé en route ? Relancez la même commande, elle reprend. Le mot de passe de la console s'affiche à la fin ; pour le revoir, `millions mot-de-passe`.

### Sur un serveur qui a déjà un site

Ajoutez `--a-cote`. Votre site garde ses ports et ses réglages, Millions n'ouvre rien de plus sur Internet :

```sh
sudo sh installer.sh --a-cote --domaine exemple.fr
```

Il faut 3,5 Go de mémoire libre. Millions prend alors ses réglages sur la moitié de la mémoire du serveur.

À la fin, il reste une étape : dire à votre serveur web d'envoyer les trois noms vers Millions. Pour nginx, le fichier est déjà écrit et l'installation affiche les deux commandes à lancer. Pour un autre, envoyez ces noms vers l'adresse affichée, avec HTTPS et les websockets.

- Si `api.exemple.fr` sert déjà, prenez un nom à part : `--domaine data.exemple.fr`.
- Si votre serveur web tourne dans Docker, l'installation le voit et vous donne l'adresse à utiliser, sur son propre réseau.
- Si un autre Supabase tourne déjà là, ou si Docker est trop ancien, l'installation s'arrête sans rien toucher.

Les deux partagent le même serveur : s'il tombe ou s'il sature, les deux s'arrêtent. Essayé avec nginx, posé sur le serveur et dans Docker. Pas encore avec Apache, Traefik, Coolify ou Plesk.

### Une seule commande : `millions`

Tapez `millions` sur le serveur : elle dit ce qui marche, ce qui cloche, et comment le régler.

```
Services : 15 sur 15 en marche
Console : https://console.exemple.fr
API : https://api.exemple.fr
Disque : 31 % pris, 66G libres
Mémoire : 2175 Mo sur 11940
Dernière sauvegarde : il y a 12 min, 24 gardées
Copie ailleurs : il y a 40 min
Tout va bien.
```

Tout est rangé dans un seul dossier, avec un mode d'emploi que Claude lit en arrivant :

```
/opt/millions
├── CLAUDE.md      où sont les choses, quoi faire quand ça va mal
├── supabase/      les logiciels officiels, vos réglages (.env), vos données
├── sites/         un fichier par site web
├── www/           les pages de ces sites
├── reglages/      la base, réglée pour la taille du serveur
├── sauvegardes/   la base, toutes les heures
├── journaux/      copie externe, dernière restauration
└── code/          Millions
```

`supabase/.env` contient toutes les clés : ne partagez jamais ce fichier.

Studio, le tableau de bord officiel de Supabase, est installé aussi, protégé par son propre mot de passe (`millions mot-de-passe`). Il a tous les droits sur la base. Deux options :

- `--sans-studio` : plus léger, avec la console Millions seule.
- `--journaux` : ajoute les journaux de tous les services dans Studio. Il faut 8 Go de mémoire. L'outil qui les ramasse accède à Docker, donc à tout le serveur.

Ensuite :

1. **Courriels.** Console, page **Réglages**. Sans ça, ni confirmation d'inscription ni mot de passe oublié.
2. **Copie ailleurs.** `millions copie u123456@u123456.your-storagebox.de 23`. Une sauvegarde gardée sur le même serveur disparaît avec lui.
3. **Vos sites.** Copiez l'exemple de `/opt/millions/sites`, puis `millions sites`. Un fichier mal écrit est refusé sans rien couper.

## Venir de Supabase

![Un transfert en cours](docs/transfert.png)

Dans la console, page **Transfert** : choisissez « Une seule fois », puis collez l'adresse de la base et la clé secrète de l'ancien projet.

- **Rien n'est supprimé.** Supabase est seulement lu. Ici, le transfert ajoute les lignes et met à jour celles qui ont la même clé. Une sauvegarde part avant.
- **On peut le relancer.** Seuls les ajouts et les changements arrivent, rien n'est doublé.
- **Tout est compté.** À la fin, la console dit pour chaque table si des lignes manquent.
- **Qui gagne ?** Supabase, sauf si vous cochez « Garder ma version ». Cochez-la dès que vos sites écrivent dans Millions.

| Suit | À refaire à la main |
|---|---|
| Tables, données, vues, index, règles d'accès | Edge Functions : donnez leur code à Claude, il les met en ligne |
| Fonctions SQL et déclencheurs, même ceux posés sur les comptes | Connexion par Google, GitHub, etc. (page Réglages) |
| Comptes, avec leurs mots de passe | Tâches planifiées et secrets du Vault |
| Fichiers, avec leur propriétaire et leurs règles | Fonctions, règles ou types modifiés après un premier transfert (la page les liste) |
| Tables suivies en temps réel | Réglages des courriels |

Une ligne effacée sur Supabase après un premier transfert reste ici. Une table sans clé primaire ne peut qu'ajouter : une ligne modifiée là-bas arrive en plus de l'ancienne.

### Garder les deux en doublon

![Le doublon, page Transfert](docs/doublon.png)

Pour essayer sans risque : vos sites restent sur Supabase, et Millions suit tout seul. Page **Transfert**, choisissez « En doublon » et un rythme, du quart d'heure à une fois par jour.

- **Seulement ce qui change.** Une table qui n'a pas bougé n'est pas lue. Dans les autres, seules les lignes nouvelles ou modifiées voyagent. Une table sans clé primaire est relue en entier dès qu'elle bouge.
- **Prouvé, pas supposé.** À chaque passage, les tables qui ont bougé sont comptées et comparées des deux côtés, ligne par ligne, avec une empreinte. Les autres le sont une fois par jour.
- **Rien n'est écrit sur Supabase.** Pas de déclencheur, pas de réplication à activer.
- **Les effacements.** Une ligne effacée là-bas reste ici et la console la compte. Cochez « Effacer aussi ici » pour une copie exacte. Même là, les comptes et les fichiers restent, et une grosse part d'une table effacée d'un coup est gardée par prudence.
- **L'accès à Supabase** est gardé chiffré avec `MILLIONS_SECRET`, et oublié quand vous arrêtez.

Ce n'est pas instantané : entre deux passages, Millions a du retard. Les ajouts suivent : tables, colonnes, index, règles. Un type, une fonction ou une règle modifiés là-bas ne suivent pas, la page les liste. Si un compte est supprimé là-bas puis recréé avec la même adresse, l'ancien reste ici et le nouveau ne peut pas entrer : l'écart s'affiche, à vous de choisir lequel garder. Avant de basculer un site, rattrapez une dernière fois, puis arrêtez le doublon.

## Est-ce aussi bien que Supabase ?

Pour vos sites, ce sont les mêmes logiciels : base, comptes, API, temps réel, fichiers et fonctions répondent de la même façon. Ce qui change est autour.

| | Supabase | Millions |
|---|---|---|
| Code de vos sites | | Le même, sauf l'adresse et la clé |
| Panne du serveur | Leur équipe s'en occupe | Vous, avec la dernière sauvegarde |
| Mises à jour | Faites pour vous | Une commande à lancer |
| Retour en arrière | À la minute, en option payante | À l'heure près sur 24 heures, puis un par jour pendant 7 jours |
| Fichiers loin du serveur | Servis par un CDN mondial | Servis depuis un seul endroit |
| Copies de test (branches) | Oui | Non |
| Console | Très complète | Studio, leur tableau de bord en version auto-hébergée, plus la console Millions |
| Assistance | Oui | Non |

## Brancher Claude (MCP)

![La page Branchement](docs/claude.png)

Millions contient un serveur MCP. Claude regarde alors lui-même dans la base et, si vous le permettez, fait le travail : « ajoute des avis sous mes produits », « branche mon site », « règle la connexion avec Google ». Dans la console, page Branchement, copiez la commande :

```sh
claude mcp add --transport http millions https://console.exemple.fr/mcp --header "Authorization: Bearer <votre jeton>"
```

| Outil | Ce qu'il fait |
|---|---|
| `bilan` | À lire en premier : pannes, failles d'accès, sauvegardes, disque, lenteurs, inscriptions suspectes, ce qui est arrivé et ce qui a grossi. Chaque problème vient avec son remède |
| `plan_de_la_base` | Tables, colonnes, règles, fonctions et déclencheurs, en une fois |
| `etat_du_serveur` | Services, mémoire, disque, dernière sauvegarde |
| `lister_tables`, `decrire_table` | Tables, colonnes, index, règles d'accès |
| `lire_sql` | Une requête en lecture seule, 200 lignes au plus |
| `etat_du_transfert` | Avancement et bilan du transfert depuis Supabase |
| `sauvegarder` | Lance une sauvegarde |
| `etat_du_doublon`, `rattraper_doublon` | La copie de Supabase est-elle à jour et identique ? Et la mettre à jour tout de suite |
| `lister_commandes`, `lancer_commande`, `ajouter_commande` | Vos questions toutes prêtes |
| `brancher_un_site`, `types_typescript` | De quoi relier un site : adresse, clé publique, code, types de la base |
| `lister_fonctions`, `lire_fonction`, `lister_migrations`, `modeles_prets` | Ce qui est déjà en place |
| `lire_reglages`, `journaux` | Les réglages, sans aucun secret, et ce que dit chaque service |

### Le laisser tout faire

![La page Réglages](docs/reglages.png)

Au départ, Claude regarde sans toucher. Dans la console, page **Réglages**, choisissez « Il fait tout ». Il reçoit alors aussi :

| Outil | Ce qu'il fait |
|---|---|
| `essayer_sql`, `appliquer_migration` | Change la structure de la base. Essayé pour de faux d'abord, puis d'un bloc : tout passe ou rien. Une sauvegarde part avant, et le changement est noté comme chez Supabase |
| `poser_fonction`, `retirer_fonction` | Met une Edge Function en ligne et vérifie qu'elle démarre. Sinon, il reçoit l'erreur et corrige. L'ancienne version est gardée. Toutes les fonctions se coupent quelques secondes |
| `changer_reglages`, `redemarrer_service` | Règle le serveur. Si un service refuse de repartir, l'ancien réglage revient |
| `poser_modele`, `creer_dossier_de_fichiers` | Commentaires, messages privés, abonnements, dossiers de fichiers |
| `ecrire_sql` | Modifie des données |

Un mot de passe ou une clé ne passe jamais par la discussion : Claude refuse de les régler, vous les mettez dans la page Réglages, et ils ne se réaffichent nulle part. Claude ne peut pas non plus changer lui-même ce qu'il a le droit de faire.

Ces outils couvrent ceux du serveur MCP de Supabase, sauf les branches de test, la création de projets et la recherche dans leur documentation.

### Les commandes

![La page Commandes](docs/commandes.png)

Tapez `/` dans Claude Code, puis `millions` : `bilan`, `doublon`, `inscrits`, `actifs`, `revenus`, `abonnes`, `place`, `fichiers`, `compte`. Elles s'appellent `/mcp__millions__inscrits`, etc. Avec le plugin, il y a aussi `/millions:bilan`, `/millions:doublon`, `/millions:infos ventes` et `/millions:ajouter`.

Pour ajouter la vôtre, dites à Claude « ajoute une commande qui me donne les ventes du jour », ou passez par la page **Commandes**. C'est une requête SELECT avec un nom ; `$1` y devient une valeur demandée. Aucune commande ne peut modifier la base. Elles sont gardées dans `sauvegardes/commandes.json`.

- Le jeton permet de lire **toutes vos tables et la liste des comptes**, courriels compris, et ce que Claude lit part chez Anthropic. Ne le donnez qu'aux personnes qui ont déjà le mot de passe de la console.
- Il ne permet pas de lire les mots de passe, même chiffrés, ni les jetons de connexion des visiteurs, ni le Vault. Une clé écrite en dur dans une fonction ou un déclencheur reste lisible : rangez-la dans le Vault.
- « Il fait tout » donne tous les droits sur vos données à qui tient le jeton, et une fonction peut lire les clés que vous lui confiez. Gardez ce mode pour votre propre Claude. Sur le serveur : `millions claude tout` ou `millions claude lecture`. Pour tout couper : `millions regler MILLIONS_MCP_JETON ""`. Pour rouvrir : un jeton de 32 caractères au moins.
- La lecture passe par un utilisateur PostgreSQL à part, `millions_lecture`, qui n'a aucun droit d'écriture ni sur les fichiers du serveur.
- L'accès marche avec les logiciels qui savent envoyer un jeton, comme Claude Code. Les connecteurs de claude.ai demandent une connexion OAuth, que Millions n'a pas.

L'assistant est prié de lire `bilan` au début de chaque discussion. Il ne regarde rien quand il est fermé : pour être prévenu quand même, réglez les alertes ci-dessous.

## Être prévenu avant les autres

Toutes les 30 secondes, la console vérifie les services, le disque, la mémoire et les requêtes bloquées ; toutes les 10 minutes, les accès et les index. Elle prévient quand un problème apparaît et quand il est réglé, une seule fois chacun. Avec `millions reglages` :

| Ligne | Effet |
|---|---|
| `MILLIONS_ALERTE_URL` | Adresse d'un webhook Discord ou Slack, ou d'un sujet [ntfy](https://ntfy.sh) pour le téléphone |
| `MILLIONS_BATTEMENT_URL` | Adresse appelée à chaque passage, par exemple chez healthchecks.io. Si le serveur entier meurt, c'est ce service qui vous prévient |
| `MILLIONS_SAUVEGARDE_HEURES` | Heures entre deux sauvegardes, 1 par défaut. On garde les 24 dernières, puis une par jour pendant 7 jours |

## Modèles prêts

Dans la console, Tables puis Modèles. Les règles d'accès, les index et les limites sont compris.

| Modèle | Ce qu'il protège |
|---|---|
| Commentaires | On écrit seulement sous son nom, 10 par minute au plus, et vous pouvez en masquer |
| Messages privés | Seuls les membres lisent. On ouvre une conversation avec `rpc('ouvrir_conversation', { membres })` |
| Paiements et abonnements | Le livre de comptes, la formule de chacun et sa date de fin. Stripe le remplit par le guichet. Dans vos règles : `est_abonne()` |

## Le guichet : messages en rafale et paiements

Un petit service placé devant la base, sur la même adresse que l'API. Il lui faut les modèles Messages privés et Paiements.

### Messages

```js
await fetch(`${API}/millions/v1/messages`, { method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
  body: JSON.stringify({ conversation, texte, cle: crypto.randomUUID() }) })
```

- Les messages qui arrivent en même temps sont écrits ensemble. La réponse `201` ne part qu'une fois le paquet écrit sur le disque.
- Gardez la même `cle` quand vous renvoyez : le message n'est jamais en double.
- Si la base redémarre, les messages attendent jusqu'à 40 secondes. Au-delà, la réponse est `503` : renvoyez.
- 20 messages par seconde et par personne, réglable avec `MILLIONS_GUICHET_PAR_SECONDE`. On peut en envoyer jusqu'à 100 d'un coup, dans un tableau.

Mesuré sur le banc du projet, avec 4 processeurs réservés aux vrais logiciels (PostgreSQL, API, Caddy) et écriture forcée sur le disque :

| Essai | Voie habituelle | Guichet |
|---|---|---|
| 300 envois en même temps | 1 026 messages/s | 3 307 messages/s |
| 1 000 envois en même temps | 797 messages/s | 2 808 messages/s |
| Lire une conversation pendant 300 envois | 224 ms | 9 ms |

- Un million de messages, un par un : 4 min 40 s, un million en base, aucun en double.
- Base tuée net en pleine rafale : 18 906 messages envoyés, 18 906 en base, aucun en double, reprise en 21 s.
- À 1 000 envois en même temps, environ 2 % des connexions sont refusées et doivent réessayer.
- Pas mesuré : la diffusion en temps réel de ce volume aux autres visiteurs. Le frein par personne était levé pour l'essai.

### Paiements avec Stripe

1. Dans Stripe, créez vos prix, puis un webhook vers `https://api.exemple.fr/millions/v1/stripe` avec les événements `checkout.session.*`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.funds_*` et `customer.subscription.*`.
2. Dans la console, page **Réglages**, partie Paiements :

| Ligne | Valeur |
|---|---|
| `STRIPE_CLE_SECRETE` | Une clé limitée. En lecture : Events, Prices, Charges, Subscriptions. En écriture : Checkout Sessions, Customer portal |
| `STRIPE_SECRET_WEBHOOK` | Le secret du webhook, `whsec_…` |
| `MILLIONS_PAIEMENT_PRIX` | Vos prix et leur formule : `price_123:pro,price_456:equipe` |
| `MILLIONS_PAIEMENT_RETOUR` | La page où revenir : `https://www.exemple.fr/compte` |

3. Dans votre site, `POST /millions/v1/payer` avec `{ "prix": "price_123" }` rend l'adresse de la page de paiement, et `POST /millions/v1/gerer` celle où changer de carte ou arrêter. Les deux demandent l'en-tête `authorization` de la personne connectée, comme pour les messages.

Les cartes ne passent jamais par votre serveur : la page est celle de Stripe. Reçus, échecs, remboursements et litiges vont dans `paiements`, en centimes, une seule fois chacun, même si Stripe répète ou envoie dans le désordre. Toutes les heures et au démarrage, le guichet demande à Stripe ce qu'il aurait manqué. Ce n'est pas une comptabilité : factures et TVA restent chez Stripe.

`evenements_stripe` garde les messages de Stripe tels quels, donc des noms et des courriels : effacez les anciens si vous n'en avez plus besoin.

## Un gros site

La base, l'API et le temps réel se règlent seuls sur la taille du serveur, à l'installation et à chaque mise à jour. D'origine, la version à héberger soi-même de Supabase garde les mêmes réglages partout : 128 Mo pour la base et 200 connectés en temps réel.

Mesuré sur une machine GitHub de 4 cœurs et 16 Go, la taille d'un VPS courant, avec 2 millions d'articles et 500 000 commentaires. La même machine jouait aussi les visiteurs : un serveur à lui seul a donc plus de marge.

| Connectés en temps réel | Réglages d'origine | Millions |
|---|---|---|
| 500 | 200 entrent, 300 refusés | 500, tous les messages reçus |
| 2 000 | 205 entrent | 2 000, tous les messages reçus |
| 5 000 | 200 entrent | 5 000, 49 000 messages sur 49 000, 95 % en 5 ms |

| Visiteurs en même temps | Demandes par seconde | La moitié servies en | 95 % servies en | Ratées |
|---|---|---|---|---|
| 1 000 | 497 | 2 ms | 4 ms | 0 |
| 3 000 | 1 469 | 7 ms | 0,54 s | 0 |
| 6 000 | 1 435 | 2,6 s | 6,9 s | 0 |

Le moins bon de cinq passages : au meilleur, 95 % des demandes passent en 5 ms à 3 000 visiteurs, et en 1,2 s à 6 000. Chaque visiteur fait une demande toutes les 1 à 3 secondes, une sur dix écrit. Toutes les écritures confirmées étaient en base. Au-delà de 3 000 visiteurs actifs en même temps, rien ne se perd mais tout ralentit : il faut plus de cœurs.

- **Serveur agrandi ?** `millions taille`. La commande `millions` vous le rappelle.
- **Vos propres réglages PostgreSQL** vont dans `reglages/perso.conf`, que Millions ne modifie jamais. `millions regler MILLIONS_TAILLE fixe` arrête le réglage automatique.
- **Cloudflare devant ?** `millions relais cloudflare`. Sans ça, tous vos visiteurs semblent venir de la même adresse, et le frein contre les essais de mots de passe les bloque ensemble.
- **Les limites.** 10 000 connectés en temps réel au plus. Et un seul serveur : s'il tombe, le site tombe. Pour un site où chaque minute d'arrêt coûte cher, c'est Supabase qu'il faut.

## Vérifier la charge

```sh
node outils/charge.mjs 250 40 https://www.exemple.fr/ https://www.exemple.fr/modele.glb
```

Mesuré sur une vraie installation, une machine GitHub de 2 cœurs et 8 Go qui jouait aussi les visiteurs : 250 personnes, une page et trois lectures dans la base chacune, toutes les 1 à 3 secondes. 4 937 demandes, aucune ratée, 95 % servies en moins de 10 ms, 2,2 Go de mémoire pris. Entre un vrai visiteur et votre serveur, il faut ajouter le trajet sur Internet.

## Ce qu'on lui a fait subir

Rejoué à chaque envoi sur GitHub, sur une installation neuve :

| Panne provoquée | Résultat |
|---|---|
| Les 15 services tués un par un, puis tous au même instant | Tout revient seul, en 45 s environ |
| Base tuée trois fois pendant que 40 personnes écrivent | Trois passages, de 8 694 à 16 941 écritures confirmées, aucune perdue. Pendant la panne, le site reçoit des refus et doit réessayer |
| Docker redémarré | Tout revient seul, en moins d'une minute |
| Disque rempli jusqu'au dernier octet | Réglages, clés et données intacts, ça repart dès qu'il y a de la place |
| Après tout ça, relecture de la base page par page | 382 index et toutes les tables, aucun défaut |
| Mise à jour cassée | L'ancienne version revient seule |
| Serveur effacé | Reconstruit depuis la copie externe, avec les mêmes clés, comptes et fichiers |

Les attaques sont dans [SECURITY.md](SECURITY.md).

## Tous les jours

| Besoin | Commande |
|---|---|
| Savoir si tout va bien | `millions` |
| Lire ce que dit un service, le redémarrer | `millions journaux auth`, `millions redemarrer auth` |
| Changer un réglage | `millions reglages` |
| Revenir à une sauvegarde | `millions sauvegardes`, puis `millions restaurer FICHIER`. Tout ou rien, et l'état du moment est gardé d'abord |
| Mettre à jour Millions | `git pull`, puis `sudo sh installer.sh`. Si la nouvelle version ne démarre pas, l'ancienne revient toute seule |
| Mettre à jour les logiciels de Supabase | `millions mettre-a-jour supabase` |
| Repartir sur un serveur neuf | `sudo sh installer.sh --reprendre DOSSIER`, avec le dossier `millions/` de la copie externe |
| Tout le reste | `millions aide` |

## Ce que Millions ne fait pas

- Revenir à la minute près : on revient à la dernière sauvegarde, donc jusqu'à une heure en arrière.
- Tenir debout si le serveur tombe : il n'y en a qu'un.
- Plusieurs projets : une installation, un projet.
- Encaisser sans Stripe : c'est lui qui prend l'argent, avec sa commission. Pour un autre service, votre serveur appelle `noter_paiement`.
- Les sauvegardes contiennent la base. Les fichiers envoyés par vos visiteurs ne sont gardés en double que par la copie externe.

## Ce qui n'a pas encore été essayé

- Un VPS public, avec un vrai nom de domaine et HTTPS. Les essais tournent sur des machines GitHub, sans adresse publique.
- Un transfert depuis un projet hébergé chez Supabase. Il est essayé depuis une autre base, faite avec l'image officielle de Supabase.
- Un vrai compte Stripe.
- Le temps réel au-delà de 5 000 connectés, ou par les changements de la base (`postgres_changes`) à fort volume. Les chiffres plus haut sont ceux des salons (`broadcast`).

Pour un site qui a déjà des utilisateurs, gardez Supabase en principal et [Millions en doublon](#garder-les-deux-en-doublon) le temps de vérifier.

## Essais

`npm ci --prefix console && npm ci --prefix essais && npm test --prefix essais` lance la console contre un vrai PostgreSQL. Avec `PG_BIN` (dossier des outils PostgreSQL 17 ou plus), un transfert complet est joué en plus. Sur GitHub, chaque envoi installe en plus le tout sur une machine neuve, crée un compte, écrit, sauvegarde, restaure, ouvre Studio, transfère une autre base, puis rejoue une mise à jour ratée, une mise à jour réussie, une copie externe et une reprise sur une machine vidée. Il rejoue aussi l'essai du gros site, le passage depuis la version 0.2.0 et l'installation à côté d'un site qui tourne déjà.

## Licence

[Apache 2.0](LICENSE). Les logiciels utilisés sont listés dans [NOTICE](NOTICE). Millions n'est pas lié à Supabase Inc.
