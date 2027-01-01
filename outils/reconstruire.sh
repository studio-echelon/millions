# Refait une base à partir du journal continu. Partagé par revenir.sh et reprise.sh ; à lancer depuis supabase/.
# Tout se passe à côté et sans réseau : la vraie base continue de servir, et aucun courriel ni appel ne part d'ici.
PILE=$(valeur COMPOSE_PROJECT_NAME) # le nom de ce Millions dans Docker
PILE=${PILE:-supabase}
IMAGE=$(valeur MILLIONS_IMAGE_BASE)
champ_etat() { sed -n "s/^$2=//p" "$1/etat" 2>/dev/null | head -n 1; } # champ_etat DOSSIER NOM
choisir_base() { # choisir_base DOSSIER QUAND : la dernière copie complète finie avant ce moment (« fin » : la dernière)
	for b in "$1"/*/base-*/fin; do
		[ -f "$b" ] || continue
		f=$(cat "$b")
		[ "$2" != fin ] && [ "$f" -gt "$2" ] || echo "$f ${b%/fin}"
	done | sort -n | tail -n 1 | cut -d ' ' -f 2-
}
allumer() { # allumer NOM DEST SERIE options… : la base officielle, avec ses réglages, sur un autre dossier
	nom=$1 dest=$2 serie=$3
	shift 3
	attend=''
	[ ! -f "$dest/standby.signal" ] || attend=ATTEND=1 # serveur de secours : voir serveur/prendre.sh
	docker run -d --name "$nom" --network none --shm-size 1g ${attend:+-e "$attend"} \
		-v "$dest:/var/lib/postgresql/data" -v "$serie:/serie:ro" -v "$R/code/serveur/prendre.sh:/prendre.sh:ro" \
		-v "${PILE}_db-config:/etc/postgresql-custom" -v "$R/reglages/base.conf:/etc/postgresql-custom/conf.d/80-millions.conf:ro" \
		"$IMAGE" postgres -c config_file=/etc/postgresql/postgresql.conf -c listen_addresses= -c shared_buffers=256MB \
		-c hot_standby=off -c cron.launch_active_jobs=off -c restore_command='sh /prendre.sh %f %p' -c recovery_target_timeline=current "$@" >/dev/null
}
etaler() { # etaler BASE DEST : déplie une copie complète
	rm -rf "$2"
	mkdir -p "$2"
	chmod 700 "$2"
	docker run --rm --network none -v "$2:/neuf" -v "$1:/base:ro" --entrypoint sh "$IMAGE" \
		-c 'tar -xzf /base/base.tar.gz -C /neuf && chown -R postgres:postgres /neuf && chmod 700 /neuf'
}
rejouer() { # rejouer DEST SERIE options… : la base rejoue le journal jusqu'au bout, s'ouvre, puis s'éteint proprement
	NOM=$PILE-retour
	ou=$1 suite=$2
	shift 2
	docker rm -f "$NOM" >/dev/null 2>&1 || true
	rm -f "$ou/standby.signal"
	touch "$ou/recovery.signal"
	allumer "$NOM" "$ou" "$suite" -c recovery_target_action=promote "$@" || { echo "la base ne s'allume pas"; return 1; }
	# Elle rejoue les changements un par un, puis s'ouvre : c'est le signe qu'elle est arrivée au bon moment.
	until [ "$(docker exec "$NOM" psql -XAtq -U supabase_admin -d postgres -c 'select pg_is_in_recovery()' 2>/dev/null)" = f ]; do
		if [ "$(docker inspect -f '{{.State.Running}}' "$NOM")" != true ]; then
			docker logs --tail 5 "$NOM" 2>&1
			docker rm -f "$NOM" >/dev/null
			return 1
		fi
		sleep 1
	done
	docker stop -t 600 "$NOM" >/dev/null
	docker rm "$NOM" >/dev/null
}
reconstruire() { # reconstruire DOSSIER QUAND DEST
	base=$(choisir_base "$1" "$2")
	[ -n "$base" ] || { echo "aucune copie complète d'avant ce moment"; return 1; }
	etaler "$base" "$3" || { echo "la copie complète ne se déplie pas"; return 1; }
	if [ "$2" = fin ]; then rejouer "$3" "${base%/*}"; else rejouer "$3" "${base%/*}" -c "recovery_target_time=$(date -u -d "@$2" '+%Y-%m-%d %H:%M:%S')+00"; fi
}
