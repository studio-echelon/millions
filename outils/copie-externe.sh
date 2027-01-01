#!/bin/sh
# millions copie UTILISATEUR@SERVEUR [PORT] : branche une copie ailleurs par SSH.
# millions copie                            : la lance maintenant.
# millions copie continu                    : le journal de la base, toutes les 10 secondes. Lancé chaque minute par cron.
# Là-bas, un dossier millions/ rangé comme ici : la base à quelques secondes près, les fichiers envoyés à une minute près,
# et le reste toutes les heures. Un autre projet de ce serveur a le sien : millions-NOM/.
# Les sauvegardes y tournent en plus : 24 heures, 7 jours, 12 mois.
# Il contient toutes vos clés : gardez cet endroit privé. Pour en repartir : installer.sh --reprendre.
set -eu
. "${MILLIONS_RACINE:-/opt/millions}/code/outils/commun.sh"
. "$R/code/outils/fonctions.sh"
umask 077
LA=millions$SUITE
if [ $# -gt 0 ] && [ "$1" != continu ]; then
	VERS=$1 PORT=${2:-22}
	echo "$VERS $PORT" | grep -Eq '^[A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.-]* [0-9]+$' || stop "attendu : millions copie utilisateur@serveur 23"
	CLE=/root/.ssh/id_ed25519
	[ -f $CLE ] || { mkdir -p /root/.ssh && chmod 700 /root/.ssh && ssh-keygen -q -t ed25519 -N '' -f $CLE; }
	if ! ssh -p "$PORT" -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new "$VERS" ls >/dev/null 2>&1; then
		echo "$VERS ne laisse pas encore entrer ce serveur. Une seule fois, tapez :"
		[ "${POUR:-copie}" != copie ] || echo "  Hetzner Storage Box : cat $CLE.pub | ssh -p $PORT $VERS install-ssh-key"
		echo "  Autre serveur       : ssh-copy-id -p $PORT $VERS"
		stop "puis relancez : millions ${POUR:-copie} $VERS $PORT"
	fi
	if ! rsync -e "ssh -p $PORT -o BatchMode=yes -o ConnectTimeout=15" "$VERS:" >/dev/null 2>&1; then
		# Un serveur neuf n'a pas toujours rsync. Un futur secours est à nous : on l'y pose.
		# shellcheck disable=SC2016
		[ "${POUR:-copie}" = secours ] && ssh -p "$PORT" -o BatchMode=yes "$VERS" 's=; [ "$(id -u)" = 0 ] || s="sudo -n"; $s apt-get update -qq && $s env DEBIAN_FRONTEND=noninteractive apt-get install -qq -y rsync' >/dev/null </dev/null ||
			stop "$VERS n'a pas rsync, qui fait la copie. Là-bas : apt-get install rsync. Puis relancez : millions ${POUR:-copie} $VERS $PORT"
	fi
	regler MILLIONS_COPIE_VERS "$VERS"
	regler MILLIONS_COPIE_PORT "$PORT"
	rm -f "$R/journaux/.remplace" "$R/journaux/.secours" "$R/sauvegardes/.secours"
	heures_de_copie
fi
VERS=$(valeur MILLIONS_COPIE_VERS) PORT=$(valeur MILLIONS_COPIE_PORT)
[ -n "$VERS" ] || stop "pas encore branchée. Par exemple : millions copie u123456@u123456.your-storagebox.de 23"
# Une seule connexion, gardée ouverte une minute : sinon, il en faudrait une toutes les dix secondes.
SORTE="ssh -p ${PORT:-22} -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ControlMaster=auto -o ControlPath=/run/millions-%C -o ControlPersist=70"
envoie() { rsync -a --no-owner --no-group -e "$SORTE" "$@" || [ $? = 24 ]; } # 24 : un fichier effacé pendant la copie
cd "$R"
# Le journal de la base. Là-bas, le dossier millions/ est fermé aux autres : dedans, ces fichiers-là restent lisibles,
# la base qui se refait ne tourne pas sous le même utilisateur. Les morceaux pas encore compressés attendent le tour suivant.
journal() { envoie --chmod=D755,F644 --exclude=.neuve --exclude='.[!.]*' --exclude='journal/????????????????????????' "$@" sauvegardes/continu/ "$VERS:$LA/sauvegardes/continu/" && touch journaux/.copie-continu; }
# Les fichiers envoyés par les visiteurs depuis le dernier passage, et leur type. La copie de l'heure, elle, compare tout.
recents() {
	[ -f journaux/.copie-fichiers ] || return 0
	touch -d '2 minutes ago' journaux/.copie-fichiers-neuf
	(cd supabase && find volumes/storage -type f -newer ../journaux/.copie-fichiers -print0) >journaux/.recents
	if [ -s journaux/.recents ]; then
		envoie --ignore-missing-args --files-from=journaux/.recents --from0 supabase/ "$VERS:$LA/supabase/" || return 1
		(cd supabase && xargs -0 getfattr -h -d -m '^user\.' <../journaux/.recents >>fichiers.recents 2>/dev/null) || true
		[ ! -s supabase/fichiers.recents ] || envoie supabase/fichiers.recents "$VERS:$LA/supabase/"
	fi
	mv journaux/.copie-fichiers-neuf journaux/.copie-fichiers
	# Les clés et l'équipe aussi : quelqu'un qu'on vient de retirer ne revient pas avec l'autre serveur.
	set -- supabase/.env
	for f in .equipe.json commandes.json; do [ ! -f "sauvegardes/$f" ] || set -- "$@" "sauvegardes/$f"; done
	envoie -R "$@" "$VERS:$LA/"
}
# Là-bas, c'est peut-être un serveur de secours (millions secours). Il dit où il en est, et un jour qu'il prend la suite :
# celui-ci ne doit alors plus rien écrire, ni ici ni là-bas.
relais_pris() {
	rsync -a -e "$SORTE" "$VERS:$LA/secours" journaux/.secours 2>/dev/null || return 1
	cp journaux/.secours journaux/.secours-vu
	chmod 644 journaux/.secours-vu
	mv -fT journaux/.secours-vu sauvegardes/.secours # la console le lit
	grep -Eq '^role=(demande|principal)' journaux/.secours
}
mot_de_secours() { date +%s >journaux/.mot && envoie journaux/.mot "$VERS:$LA/$1"; }
ceder() { # s'arrêter de servir, et donner les derniers changements s'il les attend
	if [ ! -f journaux/.remplace ]; then
		echo "$(date '+%d/%m/%Y à %H:%M') : $VERS prend la suite, ce serveur ne répond plus aux visiteurs"
		(cd supabase && docker compose stop caddy >/dev/null 2>&1)
		if grep -q '^role=demande' journaux/.secours && mot_de_secours secours-recu; then
			t=$(date +%s) essais=0
			until [ "$(sed -n 's/^jusque=//p' sauvegardes/continu/etat)" -ge "$t" ] || [ $essais -ge 40 ]; do essais=$((essais + 1)); sleep 1; done
			(cd supabase && docker compose stop continu >/dev/null 2>&1)
			envoie --chmod=D755,F644 --exclude=.neuve --exclude='.[!.]*' sauvegardes/continu/ "$VERS:$LA/sauvegardes/continu/"
			recents
			(exec 9>journaux/.copie.verrou && flock -w 900 9 && le_reste)
			mot_de_secours secours-laisse
		fi
		touch journaux/.remplace
	fi
	(cd supabase && docker compose stop >/dev/null 2>&1)
}
le_reste() { # la dernière sauvegarde, les fichiers, les réglages, les clés
	dump=$(ls -1t sauvegardes/base-*.dump 2>/dev/null | head -n 1)
	[ -n "$dump" ] || stop "aucune sauvegarde à copier"

	# La dernière sauvegarde prend la case de son heure, et une fois par jour celle du jour et du mois.
	# Dans un dossier à root : celui des sauvegardes est à la console, qui pourrait y glisser un lien.
	D=journaux/.depart
	rm -rf "$D"
	mkdir -p "$D/sauvegardes"
	chmod 700 "$D" "$D/sauvegardes" # ces droits suivent là-bas. Et umask ne suffit pas quand le dossier du dessus a des droits par défaut (setfacl -d).
	deux() { ln "$1" "$2" 2>/dev/null || cp -P "$1" "$2"; } # cp : si ce dossier est sur un autre disque
	deux "$dump" "$D/sauvegardes/base-heure-$(date +%H).dump"
	jour=$(date +%F) avant=$(cat journaux/.copie-jour 2>/dev/null || true)
	[ "$avant" = "$jour" ] || deux "$dump" "$D/sauvegardes/base-jour-$(date +%u).dump"
	[ "${avant%-*}" = "${jour%-*}" ] || deux "$dump" "$D/sauvegardes/base-mois-$(date +%m).dump"
	envoie "$D/" "$VERS:$LA/"
	rm -rf "$D"

	# Ce qui ne tient pas dans la base : la clé du Vault, les utilisateurs SQL, le type de chaque fichier.
	cd supabase
	docker compose exec -T db cat /etc/postgresql-custom/pgsodium_root.key >coffre.cle 2>/dev/null </dev/null || rm -f coffre.cle
	docker compose exec -T db pg_dumpall -U supabase_admin --roles-only >roles.sql 2>/dev/null </dev/null || rm -f roles.sql
	getfattr -R -h -d -m '^user\.' volumes/storage >fichiers.attributs 2>/dev/null || true
	cd "$R"
	set -- supabase/.env supabase/.supabase-version supabase/volumes/storage supabase/volumes/functions sites www reglages code/VERSION
	for f in coffre.cle roles.sql fichiers.attributs; do [ ! -s "supabase/$f" ] || set -- "$@" "supabase/$f"; done
	[ ! -d sauvegardes/fonctions ] || set -- "$@" sauvegardes/fonctions
	for f in .equipe.json commandes.json .veille.json; do [ ! -f "sauvegardes/$f" ] || set -- "$@" "sauvegardes/$f"; done # ce que la console sait
	envoie -R "$@" "$VERS:$LA/"
	touch -d '2 minutes ago' journaux/.copie-fichiers # à partir de là, « recents » suffit jusqu'à la prochaine fois
	rm -f supabase/fichiers.recents
	# Les certificats HTTPS : un autre serveur reprend le nom sans attendre.
	(cd supabase && docker compose exec -T caddy tar -cf - -C /data caddy </dev/null 2>/dev/null) >"$D.tar" && envoie "$D.tar" "$VERS:$LA/certificats.tar" || true
	rm -f "$D.tar"
	# Une fois par heure, ce qui est trop vieux ici s'efface aussi là-bas. Jamais si rien n'est bon ici : ce serait vider la copie.
	if [ ! -f journaux/.remplace ] && ls sauvegardes/continu/*/base-*/fin >/dev/null 2>&1; then journal --delete-after; fi
	rm -f supabase/coffre.cle supabase/roles.sql supabase/fichiers.attributs
	echo "$jour" >journaux/.copie-jour
	mot_de_secours faite
}
if [ "${1:-}" = continu ]; then
	exec 8>"$R/journaux/.continu.verrou"
	flock -n 8 || exit 0
	premier=1
	fin=$(($(date +%s) + 50))
	while [ "$(date +%s)" -lt $fin ]; do
		if { [ $premier = 1 ] || [ -f journaux/.secours ]; } && relais_pris; then ceder; exit 0; fi
		if [ -f journaux/.remplace ]; then
			# Le second serveur ne répond pas, mais il a pris la suite : on ne se remet pas à servir pour autant.
			grep -q '^role=attente' journaux/.secours || { (cd supabase && docker compose stop >/dev/null 2>&1); exit 0; }
			rm -f journaux/.remplace
		fi
		{ journal && { [ $premier = 0 ] || recents; }; } 2>journaux/.copie-erreur || { echo "$(date '+%d/%m/%Y à %H:%M') : $(tail -n 1 journaux/.copie-erreur)"; exit 1; }
		premier=0
		sleep 10
	done
	exit 0
fi
exec 9>"$R/journaux/.copie.verrou"
flock -n 9 || { echo "Une copie tourne déjà."; exit 0; }
! relais_pris || stop "$VERS a pris la suite de ce serveur : on ne copie plus vers lui"
le_reste
# La veille regarde cette date. Le dossier appartient à la console : on y pose un fichier neuf, sans suivre un lien qui mènerait ailleurs.
touch journaux/.copie-externe
mv -fT journaux/.copie-externe sauvegardes/.copie-externe
echo "Copie faite vers $VERS le $(date '+%d/%m/%Y à %H:%M')"
