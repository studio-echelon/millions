---
name: millions
description: Installe Millions (un Supabase complet et sa console) sur le VPS de l'utilisateur par SSH, y branche Claude par MCP, transfère un projet Supabase existant sans rien supprimer, et dépanne une installation. À utiliser dès qu'on dit « installe Millions », « mets Millions sur mon VPS », « branche Millions », « quitte Supabase », « transfère mon Supabase », « Millions est en panne », « mets Millions à jour ».
---

# Millions

Tu installes et entretiens Millions sur le serveur de l'utilisateur. Le code complet du projet est dans `${CLAUDE_PLUGIN_ROOT}`. Parle simplement : une étape à la fois, sans jargon.

## Règles

- **Aucun secret dans la discussion.** Ne demande jamais un mot de passe, une clé ou l'adresse de la base Supabase, et n'affiche jamais `/opt/millions/supabase/.env` ni `millions jeton`. L'utilisateur les tape lui-même dans la console ou dans son terminal.
- **Dis ce que tu vas faire sur le serveur et attends son accord** avant l'installation, une mise à jour ou une restauration.
- **Ne supprime rien** : ni sur Supabase, ni sur le serveur. Pas de `docker compose down -v`, pas de `rm` dans `/opt/millions`.
- Ne dis « c'est prêt » qu'après les contrôles de l'étape 4.
- Sur le serveur, tout passe par une commande : `millions`. Seule, elle donne l'état et le remède de ce qui cloche ; `millions aide` donne le reste. Le rangement et les règles sont dans `/opt/millions/CLAUDE.md` : lis-le en arrivant.

## Installer

### 1. Ce qu'il faut savoir

Demande seulement ce qui manque :
- l'accès SSH, par exemple `root@203.0.113.10` ;
- le nom de domaine. Sans domaine, pour un essai, propose `203-0-113-10.sslip.io` (l'adresse du serveur avec des tirets) : ce service gratuit fait mener ce nom au serveur. Pour de vrais sites, il faut un vrai domaine ;
- s'il n'a pas de serveur et veut payer 0 € : la partie « À 0 € par mois » du README. Il crée lui-même son compte. Dis-lui les limites ;
- ce que coûte le serveur par mois, pour l'afficher dans la console (facultatif).

### 2. Vérifier le serveur, sans rien changer

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 SERVEUR 'id -u; . /etc/os-release; echo "$PRETTY_NAME"; nproc; free -m | sed -n 2p; df -h / | tail -1; ls -A /opt; ss -ltn | grep -E ":(80|443) " || echo "ports libres"'
```

- SSH refusé : l'utilisateur doit ajouter sa clé lui-même, car tu ne tapes pas de mot de passe. Sur Mac et Linux : `ssh-copy-id SERVEUR`. Sous Windows, dans PowerShell : `type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh SERVEUR "mkdir -p .ssh; cat >> .ssh/authorized_keys"`. Pas encore de clé : `ssh-keygen -t ed25519` d'abord.
- Il faut Ubuntu ou Debian, 4 Go de mémoire (8 conseillés), 40 Go de disque. Si les ports 80 et 443 sont pris, le serveur héberge déjà quelque chose : voir « À côté d'un site » plus bas avant d'installer.
- `/opt/millions` existe déjà : c'est une mise à jour, pas une installation.
- `id -u` ne répond pas 0 (compte `ubuntu`, par exemple) : vérifie `ssh SERVEUR 'sudo -n true && echo ok'`. Les commandes ci-dessous passent par `sudo` et marchent alors pour les deux. S'il demande un mot de passe, l'utilisateur lance lui-même la commande d'installation dans son terminal.

Contrôle que `api.DOMAINE`, `console.DOMAINE` et `studio.DOMAINE` mènent à l'adresse du serveur. Sinon, donne les trois lignes à créer chez l'hébergeur du domaine (type A, l'adresse du serveur) et attends.

### 3. Envoyer et installer

```sh
tar -C "${CLAUDE_PLUGIN_ROOT}" --exclude=node_modules --exclude=.git -czf - . | ssh SERVEUR 'sudo sh -c "rm -rf /root/millions-envoi && mkdir -p /root/millions-envoi && tar -xzf - -C /root/millions-envoi"'
ssh SERVEUR 'sudo sh -c "cd /root/millions-envoi && nohup sh installer.sh --discret --domaine DOMAINE --cout COUT >/root/millions-installation.log 2>&1 </dev/null &"'
```

`/root/millions-envoi` ne contient que cette copie du code, on peut le remplacer. Sans coût connu, retire `--cout COUT`.

L'installation prend plusieurs minutes et continue même si ta connexion coupe. Regarde de temps en temps `ssh SERVEUR 'sudo tail -n 5 /root/millions-installation.log'`, jusqu'à « C'est prêt » ou « Erreur ». Après une erreur, règle ce qu'elle dit et relance la même commande : elle reprend où elle en était.

#### À côté d'un site

Le site en place passe avant tout : ne l'arrête pas, ne change pas ses fichiers sans accord.

1. Regarde ce qui tient les ports : `ssh SERVEUR 'sudo ss -ltnp | grep -E ":(80|443) "; docker ps --format "{{.Names}} {{.Ports}}" 2>/dev/null'`. Il faut 3,5 Go de mémoire libre.
2. Demande si une sauvegarde du serveur existe. Sinon, propose d'en faire une chez l'hébergeur d'abord.
3. Ajoute `--a-cote` à la commande d'installation. Si `api.`, `console.` ou `studio.DOMAINE` servent déjà, prends `--domaine data.DOMAINE`.
4. L'installation finit en donnant la dernière étape : envoyer ces noms vers Millions. Pour nginx, le fichier est prêt dans `/opt/millions/reglages/facade.conf`. Montre à l'utilisateur ce que tu vas ajouter, attends son accord, puis ajoute un fichier à part, jamais dans ceux de son site, et vérifie avec `nginx -t` avant de recharger. HTTPS : `certbot --nginx`, avec la commande affichée.
5. Vérifie que son site répond toujours comme avant.

### 4. Contrôler

```sh
ssh SERVEUR 'sudo millions'
curl -s -o /dev/null -w '%{http_code}\n' https://console.DOMAINE/sante
curl -s -o /dev/null -w '%{http_code}\n' https://api.DOMAINE/auth/v1/health
```

Attendu : « Tout va bien. », `200` pour la console, `401` pour l'API (elle répond et demande une clé). Un certificat absent les premières minutes est normal : réessaie. Sinon, suis le remède que `millions` donne, et lis `millions journaux SERVICE`.

### 5. Brancher Claude

Le jeton passe du serveur à Claude sans s'afficher :

```sh
claude mcp add --scope user --transport http millions https://console.DOMAINE/mcp --header "Authorization: Bearer $(ssh SERVEUR 'sudo millions jeton')"
```

Les outils apparaissent à la prochaine session de Claude Code. L'accès lit les tables et la liste des comptes, jamais un mot de passe ni un jeton, et ne modifie rien au départ. Propose à l'utilisateur de te laisser faire le travail : console, page **Réglages**, « Il fait tout ». Tu crées alors les tables, mets les fonctions en ligne et règles le serveur avec les outils MCP, sans SSH. Au début de chaque discussion sur ce serveur, appelle `bilan` et dis d'abord ce qui est urgent, avec le remède ; avant d'écrire du code ou du SQL, appelle `plan_de_la_base`.

### 6. Donner la main

Donne l'adresse de la console et la commande que l'utilisateur lance lui-même pour voir son mot de passe :

```sh
ssh -t SERVEUR sudo millions mot-de-passe
```

Elle donne aussi les accès à Studio, le tableau de bord de Supabase, sur `https://studio.DOMAINE`. Elle refuse de répondre à un programme : ne la lance pas toi-même.

Dis aussi ce qui reste. Dans la console, page **Réglages**, la personne met elle-même :
- les courriels, sinon ni confirmation d'inscription ni mot de passe oublié ;
- les alertes (webhook Discord, Slack ou ntfy) ;
- la connexion avec Google, GitHub et les autres, par SMS ou par le compte d'une entreprise, si ses sites s'en servent.

Et sur le serveur, la copie ailleurs : `millions copie utilisateur@serveur 23`. Sans elle, perdre le serveur, c'est tout perdre. Si l'arrêt du site coûte cher, propose plutôt un second serveur, prêt à prendre la suite (plus bas).

Pour claude.ai sur le web ou le téléphone : Paramètres, Connecteurs, connecteur personnalisé, adresse `https://console.DOMAINE/mcp`. La personne dit oui elle-même dans sa console.

## Relier un site

`brancher_un_site` donne l'adresse, la clé publique et le code. Dans le projet du site, cherche `createClient` et `supabase.co`, change l'adresse et la clé dans ses variables, enregistre les types de `types_typescript`, puis vérifie une lecture et une inscription. Avec « Il fait tout », fais ce qui manque toi-même : `modeles_prets` d'abord, sinon `essayer_sql` puis `appliquer_migration`, et chaque table a sa protection par ligne et ses règles. Règle aussi `SITE_URL` et `ADDITIONAL_REDIRECT_URLS` avec `changer_reglages`.

## Garder Supabase et Millions en doublon

C'est la meilleure façon de commencer : les sites restent sur Supabase, Millions suit et prouve qu'il a la même chose. Ça se lance dans la console, page **Transfert**, « En doublon », parce que l'accès à Supabase se tape là. Explique :
- Supabase est seulement lu, et seulement les lignes changées, pour ne pas user son trafic ;
- une ligne effacée là-bas reste ici et se voit dans « En plus ici », sauf avec « Effacer aussi ici » ;
- **avant de basculer un site** : rattraper (`rattraper_doublon`), vérifier avec `etat_du_doublon` que c'est pareil, puis arrêter le doublon. Sinon Supabase écrase ce que le site écrit dans Millions ;
- les ajouts suivent (tables, colonnes, index, règles). Un type de colonne, une fonction ou une règle **modifiés** là-bas ne suivent pas ; la page les liste dans « À regarder ».

## Transférer un projet Supabase

Le transfert se lance dans la console, page **Transfert**, parce qu'il demande le mot de passe de la base. Envoie l'utilisateur là-bas et explique :
- Supabase est seulement lu. Ici, on ajoute et on met à jour, on ne supprime rien. Une sauvegarde part avant ;
- si une ligne de même clé existe des deux côtés, celle de Supabase gagne, sauf s'il coche « Garder ma version ». **À cocher dès que ses sites écrivent dans Millions**, sinon de vieilles données remplacent les nouvelles ;
- on peut relancer autant de fois qu'on veut.

Suis l'avancement avec l'outil MCP `etat_du_transfert`, puis lis le bilan avec lui : toute table avec des lignes absentes ou une note mérite une explication.

Ne suivent pas, à refaire ensemble : les Edge Functions (reprends leur code dans le projet du site et mets-les en ligne avec `poser_fonction` ; leurs clés, la personne les ajoute page Réglages), la connexion par Google, GitHub, etc. (page Réglages), les tâches planifiées, les secrets du Vault, et les fonctions ou règles modifiées après un premier transfert.

Bascule d'un site, quand le bilan est bon : change l'adresse et la clé publique (page Branchement), teste une inscription, une lecture, une écriture et un fichier, puis passe au site suivant. Les personnes connectées devront se reconnecter une fois. Conseille de garder l'ancien projet Supabase quelques semaines.

## Mettre à jour

1. Le plugin d'abord, sur l'ordinateur : `claude plugin marketplace update millions`, puis `claude plugin update millions@millions`, et une nouvelle session.
2. Renvoie le code comme à l'étape 3, puis, avec son accord : `ssh SERVEUR 'sudo sh -c "nohup sh /root/millions-envoi/installer.sh >/root/millions-installation.log 2>&1 </dev/null &"'`. Sans option, l'installeur voit que Millions est là et le met à jour : sauvegarde d'abord, réglages et données gardés, retour à l'ancienne version si la nouvelle ne démarre pas.
3. Les logiciels de Supabase se mettent à jour à part, avec leur script officiel : `millions mettre-a-jour supabase`. Plus long, à faire à une heure creuse.

Contrôle comme à l'étape 4.

## Essayer un changement avant de le faire

Pour un changement risqué, fais-le d'abord dans une copie d'essai : `creer_projet` avec `copie_de`, tes migrations là-bas, puis `changements_de_la_copie` et, avec l'accord de la personne, `publier_la_copie`. Il faut 2,5 Go de mémoire libre. Sans MCP : `millions projet creer NOM --copie-de principal`, puis `millions projet publier NOM`.

## Revenir en arrière

Une table effacée, des données abîmées : trouve l'heure d'avant la bêtise, dis ce qui a été écrit depuis et sera mis de côté, attends l'accord, puis `revenir_a_la_minute`, ou `millions revenir '2027-01-31 14:31'`. Fais vérifier les sites, puis la personne choisit : reprendre la base d'avant, ou l'effacer.

## Un second serveur, prêt à prendre la suite

Il faut un second serveur Ubuntu ou Debian neuf, et que le premier y entre en SSH. Sur le premier, `sudo millions secours root@SECOND` dit quoi taper la première fois, puis installe tout là-bas. Contrôle avec `sudo millions` sur les deux. Conseille de régler la durée de vie (TTL) des noms de domaine à 5 minutes.

Premier serveur perdu : vérifie qu'il ne répond vraiment plus, préviens que les dernières secondes peuvent manquer, attends l'accord, puis sur le second `sudo millions secours prendre --oui`. Fais ensuite mener les noms de domaine à son adresse. Ne rallume jamais l'ancien pour servir.

## Serveur perdu, sans second

Sur un serveur neuf, ramène le dossier `millions/` de la copie externe, envoie le code comme à l'étape 3, puis lance `installer.sh --reprendre DOSSIER`. Réglages, clés, base, fichiers et sites reviennent. Fais ensuite mener les noms de domaine à la nouvelle adresse.

## Dépanner

Commence par `ssh SERVEUR 'sudo millions'` : chaque souci vient avec son remède. Lis les journaux du service en cause avant de redémarrer : `millions journaux SERVICE`, puis `millions redemarrer SERVICE`. Le tableau « Quand ça va mal » de `/opt/millions/CLAUDE.md` couvre le reste. Revenir à une sauvegarde remplace la base entière : `millions sauvegardes`, puis `millions restaurer FICHIER`, seulement avec son accord.

## Paiements et messages en nombre

Lis « Le guichet » dans le README. L'utilisateur met lui-même ses clés Stripe avec `millions reglages` : ne les demande pas et ne les affiche pas. Commence avec les clés de test de Stripe, fais un achat d'essai, puis vérifie `paiements` et `abonnements` avec `lire_sql`. Passe aux vraies clés seulement quand il le dit.
