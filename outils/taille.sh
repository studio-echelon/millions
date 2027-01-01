#!/bin/sh
# Règle la base, l'API et le temps réel pour la taille de ce serveur.
# D'origine, Supabase garde les mêmes réglages sur toutes les machines : 128 Mo pour la base, 200 connectés en temps réel.
#   sh taille.sh DOSSIER   écrit DOSSIER/base.conf, et affiche les lignes à mettre dans le .env
#   sh taille.sh --ici     affiche « cœurs mémoire », pour savoir si le serveur a changé de taille
set -eu
mo=${MEMOIRE_MO:-$(awk '/MemTotal/ { print int($2 / 1024) }' /proc/meminfo)}
coeurs=${COEURS:-$(nproc)}
if [ "${1:-}" = --ici ]; then
	echo "$coeurs $mo"
	exit
fi
# À côté d'un autre site, Millions ne compte que sur sa part de la mémoire (PART, en %).
machine=$mo
mo=$((mo * ${PART:-100} / 100))
borne() { # borne VALEUR MIN MAX
	if [ "$1" -lt "$2" ]; then echo "$2"; elif [ "$1" -gt "$3" ]; then echo "$3"; else echo "$1"; fi
}

# La base. Le reste de Millions prend environ 2,5 Go : une petite machine garde les réglages d'origine, ou presque.
if [ "$mo" -lt 6000 ]; then
	partage=256 places=100 journal=1GB
else
	partage=$(borne $((mo / 4)) 1024 16384)
	places=$(borne $((100 + coeurs * 20)) 160 400)
	journal=4GB
fi
mkdir -p "$1"
# Écrit sur place : la base lit ce fichier-là, pas celui qui prendrait son nom.
cat >"$1/base.conf" <<C
# taille $coeurs $machine
# Écrit par Millions pour $coeurs cœurs et $mo Mo, refait par « millions taille ».
# Pour vos propres réglages : reglages/perso.conf, lu après celui-ci.
shared_buffers = ${partage}MB
effective_cache_size = $((mo / 2))MB
max_connections = $places
work_mem = $(borne $((mo / 4 / places)) 4 64)MB
maintenance_work_mem = $(borne $((mo / 16)) 64 2048)MB
max_wal_size = $journal
checkpoint_completion_target = 0.9
# Disques SSD : lire au hasard coûte presque comme lire à la suite.
random_page_cost = 1.1
effective_io_concurrency = 200
max_worker_processes = $((coeurs + 8))
max_parallel_workers = $coeurs
# Ces préparatifs coûtent plus que les petites requêtes d'un site.
jit = off
# Grosses tables : ménage et statistiques dès 5 % de changements, pas 20 %.
autovacuum_vacuum_scale_factor = 0.05
autovacuum_vacuum_insert_scale_factor = 0.05
autovacuum_analyze_scale_factor = 0.02
autovacuum_vacuum_cost_limit = 1000
C
[ -f "$1/perso.conf" ] || cat >"$1/perso.conf" <<'C'
# Vos réglages à vous pour PostgreSQL, un par ligne. Ils passent après ceux de Millions, qui n'y touche jamais.
# Ensuite : millions redemarrer db
C
chmod 644 "$1/base.conf" "$1/perso.conf"

# L'API et le temps réel. 10 000 connectés : au-delà, c'est la porte d'entrée de Supabase qui refuse.
gens=$(borne "$mo" 1000 10000)
cat <<E
MILLIONS_API_CONNEXIONS=$(borne $((coeurs * 6)) 10 100)
MILLIONS_DIRECT_GENS=$gens
MILLIONS_DIRECT_MESSAGES=$((coeurs * 5000))
MILLIONS_DIRECT_OCTETS=$((coeurs * 10000000))
MILLIONS_DIRECT_ARRIVEES=$(borne $((coeurs * 250)) 500 4000)
E
