#!/bin/sh
# Une sauvegarde toutes les TOUTES heures, plus une à la demande de la console (fichier .demande).
# On garde les 24 dernières, puis la dernière de chaque jour pendant GARDER jours.
cd /sauvegardes || exit 1
umask 077
trier() { # noms du plus récent au plus ancien ; affiche ceux à effacer
	awk -v recentes="$1" -v jours="$GARDER" '{ j = substr($0, 6, 8); neuf = !(j in vu); if (neuf) { vu[j] = 1; n++ } if (NR > recentes && !(neuf && n <= jours)) print }'
}
sauver() {
	debut=$(date +%s)
	nom="base-$(date +%Y%m%d-%H%M%S).dump"
	if pg_dump -Fc -Z 6 -f .encours 2>.journal && pg_restore -l .encours >/dev/null 2>>.journal; then
		chown 1000:1000 .encours
		mv .encours "$nom"
		rm -f /sauvegardes/.erreur
		recentes=24
		# Disque presque plein : on se contente des 3 dernières et d'une par jour.
		[ "$(df -P . | awk 'NR==2{print int($5)}')" -lt 80 ] || recentes=3
		ls -1 | grep '^base-[0-9-]*\.dump$' | sort -r | trier "$recentes" | while read -r vieux; do
			rm -f "/sauvegardes/${vieux:?}"
		done
		echo "Sauvegarde faite : $nom"
	else
		tail -n 3 .journal >.erreur
		chown 1000:1000 .erreur
		echo "Sauvegarde ratée" >&2
		cat .erreur >&2
	fi
	# Une grosse base se sauvegarde moins souvent : jamais plus d'un douzième du temps.
	fin=$(date +%s)
	pause=$((TOUTES * 3600))
	[ $(((fin - debut) * 12)) -le "$pause" ] || pause=$(((fin - debut) * 12))
	echo $((debut + pause)) >.prochaine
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
	elif [ "$(date +%s)" -ge "$(cat .prochaine 2>/dev/null || echo 0)" ]; then
		sauver
	fi
	sleep 5
done
