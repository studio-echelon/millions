#!/bin/sh
# Installe Millions sur un serveur Ubuntu ou Debian. S'il y est déjà, le met à jour.
#   sudo sh installer.sh --domaine exemple.fr [--cout 17.64] [--site https://www.exemple.fr]
#   sudo sh installer.sh                          mise à jour, vos réglages et vos données restent
#   sudo sh installer.sh --reprendre DOSSIER      serveur perdu : tout repart d'une copie externe
#   sudo sh installer.sh --local                  essai sur une machine, sans HTTPS
# Coupé en route ? Relancez la même commande, il reprend où il en était.
set -eu
REF=self-hosted/v0.8.7 # version officielle de Supabase sur laquelle Millions est posé
CIBLE=/opt/millions
SUPA=$CIBLE/supabase
DOMAINE='' COUT='' SITE='' LOCAL=0 DISCRET=0 STUDIO_OUI=1 JOURNAUX=0 REPRENDRE=''
stop() { trap - EXIT; echo "Erreur : $*" >&2; exit 1; }
trap 'c=$?; [ $c = 0 ] || echo "Erreur : arrêté en route (code $c). Relancez la même commande, elle reprendra." >&2' EXIT
while [ $# -gt 0 ]; do
	case "$1" in
		--domaine) DOMAINE=${2:?}; shift 2 ;;
		--cout) COUT=$(echo "${2:?}" | tr , .); shift 2 ;;
		--site) SITE=${2:?}; shift 2 ;;
		--reprendre) REPRENDRE=${2:?}; shift 2 ;;
		--local) LOCAL=1; shift ;;
		--discret) DISCRET=1; shift ;; # n'affiche pas le mot de passe
		--sans-studio) STUDIO_OUI=0; shift ;; # sans le tableau de bord de Supabase
		--journaux) JOURNAUX=1; shift ;; # journaux de tous les services dans Studio, plus gourmand
		*) stop "option inconnue : $1" ;;
	esac
done
ICI=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || stop "lancez ce script avec sudo"
DEJA=0
[ ! -f "$CIBLE/.installe" ] || DEJA=1

regle() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >>.env; fi; }
manque() { grep -q "^$1=" .env || echo "$1=$2" >>.env; } # n'écrit que si la ligne n'existe pas
valeur() { sed -n "s/^$1=//p" .env | head -n 1 | tr -d "\r\"'"; }

if [ "$DEJA" = 0 ]; then
	# --- Vérifier avant de toucher à quoi que ce soit ---
	[ ! -e "$CIBLE" ] || [ -d "$SUPA" ] || [ -z "$(ls -A "$CIBLE")" ] || stop "$CIBLE existe déjà et contient autre chose que Millions"
	SCHEMA=https
	[ "$LOCAL" = 0 ] || { DOMAINE=localhost SCHEMA=http; }
	if [ -n "$REPRENDRE" ]; then
		REPRENDRE=$(cd "$REPRENDRE" 2>/dev/null && pwd) || stop "ce dossier de copie n'existe pas"
		[ -f "$REPRENDRE/supabase/.env" ] && ls "$REPRENDRE"/sauvegardes/base-*.dump >/dev/null 2>&1 || stop "ce dossier n'est pas une copie de Millions : il doit contenir supabase/.env et sauvegardes/"
	fi
	if [ -z "$REPRENDRE$DOMAINE" ] && ! grep -qs '^MILLIONS_API=' "$SUPA/.env"; then stop "indiquez --domaine exemple.fr"; fi
	if [ -n "$DOMAINE" ] && [ "$LOCAL" = 0 ]; then
		echo "$DOMAINE" | grep -Eq '^([a-z0-9-]+\.)+[a-z]{2,}$' || stop "ce nom de domaine n'est pas bon : $DOMAINE"
		noms="api.$DOMAINE console.$DOMAINE"
		[ "$STUDIO_OUI" = 0 ] || noms="$noms studio.$DOMAINE"
		for h in $noms; do
			getent hosts "$h" >/dev/null || stop "$h ne mène nulle part. Créez d'abord ce nom chez votre hébergeur de domaine, vers l'adresse de ce serveur."
		done
	fi
	[ -z "$COUT" ] || echo "$COUT" | grep -Eq '^[0-9]+(\.[0-9]+)?$' || stop "--cout attend un nombre, par exemple 17.64"
	[ -z "$SITE" ] || echo "$SITE" | grep -Eq '^https?://[A-Za-z0-9./:_-]+$' || stop "--site attend une adresse, par exemple https://www.exemple.fr"
	memoire=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
	[ "$memoire" -ge 3500 ] || stop "il faut au moins 4 Go de mémoire (ici : $memoire Mo)"
	[ "$JOURNAUX" = 0 ] || [ "$STUDIO_OUI" = 1 ] || stop "les journaux se lisent dans Studio : retirez --sans-studio"
	[ "$JOURNAUX" = 0 ] || [ "$memoire" -ge 7000 ] || stop "--journaux demande au moins 8 Go de mémoire"
	if ! docker inspect millions-caddy >/dev/null 2>&1; then
		pris=$(ss -ltnp 2>/dev/null | grep -E '[:.](80|443) ' || true)
		qui=$(echo "$pris" | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | sort -u | paste -sd ' ' -)
		[ -z "$pris" ] || stop "le port 80 ou 443 est déjà pris sur ce serveur, par : ${qui:-un logiciel que le système ne nomme pas}. Millions en a besoin pour vos sites. Si ce logiciel ne vous sert pas, arrêtez-le, puis relancez la même commande. Sinon, prenez un autre serveur. Rien n'a été touché."
	fi

	echo "1/4 Téléchargement de la version officielle ($REF), plusieurs minutes"
	if [ ! -f "$SUPA/.supabase-version" ]; then
		[ -z "$(ls -A "$SUPA/volumes/db/data" 2>/dev/null)" ] || stop "$SUPA contient déjà une base. Rien n'a été touché."
		rm -rf "$SUPA" # un téléchargement coupé, sans rien à vous dedans
		mkdir -p "$CIBLE"
		chmod 700 "$CIBLE"
		command -v curl >/dev/null || { apt-get update -qq && apt-get install -qq -y curl ca-certificates; }
		script=$(mktemp)
		sortie=$(mktemp) # lisible par root seul : le script officiel y écrit toutes les clés. Effacé juste après.
		curl -fsSL "https://raw.githubusercontent.com/supabase/supabase/$REF/docker/setup.sh" -o "$script"
		fini=1
		(cd "$CIBLE" && sh "$script" -y --ref "$REF" --project-dir supabase) >"$sortie" 2>&1 || fini=0
		[ "$fini" = 1 ] || grep -E '^(ERROR|WARNING|E:|curl:)' "$sortie" | tail -n 5 >&2 || true
		rm -f "$sortie" "$script"
		[ "$fini" = 1 ] && [ -f "$SUPA/.supabase-version" ] || stop "le téléchargement a raté. Vérifiez la connexion du serveur, puis relancez."
	fi
	# rsync, cron et attr servent à la copie externe
	DEBIAN_FRONTEND=noninteractive apt-get install -qq -y rsync cron attr >/dev/null
	compose=$(docker compose version --short | tr -d v)
	[ "$(printf '%s\n2.24.4\n' "$compose" | sort -V | head -n 1)" = 2.24.4 ] || stop "Docker Compose $compose est trop ancien : il faut la version 2.24.4 ou plus"
fi

echo "2/4 Pose de Millions"
cd "$CIBLE"
mkdir -p sites www sauvegardes journaux
chown 1000:1000 sauvegardes
chmod 700 "$CIBLE" sauvegardes journaux
if [ "$DEJA" = 1 ]; then
	! grep -qsvE '^(ok|erreur)' sauvegardes/.transfert-etat || stop "un transfert depuis Supabase est en cours : attendez qu'il finisse, puis relancez"
	echo "  Sauvegarde avant la mise à jour"
	sh code/outils/millions sauvegarder
fi
if [ "$DEJA" = 0 ] && [ -n "$REPRENDRE" ] && [ ! -f .repris ]; then
	# Les anciennes clés reviennent : vos sites et vos comptes ne voient pas la différence.
	for d in supabase sites www; do [ ! -d "$REPRENDRE/$d" ] || cp -a "$REPRENDRE/$d/." "$d/"; done
	dump=$(ls -1t "$REPRENDRE"/sauvegardes/base-*.dump | head -n 1)
	nom=base-$(date -r "$dump" +%Y%m%d-%H%M%S).dump
	cp -p "$dump" "sauvegardes/$nom"
	# La base neuve est vide : pas question de la sauvegarder avant le retour de la vraie.
	echo $(($(date +%s) + 86400)) >sauvegardes/.prochaine
	chown -R root:root supabase/.env supabase/volumes/storage supabase/volumes/functions sites www
	chown 1000:1000 sauvegardes/base-*.dump
	[ ! -s supabase/fichiers.attributs ] || (cd supabase && setfattr -h --restore=fichiers.attributs)
	sed '/^MILLIONS_COPIE/d' "$REPRENDRE/supabase/.env" >supabase/.env
	echo "$nom" >.repris
fi
# Le code arrive d'un bloc. L'ancien reste à côté jusqu'à ce que le nouveau réponde.
rm -rf code.neuf
mkdir code.neuf
cp -r "$ICI/console" "$ICI/serveur" "$ICI/outils" "$ICI/README.md" "$ICI/LICENSE" "$ICI/NOTICE" code.neuf/
rm -rf code.neuf/console/node_modules
sed -n 's/^ *"version": "\(.*\)".*/\1/p' "$ICI/.claude-plugin/plugin.json" >code.neuf/VERSION
chown -R root:root code.neuf
chmod -R u=rwX,go=rX code.neuf
chmod 755 code.neuf/outils/millions
rm -rf code.avant
[ ! -d code ] || mv code code.avant
mv code.neuf code
cp code/serveur/CLAUDE.md CLAUDE.md
cp code/serveur/sites/exemple.caddy.txt sites/
ln -sf "$CIBLE/code/outils/millions" /usr/local/bin/millions

cd "$SUPA"
install -d -m 700 backups # le script de mise à jour officiel y range une copie du .env
chmod 600 .env
[ -z "$(tail -c 1 .env)" ] || echo >>.env
if [ "$DEJA" = 0 ]; then
	# Lignes que la version officielle attend et qu'un ancien .env n'a pas
	grep -E '^[A-Z][A-Z0-9_]*=' .env.example | while IFS= read -r l; do grep -q "^${l%%=*}=" .env || echo "$l" >>.env; done
	if [ -n "$DOMAINE" ]; then
		API=$SCHEMA://api.$DOMAINE
		regle SUPABASE_PUBLIC_URL "$API"
		regle API_EXTERNAL_URL "$API/auth/v1"
		regle SITE_URL "${SITE:-$API}"
		regle MILLIONS_API "$API"
		regle MILLIONS_CONSOLE "$SCHEMA://console.$DOMAINE"
	fi
	if [ -z "$REPRENDRE" ]; then
		FICHIERS=docker-compose.yml:../code/serveur/docker-compose.millions.yml
		[ "$JOURNAUX" = 0 ] || FICHIERS=$FICHIERS:docker-compose.logs.yml:../code/serveur/docker-compose.journaux.yml
		regle COMPOSE_FILE "$FICHIERS"
		[ "$STUDIO_OUI" = 0 ] || regle COMPOSE_PROFILES studio
		regle POOLER_TENANT_ID millions
		regle FUNCTIONS_MEMORY_LIMIT 1g
		[ "$LOCAL" = 0 ] || regle MILLIONS_TRANSFERT_SSL disable
	fi
	if [ "$(valeur COMPOSE_PROFILES)" = studio ]; then
		[ -z "$DOMAINE" ] || regle MILLIONS_STUDIO "$SCHEMA://studio.$DOMAINE"
		sed "s|^ADRESSE_STUDIO|$(valeur MILLIONS_STUDIO)|" ../code/serveur/sites/studio.caddy >../sites/studio.caddy
	fi
	[ -z "$COUT" ] || regle MILLIONS_COUT_MENSUEL "$COUT"
fi
manque MILLIONS_MOT_DE_PASSE "$(openssl rand -hex 12)"
manque MILLIONS_SECRET "$(openssl rand -hex 32)"
manque MILLIONS_MCP_JETON "$(openssl rand -hex 32)"
manque MILLIONS_MCP_ECRITURE 0
manque MILLIONS_COUT_MENSUEL 0
manque MILLIONS_BUDGET_MENSUEL 30
# Les sauvegardes se font avec la même version de PostgreSQL que la base.
regle MILLIONS_IMAGE_BASE "$(sed -n 's/^ *image: *\(supabase\/postgres:[^ ]*\).*/\1/p' docker-compose.yml | head -n 1)"

if [ "$DEJA" = 1 ]; then
	revenir() {
		c=$?
		trap - EXIT
		[ $c != 0 ] || exit 0
		echo "La nouvelle version ne démarre pas. Je remets l'ancienne." >&2
		cd "$CIBLE"
		rm -rf code
		mv code.avant code
		cp code/serveur/CLAUDE.md CLAUDE.md
		cd "$SUPA"
		docker compose build -q console && docker compose up -d --wait --wait-timeout 300 --force-recreate --no-deps console guichet sauvegarde caddy && echo "L'ancienne version est revenue, rien n'est perdu." >&2
		exit $c
	}
	trap revenir EXIT
fi

echo "3/4 Construction de la console"
docker compose build -q console

echo "4/4 Démarrage"
if [ "$DEJA" = 1 ]; then
	docker compose up -d --wait --wait-timeout 600 --remove-orphans
	# Docker ne voit pas qu'un fichier branché a changé : ces quatre-là sont refaits.
	docker compose up -d --wait --wait-timeout 300 --force-recreate --no-deps console guichet sauvegarde caddy
	trap - EXIT
	rm -rf "$CIBLE/code.avant"
	echo
	echo "Millions $(cat "$CIBLE/code/VERSION") est en place."
	exit 0
fi
docker compose up -d --wait --wait-timeout 900 --remove-orphans
if [ -f "$CIBLE/.repris" ]; then
	echo "  Retour de la base depuis la copie"
	if [ -s coffre.cle ]; then # la clé du Vault : sans elle, ses secrets seraient illisibles
		docker compose exec -T db sh -c 'cat >/etc/postgresql-custom/pgsodium_root.key' <coffre.cle
		docker compose restart db
		docker compose up -d --wait --wait-timeout 300
	fi
	[ ! -s roles.sql ] || docker compose exec -T db psql -Xq -U supabase_admin -d postgres <roles.sql >/dev/null 2>&1 || true
	sh "$CIBLE/code/outils/restaurer.sh" "$(cat "$CIBLE/.repris")" --oui --sans-copie # celle-là et pas « la dernière »
	rm -f "$CIBLE/.repris" coffre.cle roles.sql fichiers.attributs
fi
docker compose exec -T sauvegarde sh /sauvegarde.sh une </dev/null >/dev/null || echo "La première sauvegarde a raté, elle sera retentée. Pour voir pourquoi : millions" >&2
touch "$CIBLE/.installe"
trap - EXIT

echo
echo "C'est prêt."
echo "  Console : $(valeur MILLIONS_CONSOLE)"
echo "  API     : $(valeur MILLIONS_API)"
[ "$(valeur COMPOSE_PROFILES)" != studio ] || echo "  Studio  : $(valeur MILLIONS_STUDIO)"
if [ "$DISCRET" = 1 ]; then echo "  Mot de passe : tapez « millions mot-de-passe » sur le serveur"; else echo "  Mot de passe de la console : $(valeur MILLIONS_MOT_DE_PASSE)"; fi
echo
echo "Une seule commande à retenir sur ce serveur : millions"
echo "Reste à faire : les courriels et les alertes (millions reglages), et une copie ailleurs (millions copie)."
