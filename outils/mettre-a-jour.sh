#!/bin/sh
# Met à jour la console après un « git pull » dans le dossier du projet :
#   sudo sh outils/mettre-a-jour.sh
set -eu
ICI=$(cd "$(dirname "$0")/.." && pwd)
cd /opt/hosta
[ -f docker-compose.hosta.yml ] || { echo "Hosta n'est pas installé dans /opt/hosta" >&2; exit 1; }
cp -r "$ICI/console" "$ICI/serveur" "$ICI/outils" "$ICI/LICENSE" "$ICI/NOTICE" hosta/
cp hosta/serveur/docker-compose.hosta.yml .
# Réglages apparus depuis votre installation
grep -q "^HOSTA_MCP_JETON=" .env || echo "HOSTA_MCP_JETON=$(openssl rand -hex 32)" >>.env
docker compose build -q console
sh run.sh start
