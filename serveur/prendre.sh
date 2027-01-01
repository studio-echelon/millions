#!/bin/sh
# Donne à la base qui se refait le morceau de journal qu'elle demande : prendre.sh NOM OÙ
# Un morceau abîmé arrête tout (code 200) : sans ça, elle s'arrêterait en route en croyant avoir fini.
d=/serie/journal
if [ -n "${ATTEND:-}" ]; then # serveur de secours : il dit où il en est, et n'avance que de morceau fini en morceau fini
	case "$1" in *.*) ;; *) echo "$1" >/tmp/voulu ;; esac
fi
if [ -f "$d/$1.gz" ]; then
	gzip -dc "$d/$1.gz" >"$2" || exit 200
elif [ -f "$d/$1" ]; then
	cp "$d/$1" "$2"
elif [ -z "${ATTEND:-}" ] && [ -f "$d/$1.partial" ]; then
	cp "$d/$1.partial" "$2" # le morceau en cours d'écriture, quand le serveur est mort
else
	exit 1
fi
