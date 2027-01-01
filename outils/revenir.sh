#!/bin/sh
# millions revenir                      de quand à quand on peut revenir
# millions revenir '2027-01-31 14:32'   la base redevient celle de cette minute
# millions revenir annuler              reprend la base d'avant le retour (et l'inverse, si on recommence)
# millions revenir oublier              efface la base d'avant, gardée à côté
# La base du bon moment se prépare à part. Vos sites ne sont coupés que le temps d'échanger les deux.
set -eu
. "${MILLIONS_RACINE:-/opt/millions}/code/outils/commun.sh"
. "$R/code/outils/reconstruire.sh"
OUI=0 QUAND=''
for a in "$@"; do
	case "$a" in
		--oui) OUI=1 ;;
		-*) stop "option inconnue : $a" ;;
		*) QUAND="$QUAND${QUAND:+ }$a" ;;
	esac
done
C=$R/sauvegardes/continu
DATA=$R/supabase/volumes/db/data
AVANT=$DATA.avant
ECHANGE=$R/journaux/.echange # là pendant l'échange des deux bases : une coupure de courant à ce moment se répare
TZ=$(valeur MILLIONS_FUSEAU)
TZ=${TZ:-Europe/Paris}
export TZ
quand() { date -d "@$1" '+%d/%m/%Y à %H:%M:%S'; }
confirmer() {
	[ "$OUI" = 0 ] || return 0
	printf '%s Écrivez oui pour continuer : ' "$1"
	read -r r || r=''
	[ "$r" = oui ] || exit 1
}
finir() { # un échange coupé au milieu : les bases retrouvent leur place, puis les services repartent
	# Les deux bases sont à côté et celle qui sert n'est pas la bonne : elle est vide, Docker l'a créée.
	if [ -d "$DATA.neuve" ] && [ -d "$AVANT" ] && [ -d "$DATA" ]; then mv "$DATA" "$DATA.vide-$(date +%Y%m%d-%H%M%S)"; fi
	if [ ! -d "$DATA" ]; then
		if [ -d "$DATA.neuve" ]; then mv "$DATA.neuve" "$DATA"; else mv "$AVANT" "$DATA"; fi
	elif [ -d "$DATA.neuve" ] && [ "$(cat "$ECHANGE")" = annuler ]; then
		mv "$DATA.neuve" "$AVANT"
	fi
	if [ -d "$AVANT" ]; then marque; else rm -f "$R/sauvegardes/.base-avant"; fi
	docker compose up -d --wait --wait-timeout 300 >"$R/journaux/revenir.log" 2>&1 || { rm -f "$ECHANGE"; stop "un retour en arrière a été coupé au milieu. Les bases sont à leur place, mais un service ne repart pas : $R/journaux/revenir.log"; }
	rm -f "$ECHANGE"
	echo "Un retour en arrière avait été coupé au milieu : les bases sont à leur place et les services repartis."
}
marque() { # la console lit ce fichier. Le dossier lui appartient : on y pose un fichier neuf, sans suivre un lien qui mènerait ailleurs.
	date +%s >"$R/journaux/.base-avant"
	chmod 644 "$R/journaux/.base-avant"
	mv -fT "$R/journaux/.base-avant" "$R/sauvegardes/.base-avant"
}
mkdir -p "$R/journaux"
if [ -n "$QUAND" ]; then
	exec 7>"$R/journaux/.revenir.verrou"
	flock -n 7 || { [ "$QUAND" != finir ] || exit 0; stop "un retour en arrière est déjà en cours"; }
	[ ! -f "$ECHANGE" ] || finir
	[ "$QUAND" != finir ] || exit 0
fi
DEPUIS=$(champ_etat "$C" depuis) JUSQUE=$(champ_etat "$C" jusque)
case "$QUAND" in
	'')
		[ "${DEPUIS:-0}" -gt 0 ] && [ "${JUSQUE:-0}" -gt 0 ] || stop "la première copie complète n'est pas encore finie : réessayez dans quelques minutes, ou lisez millions journaux continu"
		echo "On peut revenir à n'importe quel moment entre le $(quand "$DEPUIS") et le $(quand "$JUSQUE")."
		echo "Par exemple : millions revenir '$(date -d "@$((JUSQUE - 600))" '+%Y-%m-%d %H:%M')'"
		[ ! -d "$AVANT" ] || echo "La base d'avant le dernier retour est gardée, $(du -sh "$AVANT" | cut -f 1) : « millions revenir annuler » la reprend, « millions revenir oublier » l'efface."
		exit
		;;
	oublier)
		[ -d "$AVANT" ] || stop "il n'y a pas de base d'avant à effacer"
		confirmer "La base d'avant le retour ($(du -sh "$AVANT" | cut -f 1)) sera effacée pour de bon."
		rm -rf "$AVANT"
		rm -f "$R/sauvegardes/.base-avant"
		echo "Effacée."
		exit
		;;
	annuler)
		[ -d "$AVANT" ] || stop "il n'y a pas de retour à annuler"
		confirmer "La base d'avant le retour revient. Celle d'aujourd'hui est gardée à sa place."
		;;
	*)
		t=$(date -d "$QUAND" +%s 2>/dev/null) || stop "date illisible : $QUAND. Écrivez-la comme ceci : 2027-01-31 14:32"
		[ "${DEPUIS:-0}" -gt 0 ] && [ "$t" -ge "$DEPUIS" ] && [ "$t" -le "${JUSQUE:-0}" ] || stop "ce moment n'est pas dans le journal. De quand à quand : millions revenir"
		base=$(choisir_base "$C" "$t")
		[ -n "$base" ] || stop "aucune copie complète d'avant ce moment"
		[ ! -d "$AVANT" ] || stop "la base d'avant le dernier retour est encore là. Effacez-la d'abord : millions revenir oublier"
		libre=$(df -Pk "$R" | awk 'NR == 2 { print $4 }')
		[ "$libre" -gt $(($(du -sk "$DATA" | cut -f 1) * 11 / 10 + 2000000)) ] || stop "pas assez de place : il faut pouvoir garder la base actuelle à côté de l'autre"
		confirmer "La base redeviendra celle du $(quand "$t"). Ce qui a été écrit depuis disparaîtra de vos sites, mais restera gardé à côté."
		echo "Préparation de la base du $(quand "$t"), vos sites continuent pendant ce temps"
		rm -rf "$DATA.neuve"
		erreur=$(reconstruire "$C" "$t" "$DATA.neuve") || { rm -rf "$DATA.neuve"; stop "la base de ce moment ne se refait pas, rien n'a changé. $erreur"; }
		;;
esac
SERVICES="auth rest realtime storage functions supavisor guichet sauvegarde continu"
echo "Échange des deux bases"
trap '' HUP INT TERM # une connexion SSH coupée n'arrête pas l'échange au milieu
if [ "$QUAND" = annuler ]; then echo annuler >"$ECHANGE"; else echo revenir >"$ECHANGE"; fi
sync "$ECHANGE"
# shellcheck disable=SC2086
docker compose stop $SERVICES db >/dev/null 2>&1
if [ "$QUAND" = annuler ]; then mv "$AVANT" "$DATA.neuve"; fi
mv "$DATA" "$AVANT"
mv "$DATA.neuve" "$DATA"
rm -f "$R/sauvegardes/.doublon-tables" # le doublon repart d'une comparaison complète
if ! docker compose up -d --wait --wait-timeout 300 >"$R/journaux/revenir.log" 2>&1; then
	# shellcheck disable=SC2086
	docker compose stop $SERVICES db >/dev/null 2>&1
	RATEE=$DATA.ratee-$(date +%Y%m%d-%H%M%S)
	mv "$DATA" "$RATEE"
	mv "$AVANT" "$DATA"
	docker compose up -d --wait --wait-timeout 300 >/dev/null 2>&1 || true
	rm -f "$ECHANGE" "$R/sauvegardes/.base-avant"
	stop "vos services ne démarrent pas avec cette base : celle d'aujourd'hui est revenue. L'autre est dans $RATEE. Détail : $R/journaux/revenir.log"
fi
rm -f "$ECHANGE"
marque
if [ "$QUAND" = annuler ]; then echo "La base d'avant le retour est revenue."; else echo "La base est revenue au $(quand "$t")."; fi
echo "L'autre est gardée à côté ($(du -sh "$AVANT" | cut -f 1)) : « millions revenir annuler » pour la reprendre, « millions revenir oublier » pour l'effacer."
