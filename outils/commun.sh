# Partagé par les scripts de ce dossier.
R=${MILLIONS_RACINE:-/opt/millions}
stop() { echo "Erreur : $*" >&2; exit 1; }
cd "$R/supabase" 2>/dev/null || stop "Millions n'est pas installé dans $R"
valeur() { sed -n "s/^$1=//p" .env | head -n 1 | tr -d "\r\"'"; }
regler() { # regler NOM valeur : remplace la ligne du .env, ou l'ajoute
	(
		umask 077
		NOM=$1 VAL=$2 awk 'BEGIN { n = ENVIRON["NOM"] "="; v = ENVIRON["VAL"] } index($0, n) == 1 { if (!f) print n v; f = 1; next } { print } END { if (!f) print n v }' .env >.env.neuf
		cat .env.neuf >.env
		rm -f .env.neuf
	)
}
