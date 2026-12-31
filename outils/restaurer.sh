#!/bin/sh
# millions restaurer FICHIER : remet la base dans l'état d'une sauvegarde.
# Tout ou rien : si quoi que ce soit rate, la base reste comme elle était.
#   --oui          ne demande pas de confirmation
#   --sans-copie   ne garde pas d'abord l'état actuel (base abîmée ou disque plein)
#   --de-force     continue malgré les erreurs. En dernier recours : la base peut finir incomplète.
set -eu
. "${MILLIONS_RACINE:-/opt/millions}/code/outils/commun.sh"
F='' OUI=0 COPIE=1 FORCE=0
for a in "$@"; do
	case "$a" in
		--oui) OUI=1 ;;
		--sans-copie) COPIE=0 ;;
		--de-force) FORCE=1 ;;
		-*) stop "option inconnue : $a" ;;
		*) F=$a ;;
	esac
done
[ "$F" != derniere ] || F=$(ls -1t "$R"/sauvegardes/base-*.dump 2>/dev/null | head -n 1)
[ -n "$F" ] || stop "indiquez une sauvegarde. La liste : millions sauvegardes"
[ -f "$F" ] || F=$R/sauvegardes/$(basename "$F")
[ -f "$F" ] || stop "sauvegarde introuvable : $F"
if [ "$OUI" = 0 ]; then
	printf 'La base sera remplacée par %s, et vos sites coupés pendant ce temps. Écrivez oui pour continuer : ' "$(basename "$F")"
	read -r r || r=''
	[ "$r" = oui ] || exit 1
fi
D=$R/sauvegardes/.restauration.dump # un second nom : la rotation peut effacer le premier entre-temps
rm -f "$D"
ln "$F" "$D" 2>/dev/null || cp "$F" "$D"
SERVICES="auth rest realtime storage functions supavisor console guichet sauvegarde"
fin() {
	c=$?
	trap '' INT TERM
	rm -f "$D"
	echo "Remise en marche des services"
	# shellcheck disable=SC2086
	docker compose start $SERVICES >/dev/null 2>&1 || true
	docker compose up -d --wait --wait-timeout 300 >/dev/null 2>&1 || echo "Un service tarde à revenir : millions etat" >&2
	exit $c
}
echo "Vérification du fichier"
docker compose exec -T db pg_restore -f /dev/null <"$D" || { rm -f "$D"; stop "ce fichier est abîmé, rien n'a été touché"; }
if [ "$COPIE" = 1 ]; then
	echo "Copie de l'état actuel, par sécurité"
	docker compose exec -T sauvegarde sh /sauvegarde.sh une </dev/null || { rm -f "$D"; stop "cette copie a raté, rien n'a été touché. Pour continuer sans elle : --sans-copie"; }
fi
trap fin EXIT
trap '' HUP # une connexion SSH coupée n'arrête pas la restauration au milieu
trap 'exit 130' INT TERM
echo "Arrêt des services"
# shellcheck disable=SC2086
docker compose stop $SERVICES >/dev/null 2>&1
echo "Remise en place"
J=$R/journaux/restauration.log
mkdir -p "$R/journaux"
debut='begin;' strict=1
[ "$FORCE" = 0 ] || debut='' strict=0
# « commit » ne part que si la sauvegarde a été lue jusqu'au bout. Sinon la base annule tout, seule.
docker compose exec -T db sh -c '{ printf "%s\n" "$1"; pg_restore -f - && printf "%s\n" "$2" "\\echo RESTAURE"; } | psql -Xq -v ON_ERROR_STOP="$3" -U supabase_admin -d postgres' sh \
	"$debut $(cat "$R/code/serveur/vider.sql")" "${debut:+commit;}" "$strict" <"$D" >"$J" 2>&1 || true
if ! grep -q '^RESTAURE' "$J"; then
	grep -m 3 -E 'ERROR|FATAL|error:' "$J" >&2 || tail -n 3 "$J" >&2
	stop "la restauration a raté, la base est restée comme avant. Détail : $J"
fi
rm -f "$R/sauvegardes/.doublon-tables" # le doublon repart d'une comparaison complète
n=$(grep -c ERROR "$J" || true)
if [ "$n" = 0 ]; then echo "La base est revenue à $(basename "$F")"; else echo "La base est revenue, avec $n erreur(s) à lire dans $J"; fi
