---
name: millions
description: Installe Millions (un Supabase complet et sa console) sur le VPS de l'utilisateur par SSH, y branche Claude par MCP, transfère un projet Supabase existant sans rien supprimer, et dépanne une installation. À utiliser dès qu'on dit « installe Millions », « mets Millions sur mon VPS », « branche Millions », « quitte Supabase », « transfère mon Supabase », « Millions est en panne », « mets Millions à jour ».
---

# Millions

Tu installes et entretiens Millions sur le serveur de l'utilisateur. Le code complet du projet est dans `${CLAUDE_PLUGIN_ROOT}`. Parle simplement : une étape à la fois, sans jargon.

## Règles

- **Aucun secret dans la discussion.** Ne demande jamais un mot de passe, une clé ou l'adresse de la base Supabase, et n'affiche jamais `/opt/millions/.env`. L'utilisateur les tape lui-même dans la console ou dans son terminal.
- **Dis ce que tu vas faire sur le serveur et attends son accord** avant l'installation, une mise à jour ou une restauration.
- **Ne supprime rien** : ni sur Supabase, ni sur le serveur. Pas de `docker compose down -v`, pas de `rm` dans `/opt/millions`.
- Ne dis « c'est prêt » qu'après les contrôles de l'étape 4.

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

- SSH refusé : l'utilisateur doit ajouter sa clé lui-même (`ssh-copy-id SERVEUR`), car tu ne tapes pas de mot de passe.
- Il faut Ubuntu ou Debian, 4 Go de mémoire (8 conseillés), 40 Go de disque, les ports 80 et 443 libres. S'ils sont pris, le serveur héberge déjà quelque chose : arrête-toi et explique.
- `/opt/millions` existe déjà : c'est une mise à jour, pas une installation.
- Pour un compte autre que root, ajoute `sudo` devant les commandes du serveur.

Contrôle que `api.DOMAINE`, `console.DOMAINE` et `studio.DOMAINE` mènent à l'adresse du serveur. Sinon, donne les trois lignes à créer chez l'hébergeur du domaine (type A, l'adresse du serveur) et attends.

### 3. Envoyer et installer

```sh
tar -C "${CLAUDE_PLUGIN_ROOT}" --exclude=node_modules --exclude=.git -czf - . | ssh SERVEUR 'mkdir -p /root/millions-source && tar -xzf - -C /root/millions-source'
ssh SERVEUR 'cd /root/millions-source && nohup sh installer.sh --discret --domaine DOMAINE --cout COUT >/root/millions-installation.log 2>&1 &'
```

Cela prend plusieurs minutes. Suis `tail -5 /root/millions-installation.log` de temps en temps, jusqu'à « C'est prêt » ou « Erreur ».

### 4. Contrôler

```sh
ssh SERVEUR 'cd /opt/millions && docker compose ps --format "{{.Service}} {{.State}} {{.Health}}"'
curl -s -o /dev/null -w '%{http_code}\n' https://console.DOMAINE/sante
curl -s -o /dev/null -w '%{http_code}\n' https://api.DOMAINE/auth/v1/health
```

Attendu : tout en marche, `200` pour la console, `401` pour l'API (elle répond et demande une clé). Un certificat absent les premières minutes est normal : réessaie. Sinon, lis `docker compose logs --tail 50 SERVICE`.

### 5. Brancher Claude

Le jeton passe du serveur à Claude sans s'afficher :

```sh
claude mcp add --scope user --transport http millions https://console.DOMAINE/mcp --header "Authorization: Bearer $(ssh SERVEUR 'sed -n s/^MILLIONS_MCP_JETON=//p /opt/millions/.env')"
```

Les outils apparaissent à la prochaine session de Claude Code. L'accès lit toutes les données et ne modifie rien. Au début de chaque discussion sur ce serveur, appelle `bilan` et dis d'abord ce qui est urgent, avec le remède ; avant d'écrire du code ou du SQL, appelle `plan_de_la_base`.

### 6. Donner la main

Donne l'adresse de la console et la commande que l'utilisateur lance lui-même pour voir son mot de passe :

```sh
ssh SERVEUR "grep ^MILLIONS_MOT_DE_PASSE= /opt/millions/.env"
```

Studio, le tableau de bord de Supabase, est sur `https://studio.DOMAINE`. Ses accès sont dans le même fichier, lignes `DASHBOARD_`, à lire de la même façon.

Dis aussi ce qui reste : les alertes hors de la console (`MILLIONS_ALERTE_URL` du `.env`, webhook Discord, Slack ou ntfy : la personne colle l'adresse elle-même), les courriels (lignes `SMTP_` du `.env`, sinon pas de mot de passe oublié) et la copie des sauvegardes ailleurs (`millions/outils/copie-externe.sh`).

## Garder Supabase et Millions en doublon

C'est la meilleure façon de commencer : les sites restent sur Supabase, Millions suit et prouve qu'il a la même chose. Ça se lance dans la console, page **Transfert**, « En doublon », parce que l'accès à Supabase se tape là. Explique :
- Supabase est seulement lu, et seulement les lignes changées, pour ne pas user son trafic ;
- une ligne effacée là-bas reste ici et se voit dans « En plus ici », sauf avec « Effacer aussi ici » ;
- **avant de basculer un site** : rattraper (`rattraper_doublon`), vérifier avec `etat_du_doublon` que c'est pareil, puis arrêter le doublon. Sinon Supabase écrase ce que le site écrit dans Millions ;
- un type de colonne ou une règle changés là-bas ne suivent pas. Les ajouts de tables et de colonnes suivent.

## Transférer un projet Supabase

Le transfert se lance dans la console, page **Transfert**, parce qu'il demande le mot de passe de la base. Envoie l'utilisateur là-bas et explique :
- Supabase est seulement lu. Ici, on ajoute et on met à jour, on ne supprime rien. Une sauvegarde part avant ;
- si une ligne de même clé existe des deux côtés, celle de Supabase gagne, sauf s'il coche « Garder ma version ». **À cocher dès que ses sites écrivent dans Millions**, sinon de vieilles données remplacent les nouvelles ;
- on peut relancer autant de fois qu'on veut.

Suis l'avancement avec l'outil MCP `etat_du_transfert`, puis lis le bilan avec lui : toute table avec des lignes absentes ou une note mérite une explication.

Ne suivent pas, à refaire ensemble : les Edge Functions (dans `/opt/millions/volumes/functions`), la connexion par Google, GitHub, etc., les tâches planifiées, les secrets du Vault, et les règles modifiées sur une table déjà copiée.

Bascule d'un site, quand le bilan est bon : change l'adresse et la clé publique (page Branchement), teste une inscription, une lecture, une écriture et un fichier, puis passe au site suivant. Les personnes connectées devront se reconnecter une fois. Conseille de garder l'ancien projet Supabase quelques semaines.

## Mettre à jour

Renvoie le code comme à l'étape 3, puis `ssh SERVEUR 'sh /root/millions-source/outils/mettre-a-jour.sh'`. Demande une sauvegarde avant.

## Dépanner

Commence par `etat_du_serveur` (MCP), sinon `docker compose ps`. Lis les journaux du service en cause avant de redémarrer : `sh run.sh logs SERVICE`, puis `sh run.sh restart SERVICE`, depuis `/opt/millions`.

## Paiements et messages en nombre

Lis « Le guichet » dans le README. L'utilisateur met lui-même ses clés Stripe dans `/opt/millions/.env` : ne les demande pas et ne les affiche pas. Commence avec les clés de test de Stripe, fais un achat d'essai, puis vérifie `paiements` et `abonnements` avec `lire_sql`. Passe aux vraies clés seulement quand il le dit.
