#!/bin/sh
# Plusieurs projets sur un même serveur : chacun a sa base, ses clés, ses comptes, sa console et ses sauvegardes.
# millions projets                                  la liste
# millions projet creer NOM [--domaine D]           un projet neuf. Sans domaine : NOM.le-domaine-du-premier
# millions projet creer NOM --copie-de PROJET       une copie d'essai : tables, règles et fonctions, sans les données
#                           --avec-donnees          avec les données et les fichiers, en plus
# millions projet changements NOM                   ce qui a changé dans une copie d'essai et pas dans l'original
# millions projet publier NOM                       applique ces changements à l'original, d'un bloc, après une sauvegarde
# millions projet retirer NOM                       le met de côté, après une dernière sauvegarde
# Le premier projet s'appelle « principal ».
set -eu
unset MILLIONS_RACINE
. /opt/millions/code/outils/commun.sh
P=$R/projets
racine() { if [ "$1" = principal ]; then echo "$R"; else echo "$P/$1"; fi; }
existe() { [ "$1" = principal ] || { echo "$1" | grep -Eq '^[a-z][a-z0-9-]{1,20}$' && [ -f "$P/$1/.installe" ]; } || stop "pas de projet « $1 ». La liste : millions projets"; }
dans() { # dans PROJET commande… : la commande « millions » de ce projet
	(MILLIONS_RACINE=$(racine "$1") && export MILLIONS_RACINE && shift && exec sh "$MILLIONS_RACINE/code/outils/millions" "$@")
}
base() { # base PROJET options de psql, en tant que propriétaire des tables
	(cd "$(racine "$1")/supabase" && shift && exec docker compose exec -T db psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d postgres "$@")
}
du_projet() { sed -n "s/^$2=//p" "$(racine "$1")/supabase/.env" | head -n 1 | tr -d "\r\"'"; }
liste() { # --tableau : pour la console
	docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' 2>/dev/null >"$R/journaux/.memoire" || true
	for n in principal $(for p in "$P"/*/.installe; do [ ! -f "$p" ] || basename "$(dirname "$p")"; done); do
		nom=$(du_projet "$n" COMPOSE_PROJECT_NAME)
		ids=$(docker ps --filter "label=com.docker.compose.project=${nom:-supabase}" --format '{{.Names}}')
		mo=$(echo "$ids" | awk 'NR == FNR { la[$1] = 1; next } $1 in la { v = $2 + 0; if ($2 ~ /GiB/) v *= 1024; if ($2 ~ /KiB/) v /= 1024; s += v } END { print int(s) }' - "$R/journaux/.memoire")
		copie=$(cat "$(racine "$n")/.copie-de" 2>/dev/null || true)
		if [ "${1:-}" = --tableau ]; then
			printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$(du_projet "$n" MILLIONS_CONSOLE)" "$mo" "$(echo "$ids" | grep -c .)" "$copie" "$(awk '/MemAvailable/ { print int($2 / 1024) }' /proc/meminfo)"
		else
			[ -z "$copie" ] || copie=" (copie de $copie)"
			echo "$n$copie"
			echo "  Console : $(du_projet "$n" MILLIONS_CONSOLE)"
			echo "  Mémoire : $mo Mo, $(echo "$ids" | grep -c .) services en marche"
			[ "$n" = principal ] || echo "  Ses commandes : millions -p $n"
		fi
	done
}
remplir() { # remplir COPIE ORIGINAL AVEC_DONNEES
	A=$(racine "$1") DE=$(racine "$2")
	echo "  Copie de $2"
	dans "$2" sauvegarder
	dump=$(ls -1t "$DE"/sauvegardes/base-*.dump | head -n 1)
	# Les utilisateurs SQL faits à la main, sans leur mot de passe : les règles des tables les nomment.
	(cd "$DE/supabase" && docker compose exec -T db pg_dumpall -U supabase_admin --roles-only --no-role-passwords </dev/null) |
		(cd "$A/supabase" && docker compose exec -T db psql -Xq -U supabase_admin -d postgres) >/dev/null 2>&1 || true
	option=--structure
	[ "$3" = 0 ] || option=--essai
	MILLIONS_RACINE=$A sh "$A/code/outils/restaurer.sh" "$dump" --oui --sans-copie "$option"
	rsync -a --exclude=/main "$DE/supabase/volumes/functions/" "$A/supabase/volumes/functions/"
	[ "$3" = 0 ] || rsync -aX "$DE/supabase/volumes/storage/" "$A/supabase/volumes/storage/"
	echo "$2" >"$A/.copie-de"
	# Aucun courriel ne part d'une copie d'essai : les inscriptions s'y confirment toutes seules.
	dans "$1" regler ENABLE_EMAIL_AUTOCONFIRM true >/dev/null 2>&1
	dans "$1" redemarrer functions >/dev/null 2>&1
}
creer() {
	NOM=${1:-}
	[ $# = 0 ] || shift
	DOMAINE='' DE='' AVEC=0 LOCAL=''
	while [ $# -gt 0 ]; do
		case "$1" in
			--domaine) DOMAINE=${2:?}; shift 2 ;;
			--copie-de) DE=${2:?}; shift 2 ;;
			--avec-donnees) AVEC=1; shift ;;
			*) stop "option inconnue : $1" ;;
		esac
	done
	echo "$NOM" | grep -Eq '^[a-z][a-z0-9-]{1,20}$' && [ "$NOM" != principal ] || stop "le nom d'un projet est court, en minuscules, sans espace : boutique"
	[ ! -f "$P/$NOM/.installe" ] || stop "le projet $NOM existe déjà"
	[ -z "$DE" ] || existe "$DE"
	if [ -z "$DOMAINE" ]; then
		principal=$(valeur MILLIONS_API | sed 's|^https*://api\.||')
		if [ "$principal" = localhost ]; then LOCAL=--local; else DOMAINE=$NOM.$principal; fi
	fi
	if [ -n "$LOCAL" ]; then set -- --local; else set -- --domaine "$DOMAINE"; fi
	sh "$R/code/installer.sh" --projet "$NOM" --discret "$@"
	[ -z "$DE" ] || remplir "$NOM" "$DE" "$AVEC"
	echo "Le projet $NOM est prêt : $(du_projet "$NOM" MILLIONS_CONSOLE). Son mot de passe : millions -p $NOM mot-de-passe"
}
original() {
	existe "$1"
	DE=$(cat "$P/$1/.copie-de" 2>/dev/null) || stop "$1 n'est pas une copie d'essai"
	existe "$DE"
}
notes() { base "$1" -F ' ' -c 'select version, name from supabase_migrations.schema_migrations order by version' </dev/null 2>/dev/null || true; }
nouveaux() { # les changements de la copie que l'original n'a pas, un par ligne
	{ notes "$DE" | sed 's/^/la /'; notes "$1" | sed 's/^/ici /'; } | awk '$1 == "la" { la[$2] = 1; next } !($2 in la) { print $2, $3 }'
}
publier() {
	original "$1"
	n=$(nouveaux "$1")
	[ -n "$n" ] || { echo "Rien de neuf dans $1 : $DE a déjà tout."; return; }
	echo "À appliquer sur $DE :"
	echo "$n" | sed 's/^/  /'
	if [ "${2:-}" != --oui ]; then
		printf 'Écrivez oui pour continuer : '
		read -r r || r=''
		[ "$r" = oui ] || exit 1
	fi
	dans "$DE" sauvegarder
	numeros=$(echo "$n" | cut -d ' ' -f 1 | grep -E '^[0-9]+$' | sed "s/.*/'&'/" | paste -sd , -)
	# Tout passe, ou rien. Comme les migrations de la console : si une table est occupée, on renonce au bout de 8 secondes.
	{
		echo "begin; set local lock_timeout = '8s'; create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text); create temp table neufs(version text, statements text[], name text) on commit drop; copy neufs from stdin;"
		base "$1" -c "copy (select version, statements, name from supabase_migrations.schema_migrations where version in ($numeros)) to stdout" </dev/null
		echo '\.'
		# shellcheck disable=SC2016
		echo 'do $p$ declare r record; s text; begin for r in select * from neufs order by version loop foreach s in array r.statements loop execute s; end loop; insert into supabase_migrations.schema_migrations(version, statements, name) values (r.version, r.statements, r.name); end loop; end $p$;'
		echo "notify pgrst, 'reload schema'; commit;"
	} | base "$DE" || stop "un changement ne passe pas sur $DE : rien n'a été appliqué"
	echo "C'est en place sur $DE."
	echo "Les fonctions, elles, se publient à part : elles sont dans $P/$1/supabase/volumes/functions"
}
retirer() { # rien n'est effacé : tout le dossier part de côté, la personne l'efface quand elle veut
	[ "$1" != principal ] || stop "le premier projet ne se retire pas ainsi"
	existe "$1"
	if [ "${2:-}" != --oui ]; then
		printf 'Le projet %s ne répondra plus. Sa base et ses fichiers seront mis de côté sur ce serveur. Réécrivez son nom pour continuer : ' "$1"
		read -r r || r=''
		[ "$r" = "$1" ] || exit 1
	fi
	dans "$1" sauvegarder
	rm -f "$R/sites/projet-$1.caddy" "/etc/cron.d/millions-$1"
	dans principal sites >/dev/null || true
	[ ! -d /run/systemd/system ] || systemctl disable --now -q "millions-ouvrier-$1.path" 2>/dev/null || true
	rm -f "/etc/systemd/system/millions-ouvrier-$1.path" "/etc/systemd/system/millions-ouvrier-$1.service"
	(cd "$P/$1/supabase" && docker compose down --remove-orphans >/dev/null 2>&1)
	docker image rm "millions-$1-console:local" >/dev/null 2>&1 || true
	mkdir -p "$R/retires"
	chmod 700 "$R/retires"
	cote=$R/retires/$1-$(date +%Y%m%d-%H%M%S)
	mv "$P/$1" "$cote"
	echo "Retiré, et sa mémoire est libérée. Tout est gardé dans $cote ($(du -sh "$cote" | cut -f 1)) : effacez ce dossier quand vous êtes sûr."
}
case "${1:-liste}" in
	liste) liste ;;
	--tableau) liste --tableau ;;
	creer) shift; creer "$@" ;;
	changements)
		original "${2:?indiquez le projet}"
		n=$(nouveaux "$2")
		if [ -n "$n" ]; then echo "$n"; else echo "Rien de neuf dans $2 : $DE a déjà tout."; fi
		;;
	publier) publier "${2:?indiquez le projet}" "${3:-}" ;;
	retirer) retirer "${2:?indiquez le projet}" "${3:-}" ;;
	*) stop "millions projet creer, changements, publier ou retirer. Détail : millions aide" ;;
esac
