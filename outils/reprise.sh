# Remet Millions debout à partir d'une copie. Partagé par installer.sh (serveur perdu) et secours.sh (serveur de secours) ;
# à lancer depuis supabase/, après commun.sh.
. "$R/code/outils/reconstruire.sh"
DATA=$R/supabase/volumes/db/data
poser_coffre() { # la clé du Vault, pour la base pas encore allumée : sans elle, ses secrets seraient illisibles
	[ ! -s "$1" ] || docker compose run -T --rm --no-deps --entrypoint sh db -c 'cat >/etc/postgresql-custom/pgsodium_root.key' <"$1"
}
attributs() { # attributs DOSSIER : le type de chaque fichier. Un fichier effacé entre-temps n'arrête rien.
	for f in "$1/fichiers.attributs" "$1/fichiers.recents"; do [ ! -s "$f" ] || setfattr -h --restore="$f" 2>/dev/null || true; done
}
# rallumer DOSSIER : tout démarre. $R/.repris nomme la sauvegarde qui revient si le journal ne suffit pas ;
# $R/.refaite dit que la base est déjà là, rejouée changement par changement.
rallumer() {
	C=$1/sauvegardes/continu
	if [ -f "$R/.repris" ] && [ ! -f "$R/.refaite" ] && [ -n "$1" ] && [ -z "$(ls -A "$DATA" 2>/dev/null)" ]; then
		j=$(champ_etat "$C" jusque)
		if [ "${j:-0}" -ge "$(stat -c %Y "$R/sauvegardes/$(cat "$R/.repris")")" ]; then
			echo "  Retour de la base, changement par changement"
			docker compose create db >/dev/null 2>&1
			poser_coffre coffre.cle
			rm -rf "$DATA.neuve"
			if erreur=$(reconstruire "$C" fin "$DATA.neuve"); then
				rm -rf "$DATA"
				mv "$DATA.neuve" "$DATA"
				touch "$R/.refaite"
			else
				rm -rf "$DATA.neuve"
				echo "  Le journal ne suffit pas ($erreur). La dernière sauvegarde prend la suite." >&2
			fi
		fi
	fi
	if [ -s "$1/certificats.tar" ] && [ -f "$R/.repris" ]; then docker compose run -T --rm --no-deps --entrypoint tar caddy -xf - -C /data <"$1/certificats.tar" || true; fi
	docker compose up -d --wait --wait-timeout 900 --remove-orphans
	docker compose exec -T console node porte.mjs </dev/null
	if [ -f "$R/.refaite" ]; then
		rm -f "$R/.repris" "$R/.refaite" coffre.cle roles.sql fichiers.attributs fichiers.recents "$R/sauvegardes/.prochaine"
	elif [ -f "$R/.repris" ]; then
		echo "  Retour de la base depuis la copie"
		if [ -s coffre.cle ]; then
			docker compose exec -T db sh -c 'cat >/etc/postgresql-custom/pgsodium_root.key' <coffre.cle
			docker compose restart db
			docker compose up -d --wait --wait-timeout 300
		fi
		[ ! -s roles.sql ] || docker compose exec -T db psql -Xq -U supabase_admin -d postgres <roles.sql >/dev/null 2>&1 || true
		sh "$R/code/outils/restaurer.sh" "$(cat "$R/.repris")" --oui --sans-copie # celle-là et pas « la dernière »
		rm -f "$R/.repris" coffre.cle roles.sql fichiers.attributs fichiers.recents
	fi
	docker compose exec -T sauvegarde sh /sauvegarde.sh une </dev/null >/dev/null || echo "La première sauvegarde a raté, elle sera retentée. Pour voir pourquoi : millions" >&2
}
