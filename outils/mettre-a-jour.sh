#!/bin/sh
# Met à jour la console après un « git pull » dans le dossier du projet :
#   sudo sh outils/mettre-a-jour.sh
set -eu
ICI=$(cd "$(dirname "$0")/.." && pwd)
cd /opt/millions
[ -f docker-compose.millions.yml ] || { echo "Millions n'est pas installé dans /opt/millions" >&2; exit 1; }
cp -r "$ICI/console" "$ICI/serveur" "$ICI/outils" "$ICI/LICENSE" "$ICI/NOTICE" millions/
cp millions/serveur/docker-compose.millions.yml .
# Réglages apparus depuis votre installation
grep -q "^MILLIONS_MCP_JETON=" .env || echo "MILLIONS_MCP_JETON=$(openssl rand -hex 32)" >>.env
docker compose build -q console
sh run.sh start
