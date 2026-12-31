#!/bin/sh
# Une sauvegarde par jour, plus une à la demande de la console (fichier .demande).
cd /sauvegardes || exit 1
umask 077
sauver() {
	nom="base-$(date +%Y%m%d-%H%M%S).dump"
	if pg_dump -Fc -Z 6 -f .encours 2>.journal && pg_restore -l .encours >/dev/null 2>>.journal; then
		chown 1000:1000 .encours
		mv .encours "$nom"
		rm -f /sauvegardes/.erreur
		# On ne garde que les plus récentes.
		ls -1 | grep '^base-[0-9-]*\.dump$' | sort -r | tail -n +"$((GARDER + 1))" | while read -r vieux; do
			rm -f "/sauvegardes/${vieux:?}"
		done
		echo "Sauvegarde faite : $nom"
	else
		tail -n 3 .journal >.erreur
		chown 1000:1000 .erreur
		echo "Sauvegarde ratée" >&2
		cat .erreur >&2
	fi
	date +%Y%m%d >.dernier-essai
	rm -f /sauvegardes/.demande
}
if [ "${1:-}" = une ]; then
	sauver
	[ ! -f .erreur ]
	exit
fi
psql -q -v ON_ERROR_STOP=1 -v jeton="${JETON:-}" -f /lecture.sql >/dev/null || echo "Accès MCP non préparé" >&2
# Un transfert coupé par un redémarrage ne reste pas affiché « en cours ».
if [ -f .transfert-etat ] && ! grep -qE '^(ok|erreur)' .transfert-etat; then
	printf 'erreur\0370\0370\037Interrompu par un redémarrage. Relancez-le, il reprend sans rien doubler.\n' >.transfert-etat
fi
while :; do
	if [ -f .transfert ]; then
		sh /transfert.sh
	elif [ -f .demande ]; then
		sauver
	elif [ "$(date +%H | sed 's/^0//')" -ge "$HEURE" ] && [ "$(cat .dernier-essai 2>/dev/null)" != "$(date +%Y%m%d)" ]; then
		sauver
	fi
	sleep 5
done
