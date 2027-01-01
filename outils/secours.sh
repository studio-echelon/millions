#!/bin/sh
# Un second serveur, prêt à prendre la suite du premier en une minute.
# millions secours                      où en est le serveur de secours
# millions secours root@SERVEUR2 [PORT] sur le premier serveur : prépare le second (ou le met à la même version)
# millions secours prendre              sur le second : il devient le serveur de vos sites
# Le second reçoit la copie externe, et sa base rejoue le journal au fur et à mesure, sans répondre à personne.
# Personne ne bascule tout seul : deux serveurs qui écrivent chacun de leur côté, ce serait des données perdues.
set -eu
. "${MILLIONS_RACINE:-/opt/millions}/code/outils/commun.sh"
. "$R/code/outils/fonctions.sh"
. "$R/code/outils/reprise.sh"
umask 077
D=$(valeur MILLIONS_SECOURS) # sur le second : où la copie arrive
C=$D/sauvegardes/continu
ATTENTE=$DATA.secours # la base qui suit. Jamais à la place de la vraie : « docker compose up » ne peut pas la réveiller par erreur.
NOM=$PILE-secours
champ() { sed -n "s/^$1=//p" "$D/secours" 2>/dev/null | head -n 1; }
depuis() { # depuis SECONDES : en mots
	s=$(($(date +%s) - $1))
	if [ "$1" = 0 ]; then echo "jamais"; elif [ $s -lt 120 ]; then echo "il y a $s s"; elif [ $s -lt 7200 ]; then echo "il y a $((s / 60)) min"; else echo "il y a $((s / 3600)) h"; fi
}
noter() { # noter ROLE ETAT MESSAGE : lu par le premier serveur, à travers la copie
	j=$(champ_etat "$C" jusque)
	printf 'role=%s\netat=%s\nvu=%s\njusque=%s\nversion=%s\nmessage=%s\n' "$1" "$2" "$(date +%s)" "${j:-0}" "$(cat "$R/code/VERSION")" "$3" >"$D/.secours"
	chown --reference="$D" "$D/.secours"
	mv -f "$D/.secours" "$D/secours"
}
tourne() { [ "$(docker inspect -f '{{.State.Running}}' "$NOM" 2>/dev/null)" = true ]; }
en_retard() { # combien de morceaux finis l'attendent encore
	v=$(docker exec "$NOM" cat /tmp/voulu 2>/dev/null) || { echo 999; return; }
	find "$1/journal" -name '????????????????????????.gz' 2>/dev/null | sed 's|.*/||; s|\.gz$||' | awk -v v="$v" '$0 >= v' | wc -l
}
trou() { # le morceau qu'elle attend a été effacé, et la suite est là : elle ne le verra jamais
	v=$(docker exec "$NOM" cat /tmp/voulu 2>/dev/null) || return 1
	! ls "$1/journal/$v" "$1/journal/$v.gz" "$1/journal/$v.partial" >/dev/null 2>&1 && [ "$(en_retard "$1")" -gt 0 ]
}
suivre_base() { # la base de secours tourne, sur la bonne série. Sinon, elle repart de la dernière copie complète.
	base=$(choisir_base "$C" fin)
	[ -n "$base" ] || { echo "la première copie complète n'est pas encore arrivée"; return 1; }
	serie=${base%/*}
	neuve=0
	[ "$(cat "$R/.secours-serie" 2>/dev/null)" = "$serie" ] && [ -d "$ATTENTE" ] || neuve=1
	if [ $neuve = 0 ] && ! tourne; then
		docker start "$NOM" >/dev/null 2>&1 || true
		sleep 5
		tourne || neuve=1
	fi
	if [ $neuve = 0 ] && trou "$serie"; then neuve=1; fi
	[ $neuve = 1 ] || return 0
	# Une grosse base ne se déplie pas chaque minute : si ça vient de rater sur la même copie, on attend un peu.
	if [ "$(cat "$R/.secours-essai" 2>/dev/null)" = "$base" ] && [ -n "$(find "$R/.secours-essai" -mmin -30)" ]; then
		echo "la base de secours ne suit pas : $(docker logs --tail 1 "$NOM" 2>&1 | tail -n 1)"
		return 1
	fi
	echo "$base" >"$R/.secours-essai"
	docker rm -f "$NOM" >/dev/null 2>&1 || true
	rm -f "$R/.secours-serie"
	etaler "$base" "$ATTENTE" || { echo "la copie complète ne se déplie pas"; return 1; }
	touch "$ATTENTE/standby.signal"
	allumer "$NOM" "$ATTENTE" "$serie" || { echo "la base de secours ne s'allume pas"; return 1; }
	echo "$serie" >"$R/.secours-serie"
	sleep 5
	tourne || { echo "la base de secours s'arrête : $(docker logs --tail 1 "$NOM" 2>&1 | tail -n 1)"; return 1; }
}
fichiers() { # tout le reste de la copie. Ce qui tient à cette machine ne bouge pas.
	for d in sites www reglages; do
		[ ! -d "$D/$d" ] || rsync -a --chown=root:root --exclude=/base.conf --exclude=/facade.conf --exclude='/projet-*.caddy' "$D/$d/" "$R/$d/"
	done
	[ ! -d "$D/supabase/volumes/functions" ] || rsync -a --chown=root:root "$D/supabase/volumes/functions/" volumes/functions/
	fonctions_a_la_console
	# Les fichiers des visiteurs, parfois très gros, ne prennent pas deux fois leur place sur le disque.
	[ ! -d "$D/supabase/volumes/storage" ] || rsync -a --chown=root:root --link-dest="$D/supabase/volumes/storage/" "$D/supabase/volumes/storage/" volumes/storage/
	attributs "$D/supabase"
	for f in .equipe.json commandes.json .veille.json fonctions; do
		[ ! -e "$D/sauvegardes/$f" ] || { rm -rf "$R/sauvegardes/.pose" && cp -a "$D/sauvegardes/$f" "$R/sauvegardes/.pose" && chown -R 1000:1000 "$R/sauvegardes/.pose" && rm -rf "$R/sauvegardes/$f" && mv -T "$R/sauvegardes/.pose" "$R/sauvegardes/$f"; }
	done
	touch "$R/.secours-fichiers"
}
reglages() { # les réglages et les clés du premier serveur, sauf ce qui tient à cette machine
	tailles=$(PART=$(valeur MILLIONS_PART) sh "$R/code/outils/taille.sh" "$R/reglages")
	ici=$(echo "$tailles" | cut -d = -f 1 | paste -sd '|' -)
	awk -v g="^(MILLIONS_SECOURS|MILLIONS_COPIE_VERS|MILLIONS_COPIE_PORT|MILLIONS_PORT_[A-Z_]*|MILLIONS_ECOUTE|MILLIONS_IMAGE_BASE|COMPOSE_FILE|$ici)=" '
		{ k = $0; sub(/=.*/, "", k) }
		FNR == NR { if ($0 ~ g) { ici[++n] = $0; la[k] = 1 } else if ($0 ~ /^[A-Z]/) { tout[++m] = $0; nom[m] = k } next }
		!($0 ~ g && k in la) { print; vu[k] = 1 }
		END { for (i = 1; i <= n; i++) print ici[i]; for (i = 1; i <= m; i++) if (!(nom[i] in vu)) print tout[i] }' .env "$D/supabase/.env" >.env.neuf
	[ "$(wc -l <.env.neuf)" -ge "$(grep -c '^[A-Z]' "$D/supabase/.env")" ] && grep -q '^ANON_KEY=.' .env.neuf || { rm -f .env.neuf; stop "les réglages du premier serveur ne se relisent pas"; }
	mv .env.neuf .env
	for l in $tailles; do [ "$(valeur "${l%%=*}")" = "${l#*=}" ] || regler "${l%%=*}" "${l#*=}"; done
}
prevenir() { # par la même adresse que les alertes du premier serveur. Elle est secrète : jamais dans un argument.
	u=$(sed -n 's/^MILLIONS_ALERTE_URL=//p' "$D/supabase/.env" | head -n 1 | tr -d "\r\"'")
	[ -n "$u" ] || return 0
	t=$(printf '%s' "$1" | tr '"\134' '  ')
	case "$u" in
		https://*discord.com/* | https://*discordapp.com/*) set -- application/json "{\"content\":\"$t\"}" ;;
		https://hooks.slack.com/*) set -- application/json "{\"text\":\"$t\"}" ;;
		*) set -- 'text/plain; charset=utf-8' "$t" ;;
	esac
	printf 'url = "%s"\n' "$u" | curl -fsS -m 15 -o /dev/null -K - -H "content-type: $1" --data-raw "$2" 2>/dev/null || echo "$(date '+%d/%m/%Y à %H:%M') : l'alerte ne part pas"
}
surveiller() { # le premier serveur se tait : dire à la personne qu'elle peut basculer
	j=$(champ_etat "$C" jusque)
	[ "${j:-0}" -gt 0 ] || return 0
	if [ $(($(date +%s) - j)) -gt 300 ]; then
		[ -f "$R/.secours-alerte" ] || { touch "$R/.secours-alerte"; prevenir "Le serveur principal ($(valeur MILLIONS_CONSOLE)) ne donne plus de nouvelles depuis $(depuis "$j" | sed 's/il y a //'). S'il est vraiment perdu, tapez sur le serveur de secours : millions secours prendre"; }
	elif [ -f "$R/.secours-alerte" ]; then
		rm -f "$R/.secours-alerte"
		prevenir "Le serveur principal ($(valeur MILLIONS_CONSOLE)) donne de nouveau des nouvelles."
	fi
}
suivre() { # chaque minute, par cron
	[ -n "$D" ] && [ "$(champ role)" != principal ] && [ "$(champ role)" != demande ] || return 0
	[ -n "$(find "$R/.secours-fichiers" -mmin -60 2>/dev/null)" ] || fichiers
	if m=$(suivre_base); then
		n=$(en_retard "$serie_suivie")
		v1=$(cat "$D/code/VERSION" 2>/dev/null || cat "$R/code/VERSION") v2=$(cat "$R/code/VERSION")
		if [ "$n" = 999 ]; then noter attente prepare "sa base démarre"
		elif [ "$n" -gt 2 ]; then noter attente prepare "elle rattrape son retard, encore $n morceaux de journal"
		elif [ "$v1" != "$v2" ]; then noter attente ok "il est en version $v2, et le premier en $v1 : relancez « millions secours » avec son adresse, sur le premier"
		else noter attente ok ''; fi
	else
		case "$m" in *'pas encore arrivée'*) noter attente prepare "$m" ;; *) noter attente erreur "$m"; echo "$(date '+%d/%m/%Y à %H:%M') : $m" ;; esac
	fi
	surveiller
}
installer() { # lancé par installer.sh --secours, une fois les logiciels et la console en place
	D=$1 C=$1/sauvegardes/continu
	regler MILLIONS_SECOURS "$D"
	echo "4/4 Téléchargement des logiciels, sans les démarrer"
	fichiers
	docker compose pull -q --ignore-buildable
	docker compose create --remove-orphans >/dev/null 2>&1
	poser_coffre "$D/supabase/coffre.cle"
	rm -f "$D/secours-recu" "$D/secours-laisse" "$D/secours" "$R/.secours-essai"
	cat >/etc/cron.d/millions-secours <<C
PATH=/usr/local/bin:/usr/bin:/bin
* * * * * root millions secours suivre >>$R/journaux/secours.log 2>&1
C
	chmod 644 /etc/cron.d/millions-secours
	touch "$R/.installe"
	rm -rf "$R/code.avant" "$R/.refait"
	fin=$(($(date +%s) + 600))
	while :; do
		MILLIONS_RACINE=$R sh "$R/code/outils/secours.sh" suivre
		[ "$(champ etat)" = prepare ] && [ "$(date +%s)" -lt $fin ] || break
		sleep 5
	done
	echo
	if [ "$(champ etat)" = erreur ]; then stop "le serveur est installé, mais sa base ne suit pas : $(champ message)"; fi
	echo "Ce serveur suit le premier, $(champ etat | sed 's/^ok$/et il est prêt/; s/^prepare$/et finit de rattraper son retard/'). Il ne répond à personne pour l'instant."
	echo "Le jour où le premier est perdu, tapez ici : millions secours prendre"
}
prendre() {
	[ -n "$D" ] || stop "ce serveur n'est pas un serveur de secours. C'est sur l'autre qu'il faut taper ça."
	j=$(champ_etat "$C" jusque)
	j=${j:-0}
	echo "La base de secours a tout reçu jusqu'au $(date -d "@$j" '+%d/%m/%Y à %H:%M:%S'), $(depuis "$j")."
	if [ $(($(date +%s) - j)) -lt 120 ]; then echo "Le premier serveur marche encore : il enverra ses derniers changements, puis s'arrêtera."; else echo "Ce qui a été écrit après n'est pas arrivé ici."; fi
	if [ "${1:-}" != --oui ]; then
		printf 'Ce serveur devient celui de vos sites, et le premier ne doit plus servir. Écrivez oui pour continuer : '
		read -r r || r=''
		[ "$r" = oui ] || exit 1
	fi
	trap '' HUP INT # une connexion SSH coupée n'arrête pas la bascule au milieu
	exec 8>"$R/journaux/.secours.verrou"
	flock -w 300 8 || stop "la base de secours se prépare encore : réessayez dans quelques minutes"
	debut=$(date +%s)
	if [ "$(champ role)" != principal ]; then
		rm -f "$D/secours-recu" "$D/secours-laisse"
		noter demande ok ''
		if [ $(($(date +%s) - j)) -lt 120 ]; then
			echo "Le premier serveur finit d'envoyer ses changements, puis s'arrête"
			fin=$(($(date +%s) + 100))
			until [ -f "$D/secours-recu" ] || [ "$(date +%s)" -ge $fin ]; do sleep 1; done
			fin=$(($(date +%s) + 1800)) # il a entendu : on lui laisse le temps d'envoyer ses derniers fichiers
			while [ -f "$D/secours-recu" ] && [ ! -f "$D/secours-laisse" ] && [ "$(date +%s)" -lt $fin ]; do sleep 1; done
			if [ -f "$D/secours-laisse" ]; then echo "  Il a tout donné, rien n'est perdu."; else echo "  Il ne répond pas. On continue avec ce qui est arrivé."; fi
		fi
		noter principal ok '' # à partir d'ici, le premier serveur s'arrête de lui-même s'il revient
	fi
	rm -f /etc/cron.d/millions-secours
	# Relancé après une coupure, une fois la base en place : elle a pu recevoir des données depuis, on n'y remet rien d'ancien.
	[ -z "$(ls -A "$DATA" 2>/dev/null)" ] || [ -f "$R/.repris" ] || touch "$R/.refaite"
	echo "Réglages et fichiers"
	fichiers
	reglages
	cp "$D/supabase/roles.sql" "$D/supabase/coffre.cle" . 2>/dev/null || true
	if [ ! -f "$R/.repris" ]; then
		dump=$(ls -1t "$D"/sauvegardes/base-*.dump 2>/dev/null | head -n 1)
		if [ -n "$dump" ]; then
			n=base-$(date -r "$dump" +%Y%m%d-%H%M%S).dump
			cp -p "$dump" "$R/sauvegardes/$n"
			chown 1000:1000 "$R/sauvegardes/$n"
			echo "$n" >"$R/.repris"
		fi
	fi
	echo "La base rejoue les derniers changements"
	serie=$(cat "$R/.secours-serie" 2>/dev/null || true)
	docker stop -t 600 "$NOM" >/dev/null 2>&1 || true
	docker rm -f "$NOM" >/dev/null 2>&1 || true
	if [ -d "$ATTENTE" ] && [ -n "$serie" ] && [ ! -f "$R/.rejouee" ]; then
		if erreur=$(rejouer "$ATTENTE" "$serie"); then touch "$R/.rejouee"; else
			echo "  Elle n'y arrive pas ($erreur). On repart de la dernière copie complète." >&2
			rm -rf "$ATTENTE"
		fi
	fi
	if [ -f "$R/.rejouee" ]; then
		if [ -d "$ATTENTE" ]; then
			[ ! -d "$DATA" ] || rmdir "$DATA" 2>/dev/null || mv "$DATA" "$DATA.avant-$(date +%Y%m%d-%H%M%S)"
			mv "$ATTENTE" "$DATA"
		fi
		touch "$R/.refaite"
		rm -f "$R/.rejouee"
	fi
	echo "Démarrage"
	rallumer "$D"
	regler MILLIONS_SECOURS ''
	rm -f "$R/.secours-serie" "$R/.secours-essai" "$R/.secours-alerte" "$R/.secours-fichiers"
	echo
	echo "Ce serveur a pris la suite, en $(($(date +%s) - debut)) s."
	echo "Dernière étape, chez votre hébergeur de domaine : faites mener ces noms vers $(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1)"
	for a in "$(valeur MILLIONS_API)" "$(valeur MILLIONS_CONSOLE)" "$(valeur MILLIONS_STUDIO)"; do [ -z "$a" ] || echo "  ${a#*://}"; done
	echo "Ensuite, rebranchez une copie. L'ancien serveur, remis à neuf, peut devenir le secours de celui-ci : millions secours root@ANCIEN"
}
brancher() { # sur le premier serveur
	[ -z "$SUITE" ] || stop "le serveur de secours suit le premier projet. Pour celui-ci, une copie ailleurs suffit à le refaire : $COMMANDE copie"
	[ -z "$D" ] || stop "ce serveur est lui-même un serveur de secours"
	d=$(champ_etat "$R/sauvegardes/continu" depuis)
	[ "${d:-0}" -gt 0 ] || stop "la première copie complète de la base se prépare encore : réessayez dans quelques minutes"
	POUR=secours sh "$R/code/outils/copie-externe.sh" "$@"
	VERS=$1 PORT=${2:-22}
	S="ssh -p $PORT -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15"
	echo "Préparation de $VERS : quelques minutes la première fois"
	rsync -a --delete --no-owner --no-group -e "$S" "$R/code/" "$VERS:millions-code/"
	# shellcheck disable=SC2016
	$S "$VERS" 'd=$(pwd); s=; [ "$(id -u)" = 0 ] || s="sudo -n"; $s sh "$d/millions-code/installer.sh" --secours "$d/millions"' </dev/null ||
		stop "$VERS n'est pas prêt, et ce serveur-ci n'a pas bougé. Lisez le message au-dessus, puis relancez la même commande"
}
montrer() {
	if [ -z "$D" ]; then
		f=$R/sauvegardes/.secours
		[ -f "$f" ] || { echo "Pas de serveur de secours. Il faut un second serveur Ubuntu ou Debian, neuf, de la même taille ou presque. Puis, ici :"; echo "  millions secours root@ADRESSE-DU-SECOND"; return; }
		echo "Serveur de secours : $(valeur MILLIONS_COPIE_VERS)"
		sed -n 's/^etat=ok$/  Prêt à prendre la suite/p; s/^etat=prepare$/  Se prépare/p; s/^etat=erreur$/  En panne/p; s/^message=\(..*\)/  \1/p' "$f"
		echo "  Vu $(depuis "$(sed -n 's/^vu=//p' "$f")")"
		return
	fi
	e=$(champ etat) j=$(champ_etat "$C" jusque)
	echo "Ce serveur est le secours de $(valeur MILLIONS_CONSOLE). Il ne répond à personne."
	echo "Base : $(case "$e" in ok) echo prête ;; prepare) echo 'se prépare' ;; *) echo 'en panne' ;; esac), reçue jusqu'à $(depuis "${j:-0}")"
	[ -z "$(champ message)" ] || echo "  $(champ message)"
	echo "Fichiers : copiés $(depuis "$(cat "$D/faite" 2>/dev/null || echo 0)")"
	echo "Disque : $(df -P "$R" | awk 'NR == 2 { print int($5) }') % pris"
	echo "Si le premier serveur est perdu : millions secours prendre"
	[ "$e" != erreur ]
}
case "${1:-}" in
	'') montrer ;;
	prendre) shift; prendre "$@" ;;
	suivre)
		exec 8>"$R/journaux/.secours.verrou"
		flock -n 8 || exit 0
		serie_suivie=$(choisir_base "$C" fin) serie_suivie=${serie_suivie%/*}
		suivre
		;;
	installer) installer "${2:?}" ;;
	*@*) brancher "$@" ;;
	*) stop "attendu : millions secours root@ADRESSE, ou millions secours prendre" ;;
esac
