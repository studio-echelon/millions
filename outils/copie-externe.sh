#!/bin/sh
# millions copie UTILISATEUR@SERVEUR [PORT] : branche une copie ailleurs par SSH, toutes les heures.
# millions copie                            : la lance maintenant.
# Là-bas, un dossier millions/ rangé comme ici. Les sauvegardes y tournent : 24 heures, 7 jours, 12 mois.
# Il contient toutes vos clés : gardez cet endroit privé. Pour en repartir : installer.sh --reprendre.
set -eu
. "${MILLIONS_RACINE:-/opt/millions}/code/outils/commun.sh"
umask 077
if [ $# -gt 0 ]; then
	VERS=$1 PORT=${2:-22}
	echo "$VERS $PORT" | grep -Eq '^[A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.-]* [0-9]+$' || stop "attendu : millions copie utilisateur@serveur 23"
	CLE=/root/.ssh/id_ed25519
	[ -f $CLE ] || { mkdir -p /root/.ssh && ssh-keygen -q -t ed25519 -N '' -f $CLE; }
	if ! ssh -p "$PORT" -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new "$VERS" ls >/dev/null 2>&1; then
		echo "$VERS ne laisse pas encore entrer ce serveur. Une seule fois, tapez :"
		echo "  Hetzner Storage Box : cat $CLE.pub | ssh -p $PORT $VERS install-ssh-key"
		echo "  Autre serveur       : ssh-copy-id -p $PORT $VERS"
		stop "puis relancez : millions copie $VERS $PORT"
	fi
	regler MILLIONS_COPIE_VERS "$VERS"
	regler MILLIONS_COPIE_PORT "$PORT"
	printf 'PATH=/usr/local/bin:/usr/bin:/bin\n20 * * * * root millions copie >>%s/journaux/copie.log 2>&1\n' "$R" >/etc/cron.d/millions
	chmod 644 /etc/cron.d/millions
fi
VERS=$(valeur MILLIONS_COPIE_VERS) PORT=$(valeur MILLIONS_COPIE_PORT)
[ -n "$VERS" ] || stop "pas encore branchée. Par exemple : millions copie u123456@u123456.your-storagebox.de 23"
exec 9>"$R/journaux/.copie.verrou"
flock -n 9 || { echo "Une copie tourne déjà."; exit 0; }
SORTE="ssh -p ${PORT:-22} -o BatchMode=yes -o ConnectTimeout=20"
envoie() { rsync -a --no-owner --no-group -e "$SORTE" "$@" "$VERS:millions/" || [ $? = 24 ]; } # 24 : un fichier effacé pendant la copie
cd "$R"
dump=$(ls -1t sauvegardes/base-*.dump 2>/dev/null | head -n 1)
[ -n "$dump" ] || stop "aucune sauvegarde à copier"

# La dernière sauvegarde prend la case de son heure, et une fois par jour celle du jour et du mois.
D=sauvegardes/.depart
rm -rf "$D"
mkdir -p "$D/sauvegardes"
ln "$dump" "$D/sauvegardes/base-heure-$(date +%H).dump"
jour=$(date +%F) avant=$(cat journaux/.copie-jour 2>/dev/null || true)
[ "$avant" = "$jour" ] || ln "$dump" "$D/sauvegardes/base-jour-$(date +%u).dump"
[ "${avant%-*}" = "${jour%-*}" ] || ln "$dump" "$D/sauvegardes/base-mois-$(date +%m).dump"
envoie "$D/"
rm -rf "$D"

# Ce qui ne tient pas dans la base : la clé du Vault, les utilisateurs SQL, le type de chaque fichier.
cd supabase
docker compose exec -T db cat /etc/postgresql-custom/pgsodium_root.key >coffre.cle 2>/dev/null </dev/null || rm -f coffre.cle
docker compose exec -T db pg_dumpall -U supabase_admin --roles-only >roles.sql 2>/dev/null </dev/null || rm -f roles.sql
getfattr -R -h -d -m '^user\.' volumes/storage >fichiers.attributs 2>/dev/null || true
cd "$R"
set -- supabase/.env supabase/.supabase-version supabase/volumes/storage supabase/volumes/functions sites www reglages
for f in coffre.cle roles.sql fichiers.attributs; do [ ! -s "supabase/$f" ] || set -- "$@" "supabase/$f"; done
envoie -R "$@"
rm -f supabase/coffre.cle supabase/roles.sql supabase/fichiers.attributs
echo "$jour" >journaux/.copie-jour
# La veille regarde cette date. Le dossier appartient à la console : on y pose un fichier neuf, sans suivre un lien qui mènerait ailleurs.
touch journaux/.copie-externe
mv -fT journaux/.copie-externe sauvegardes/.copie-externe
echo "Copie faite vers $VERS le $(date '+%d/%m/%Y à %H:%M')"
