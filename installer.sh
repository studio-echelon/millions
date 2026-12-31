#!/bin/sh
# Installe Millions sur un serveur Ubuntu ou Debian neuf.
#   sudo sh installer.sh --domaine exemple.fr [--cout 17.64] [--site https://www.exemple.fr]
#   sudo sh installer.sh --local            (essai sur une machine, sans HTTPS)
set -eu
REF=self-hosted/v0.8.7 # version officielle de Supabase sur laquelle Millions est posé
CIBLE=/opt/millions
DOMAINE=
COUT=0
SITE=
LOCAL=0
DISCRET=0
STUDIO_OUI=1
JOURNAUX=0
stop() { echo "Erreur : $*" >&2; exit 1; }
while [ $# -gt 0 ]; do
	case "$1" in
		--domaine) DOMAINE=${2:?}; shift 2 ;;
		--cout) COUT=${2:?}; shift 2 ;;
		--site) SITE=${2:?}; shift 2 ;;
		--local) LOCAL=1; shift ;;
		--discret) DISCRET=1; shift ;; # n'affiche pas le mot de passe
		--sans-studio) STUDIO_OUI=0; shift ;; # sans le tableau de bord de Supabase
		--journaux) JOURNAUX=1; shift ;; # journaux de tous les services dans Studio, plus gourmand
		*) stop "option inconnue : $1" ;;
	esac
done
ICI=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || stop "lancez ce script avec sudo"
[ ! -e "$CIBLE" ] || stop "$CIBLE existe déjà. Pour mettre à jour la console : sh outils/mettre-a-jour.sh"
if [ "$LOCAL" = 1 ]; then
	API=http://api.localhost
	CONSOLE=http://console.localhost
	STUDIO=http://studio.localhost
else
	echo "$DOMAINE" | grep -Eq '^([a-z0-9-]+\.)+[a-z]{2,}$' || stop "indiquez --domaine exemple.fr"
	API=https://api.$DOMAINE
	CONSOLE=https://console.$DOMAINE
	STUDIO=https://studio.$DOMAINE
	noms="api.$DOMAINE console.$DOMAINE"
	[ "$STUDIO_OUI" = 0 ] || noms="$noms studio.$DOMAINE"
	for h in $noms; do
		getent hosts "$h" >/dev/null || stop "$h ne mène nulle part. Créez d'abord ce nom chez votre hébergeur de domaine, vers l'adresse de ce serveur."
	done
fi
memoire=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
[ "$memoire" -ge 3500 ] || stop "il faut au moins 4 Go de mémoire (ici : $memoire Mo)"
[ "$JOURNAUX" = 0 ] || [ "$STUDIO_OUI" = 1 ] || stop "les journaux se lisent dans Studio : retirez --sans-studio"
[ "$JOURNAUX" = 0 ] || [ "$memoire" -ge 7000 ] || stop "--journaux demande au moins 8 Go de mémoire"
: "${SITE:=$API}"

echo "1/4 Téléchargement de la version officielle ($REF)"
command -v curl >/dev/null || { apt-get update -qq && apt-get install -qq -y curl ca-certificates; }
cd /opt
script=$(mktemp)
curl -fsSL "https://raw.githubusercontent.com/supabase/supabase/$REF/docker/setup.sh" -o "$script"
sh "$script" -y --ref "$REF" --project-dir millions

echo "2/4 Pose de Millions"
cd "$CIBLE"
mkdir -p millions sites www sauvegardes
cp -r "$ICI/console" "$ICI/serveur" "$ICI/outils" "$ICI/LICENSE" "$ICI/NOTICE" millions/
cp millions/serveur/docker-compose.millions.yml docker-compose.millions.yml
cp millions/serveur/sites/exemple.caddy.txt sites/
chown 1000:1000 sauvegardes
chmod 700 sauvegardes
regle() { # regle NOM valeur : remplace la ligne, ou l'ajoute
	if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >>.env; fi
}
MOT=$(openssl rand -hex 12)
FICHIERS=docker-compose.yml:docker-compose.millions.yml
[ "$JOURNAUX" = 0 ] || FICHIERS=$FICHIERS:docker-compose.logs.yml
regle COMPOSE_FILE "$FICHIERS"
if [ "$STUDIO_OUI" = 1 ]; then
	regle COMPOSE_PROFILES studio
	regle MILLIONS_STUDIO "$STUDIO"
	sed "s|^ADRESSE_STUDIO|$STUDIO|" millions/serveur/sites/studio.caddy >sites/studio.caddy
fi
regle SUPABASE_PUBLIC_URL "$API"
regle API_EXTERNAL_URL "$API/auth/v1"
regle SITE_URL "$SITE"
regle POOLER_TENANT_ID millions
regle FUNCTIONS_MEMORY_LIMIT 1g
regle MILLIONS_API "$API"
regle MILLIONS_CONSOLE "$CONSOLE"
regle MILLIONS_MOT_DE_PASSE "$MOT"
regle MILLIONS_SECRET "$(openssl rand -hex 32)"
regle MILLIONS_MCP_JETON "$(openssl rand -hex 32)"
regle MILLIONS_MCP_ECRITURE 0
regle MILLIONS_COUT_MENSUEL "$COUT"
regle MILLIONS_BUDGET_MENSUEL 30
[ "$LOCAL" = 0 ] || regle MILLIONS_TRANSFERT_SSL disable
chmod 600 .env

echo "3/4 Construction de la console"
docker compose build -q console

echo "4/4 Démarrage"
sh run.sh start

echo
echo "C'est prêt."
echo "  Console      : $CONSOLE"
if [ "$DISCRET" = 1 ]; then echo "  Mot de passe : dans $CIBLE/.env, ligne MILLIONS_MOT_DE_PASSE"; else echo "  Mot de passe : $MOT"; fi
echo "  API          : $API"
[ "$STUDIO_OUI" = 0 ] || echo "  Studio       : $STUDIO (nom et mot de passe : lignes DASHBOARD_ de $CIBLE/.env)"
echo
echo "Reste à faire : les courriels (lignes SMTP_ de $CIBLE/.env) et la copie des sauvegardes ailleurs (millions/outils/copie-externe.sh)."
