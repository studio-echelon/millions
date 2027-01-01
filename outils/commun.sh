# Partagé par les scripts de ce dossier.
R=${MILLIONS_RACINE:-/opt/millions}
stop() { echo "Erreur : $*" >&2; exit 1; }
cd "$R/supabase" 2>/dev/null || stop "Millions n'est pas installé dans $R"
# Un projet de plus sur le même serveur vit dans projets/NOM, rangé comme le premier : « millions -p NOM … ».
# shellcheck disable=SC2034
case "$R" in */projets/*) SUITE=-${R##*/} COMMANDE="millions -p ${R##*/}" ;; *) SUITE='' COMMANDE=millions ;; esac
valeur() { sed -n "s/^$1=//p" .env | head -n 1 | tr -d "\r\"'"; }
regler() { # regler NOM valeur : remplace la ligne du .env, ou l'ajoute
	# Tout ou rien : ce fichier porte toutes les clés, un disque plein ou une coupure ne doit pas l'abîmer.
	(
		umask 077
		NOM=$1 VAL=$2 awk 'BEGIN { n = ENVIRON["NOM"] "="; v = ENVIRON["VAL"] } index($0, n) == 1 { if (!f) print n v; f = 1; next } { print } END { if (!f) print n v }' .env >.env.neuf &&
			[ "$(wc -l <.env.neuf)" -ge "$(grep -vc "^$1=" .env)" ] && grep -q "^$1=" .env.neuf
	) || { rm -f .env.neuf; stop "réglage non écrit, rien n'a changé. Disque plein ? Regardez : millions"; }
	sync .env.neuf 2>/dev/null || true
	mv .env.neuf .env
}
