#!/bin/sh
# Le journal continu : la base envoie ici chaque changement à l'instant où elle l'écrit.
# Avec une copie complète de temps en temps, on revient à la minute voulue (millions revenir),
# et un serveur mort ne perd que les dernières secondes au lieu de la dernière heure.
#   /continu/SERIE/base-DATE   une copie complète
#   /continu/SERIE/journal     tous les changements depuis
#   /continu/etat              de quand à quand on peut revenir, lu par la console et par « millions »
# Une série est une suite sans trou. Après un retour en arrière ou un trou, une autre commence.
if [ "$(id -u)" = 0 ]; then
	chown -R postgres:postgres /continu
	chmod 711 /continu # la console y lit « etat », et rien d'autre
	exec su postgres -s /bin/sh -c 'exec sh /continu.sh'
fi
cd /continu || exit 1
umask 077
case "${JOURS:-}" in '' | 0 | *[!0-9]*) JOURS=7 ;; esac
FENTE=millions_continu
PGAPPNAME=$FENTE
export PGAPPNAME
RECEVEUR='' COPIE='' SERIE=$(cat .serie 2>/dev/null) POINT='' QUAND=0 JUSQUE=0 PAUSE=0

sql() { psql -XAtq -F ' ' -v ON_ERROR_STOP=1 "$@" 2>/dev/null; }
vit() { [ -n "$1" ] && kill -0 "$1" 2>/dev/null; }
place() { df -P . | awk 'NR == 2 { print int($5) }'; }
dire() { # dire ok|erreur texte
	[ "$1" = ok ] || echo "$2" >&2
	depuis=$(cat ./*/base-*/fin 2>/dev/null | sort -n | head -n 1)
	printf 'etat=%s\ndepuis=%s\njusque=%s\ntaille=%s\nmessage=%s\n' "$1" "${depuis:-0}" "$JUSQUE" "$(du -sk . | cut -f 1)" "$2" >.etat
	chmod 644 .etat
	mv .etat etat
}
lacher() { # la base ne garde plus rien pour nous
	! vit "$RECEVEUR" || { kill "$RECEVEUR" && wait "$RECEVEUR"; }
	RECEVEUR=''
	sql -c "select pg_drop_replication_slot(slot_name) from pg_replication_slots where slot_name = '$FENTE' and not active" >/dev/null
}
serie() { # commence une série neuve
	! vit "$COPIE" || kill "$COPIE"
	lacher
	sql -c "select pg_create_physical_replication_slot('$FENTE', true)" >/dev/null || return 1
	SERIE=$(date +%Y%m%d-%H%M%S)-$1
	mkdir -p "$SERIE/journal"
	echo "$SERIE" >.serie
	JUSQUE=0
}
copier() { # une copie complète, à part, sans arrêter la base
	rm -rf "$SERIE/.neuve"
	premier=$(sql -c 'select pg_walfile_name(pg_current_wal_lsn())') || return 1
	pg_basebackup -D "$SERIE/.neuve" -Ft -Z client-gzip:1 -X none -c fast -r "${DEBIT:-200M}" >.copie 2>&1 || return 1
	echo "$premier" >"$SERIE/.neuve/premier"
	date +%s >"$SERIE/.neuve/fin"
	# Elle ne sert qu'avec les changements notés pendant qu'elle se faisait : on attend de les tenir.
	sleep 15
	mv "$SERIE/.neuve" "$SERIE/base-$(date +%Y%m%d-%H%M%S)" && echo 'Copie complète faite'
}
faut_copier() {
	d=$(ls -1d "$SERIE"/base-* 2>/dev/null | tail -n 1)
	[ -n "$d" ] || return 0
	age=$(($(date +%s) - $(cat "$d/fin")))
	[ "$age" -ge 86400 ] || return 1
	[ "$age" -lt 604800 ] || return 0
	# Grosse base qui bouge peu : inutile de la recopier entière chaque jour.
	neuf=$(find "$SERIE/journal" -type f -newer "$d/fin" -exec du -k {} + | awk '{ s += $1 } END { print int(s) }')
	[ "$neuf" -ge $(($(du -sk "$d" | cut -f 1) / 2)) ]
}
serrer() { # les morceaux finis, compressés. Le receveur relit ces noms-là en redémarrant.
	for f in "$SERIE"/journal/????????????????????????; do
		[ -f "$f" ] || continue
		gzip -1 -c "$f" >"$SERIE/journal/.serre" && mv "$SERIE/journal/.serre" "$f.gz" && rm -f "$f" || return 1
	done
}
menage() { # garde de quoi revenir JOURS jours en arrière, moins si le disque se remplit
	jours=$JOURS
	p=$(place)
	[ "$p" -lt 80 ] || [ "$jours" -lt 2 ] || jours=2
	[ "$p" -lt 90 ] || jours=0
	limite=$(($(date +%s) - jours * 86400)) passe=0
	for b in $(ls -1d ./*/base-* 2>/dev/null | awk -F / '{ print $NF, $0 }' | sort -r | cut -d ' ' -f 2); do
		if [ "$passe" = 1 ]; then rm -rf "$b"; elif [ "$(cat "$b/fin")" -le "$limite" ]; then passe=1; fi
	done
	for s in 2*-*/; do
		s=${s%/}
		b=$(ls -1d "$s"/base-* 2>/dev/null | head -n 1)
		if [ -n "$b" ]; then
			premier=$(cat "$b/premier")
			ls -1 "$s/journal" | awk -v p="$premier" 'length($0) >= 24 && substr($0, 1, 24) < p' | while read -r f; do rm -f "$s/journal/$f"; done
		elif [ "$s" != "$SERIE" ] && [ -d "$s/journal" ]; then rm -rf "$s"; fi
	done
}
un_tour() {
	# Trop peu de place : mieux vaut perdre le journal que bloquer la base.
	p=$(place)
	if [ "$p" -ge 95 ] || { [ "$PAUSE" = 1 ] && [ "$p" -ge 88 ]; }; then
		PAUSE=1
		lacher
		menage
		dire erreur "disque plein à $p % : le journal continu est en pause"
		return
	fi
	PAUSE=0
	ici=$(sql -c "select system_identifier || '-' || substr(pg_walfile_name(pg_current_wal_lsn()), 1, 8) from pg_control_system()") || { dire erreur 'la base ne répond pas'; return; }
	fente=$(sql -c "select coalesce((select wal_status from pg_replication_slots where slot_name = '$FENTE'), 'absent')")
	case "$SERIE/$fente" in
		*-"$ici"/reserved | *-"$ici"/extended | *-"$ici"/unreserved) ;;
		*) serie "$ici" || { dire erreur 'la base refuse le journal continu'; return; } ;;
	esac
	if ! vit "$RECEVEUR"; then
		pg_receivewal -D "$SERIE/journal" -S "$FENTE" -s 5 --no-loop >.receveur 2>&1 &
		RECEVEUR=$!
		sleep 2
		vit "$RECEVEUR" || { dire erreur "le journal continu ne part pas : $(tail -n 1 .receveur)"; return; }
	fi
	# Un battement : la base note l'heure, et on regarde si le précédent est bien arrivé jusqu'ici.
	arrive=$(sql -c "select write_lsn >= '${POINT:-FFFFFFFF/0}'::pg_lsn from pg_stat_replication where application_name = '$FENTE' and state = 'streaming' and write_lsn is not null order by write_lsn desc limit 1")
	[ "$arrive" != t ] || JUSQUE=$QUAND
	if [ "$arrive" = t ] || [ -z "$POINT" ] || [ $(($(date +%s) - QUAND)) -ge 60 ]; then
		lu=$(sql -c 'select txid_current()' -c 'select extract(epoch from clock_timestamp())::bigint, pg_current_wal_insert_lsn()' | tail -n 1)
		QUAND=${lu% *} POINT=${lu#* }
	fi
	serrer || { dire erreur 'le journal ne se range pas : disque plein ?'; return; }
	menage
	if ! vit "$COPIE" && faut_copier; then
		copier &
		COPIE=$!
	fi
	if ls -d "$SERIE"/base-* >/dev/null 2>&1; then dire ok ''; elif vit "$COPIE"; then dire ok 'première copie complète en cours'; else dire erreur "la copie complète rate : $(tail -n 1 .copie)"; fi
}
trap 'kill $RECEVEUR $COPIE 2>/dev/null; wait; exit 0' TERM INT
until pg_isready -q; do sleep 2; done
while :; do
	un_tour
	sleep 10 &
	wait $!
done
