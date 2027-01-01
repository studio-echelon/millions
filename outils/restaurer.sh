#!/bin/sh
# millions restaurer FICHIER : remet la base dans l'état d'une sauvegarde.
# Tout ou rien : si quoi que ce soit rate, la base reste comme elle était.
#   --oui          ne demande pas de confirmation
#   --sans-copie   ne garde pas d'abord l'état actuel (base abîmée ou disque plein)
#   --essai        pour une copie d'essai : sans les secrets du coffre, et rien n'en part vers l'extérieur
#   --structure    pareil, et sans les données : tables, règles et fonctions seulement
#   --de-force     continue malgré les erreurs. En dernier recours : la base peut finir incomplète.
set -eu
. "${MILLIONS_RACINE:-/opt/millions}/code/outils/commun.sh"
F='' OUI=0 COPIE=1 FORCE=0 ESSAI=''
for a in "$@"; do
	case "$a" in
		--oui) OUI=1 ;;
		--sans-copie) COPIE=0 ;;
		--de-force) FORCE=1 ;;
		--essai | --structure) ESSAI=$a ;;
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
mkdir -p "$R/journaux"
D=$R/journaux/.restauration.dump # un second nom : la rotation peut effacer le premier entre-temps. Et un dossier à root : l'autre est à la console.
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
debut='begin;' strict=1
[ "$FORCE" = 0 ] || debut='' strict=0
fin_sql='' tri=''
if [ -n "$ESSAI" ]; then
	# Ce qui ne suit pas une copie d'essai : les secrets du coffre, chiffrés avec une autre clé, et l'adresse du temps réel, qui se refait seule.
	sans='vault secrets|_realtime (tenants|extensions)|net '
	# Sans les données, il reste à dire aux services où en sont leurs propres tables.
	avec='(auth|realtime|_realtime) schema_migrations |storage (migrations|buckets[a-z_]*) |supabase_functions migrations |supabase_migrations '
	tout=0
	[ "$ESSAI" != --essai ] || tout=1
	docker compose exec -T db pg_restore -l <"$D" | awk -v sans=" TABLE DATA ($sans)" -v avec=" TABLE DATA ($avec)" -v tout=$tout \
		'/ TABLE DATA / { if ($0 ~ sans || (!tout && $0 !~ avec)) next } / SEQUENCE SET / && !tout { next } { print }' | docker compose exec -T db sh -c 'cat >/tmp/millions.liste'
	tri='-L /tmp/millions.liste'
	fin_sql=$(cat "$R/code/serveur/copie-essai.sql")
fi
# « commit » ne part que si la sauvegarde a été lue jusqu'au bout. Sinon la base annule tout, seule.
docker compose exec -T db sh -c '{ printf "%s\n" "$1"; pg_restore $4 -f - && printf "%s\n" "$2" "\\echo RESTAURE"; } | psql -Xq -v ON_ERROR_STOP="$3" -U supabase_admin -d postgres' sh \
	"$debut $(cat "$R/code/serveur/vider.sql")" "$fin_sql ${debut:+commit;}" "$strict" "$tri" <"$D" >"$J" 2>&1 || true
if ! grep -q '^RESTAURE' "$J"; then
	grep -m 3 -E 'ERROR|FATAL|error:' "$J" >&2 || tail -n 3 "$J" >&2
	stop "la restauration a raté, la base est restée comme avant. Détail : $J"
fi
rm -f "$R/sauvegardes/.doublon-tables" # le doublon repart d'une comparaison complète
n=$(grep -c ERROR "$J" || true)
if [ "$n" = 0 ]; then echo "La base est revenue à $(basename "$F")"; else echo "La base est revenue, avec $n erreur(s) à lire dans $J"; fi
