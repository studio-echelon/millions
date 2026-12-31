#!/bin/sh
# Remet la base dans l'état d'une sauvegarde. À lancer depuis /opt/millions :
#   sh millions/outils/restaurer.sh sauvegardes/base-20261231-030000.dump
set -eu
[ -f docker-compose.millions.yml ] || { echo "Lancez ce script depuis /opt/millions" >&2; exit 1; }
F=${1:?indiquez le fichier de sauvegarde}
[ -f "$F" ] || { echo "Fichier introuvable : $F" >&2; exit 1; }
if [ "${2:-}" != --oui ]; then
	printf 'La base actuelle sera remplacée par %s. Écrivez oui pour continuer : ' "$F"
	read -r r
	[ "$r" = oui ] || exit 1
fi
SERVICES="auth rest realtime storage functions supavisor console guichet sauvegarde"
exec 3<"$F" # gardé ouvert, même si la rotation l'efface entre-temps
echo "Copie de l'état actuel, par sécurité"
docker compose exec -T sauvegarde sh /sauvegarde.sh une </dev/null
trap 'docker compose start $SERVICES >/dev/null 2>&1 || true' EXIT
echo "Arrêt des services"
docker compose stop $SERVICES
echo "Remise en place"
if docker compose exec -T db pg_restore -U supabase_admin -d postgres --clean --if-exists <&3 2>restauration.log; then
	echo "Terminé sans erreur"
else
	echo "Terminé avec $(grep -c '^pg_restore: error' restauration.log || true) remarque(s), à lire dans restauration.log"
fi
