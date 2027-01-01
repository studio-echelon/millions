#!/bin/sh
# Une sauvegarde toutes les TOUTES heures, plus une à la demande de la console (fichier .demande).
# On garde les 24 dernières, puis la dernière de chaque jour pendant GARDER jours.
cd /sauvegardes || exit 1
umask 077
case "$TOUTES" in '' | 0 | *[!0-9]*) TOUTES=1 ;; esac
case "$GARDER" in '' | 0 | *[!0-9]*) GARDER=7 ;; esac
trier() { # noms du plus récent au plus ancien ; affiche ceux à effacer
	awk -v recentes="$1" -v jours="$GARDER" '{ j = substr($0, 6, 8); neuf = !(j in vu); if (neuf) { vu[j] = 1; n++ } if (NR > recentes && !(neuf && n <= jours)) print }'
}
lister() { for f in base-*.dump; do [ ! -f "$f" ] || echo "$f"; done | grep '^base-[0-9-]*\.dump$' | sort -r; }
menage() {
	recentes=24
	# Disque presque plein : on se contente des 3 dernières et d'une par jour.
	[ "$(df -P . | awk 'NR==2{print int($5)}')" -lt 80 ] || recentes=3
	lister | trier "$recentes" | while read -r vieux; do rm -f "/sauvegardes/${vieux:?}"; done
}
copier() { # écrit la base dans $essai, seulement s'il y a la place
	taille=$(stat -c %s "$(lister | head -n 1)" 2>/dev/null || echo 0)
	libre=$(df -Pk . | awk 'NR==2{print $4}')
	if [ "$libre" -lt $((taille / 1024 + 102400)) ]; then
		echo "Plus assez de place sur le disque : $((libre / 1024)) Mo libres" >.journal
		return 1
	fi
	pg_dump -Fc -Z 6 -f "$essai" 2>.journal && pg_restore -l "$essai" >/dev/null 2>>.journal
}
sauver() {
	debut=$(date +%s)
	nom="base-$(date +%Y%m%d-%H%M%S).dump"
	essai=.encours.$$ # un nom par programme : deux sauvegardes en même temps ne se marchent pas dessus
	menage
	if copier; then
		chown 1000:1000 "$essai"
		mv "$essai" "$nom"
		rm -f /sauvegardes/.erreur
		menage
		echo "Sauvegarde faite : $nom"
		# Une grosse base se sauvegarde moins souvent : jamais plus d'un douzième du temps.
		fin=$(date +%s)
		pause=$((TOUTES * 3600))
		[ $(((fin - debut) * 12)) -le "$pause" ] || pause=$(((fin - debut) * 12))
	else
		rm -f "$essai" # une copie à moitié faite ne garde pas le disque plein
		pause=60 # la première fois, on réessaie vite : la base finissait peut-être de démarrer
		[ ! -f .erreur ] || pause=600
		tail -n 3 .journal >.erreur
		chown 1000:1000 .erreur
		echo "Sauvegarde ratée" >&2
		cat .erreur >&2
	fi
	echo $((debut + pause)) >.prochaine
	chown 1000:1000 .prochaine
	rm -f /sauvegardes/.demande
}
# Ce que Claude a le droit de lire. Refait souvent : une table créée par un autre utilisateur n'est pas ouverte d'avance.
acces() { psql -q -v ON_ERROR_STOP=1 -v jeton="${JETON:-}" -f /lecture.sql >/dev/null || echo "Accès MCP non préparé" >&2; }
if [ "${1:-}" = une ]; then
	sauver
	[ ! -f .erreur ]
	exit
fi
rm -f .encours*
# Après un redémarrage du serveur, la base peut arriver après nous.
until pg_isready -q; do sleep 2; done
acces
while :; do
	# Aucun transfert ne tourne à cet endroit : un état « en cours » vient d'un arrêt brutal.
	if [ ! -f .transfert ] && [ -f .transfert-etat ] && ! grep -qE '^(ok|erreur)' .transfert-etat; then
		printf 'erreur\0370\0370\037Interrompu en route. Relancez-le, il reprend sans rien doubler.\n' >.transfert-etat
	fi
	if [ -f .transfert ]; then
		sh /transfert.sh
		acces
	elif [ -f .demande ]; then
		sauver
	elif [ "$(date +%s)" -ge "$(cat .prochaine 2>/dev/null || echo 0)" ]; then
		sauver
		acces
	fi
	sleep 5
done
