#!/bin/sh
# Un serveur resté sur la version publiée passe à celle-ci, sans rien perdre.
# Sur une machine d'essai seulement : sudo sh essais/depuis.sh <dossier de l'ancienne version> <dossier du projet>
set -eu
ANCIEN=$1
PROJET=$2
S=/opt/millions/supabase
base() { (cd "$S" && docker compose exec -T db psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d postgres "$@" </dev/null); }
# Certaines machines de GitHub occupent 127.0.0.2:443 : l'ancienne version écoute donc ici 127.0.0.1, comme la nouvelle avec --local.
sed -i 's/"80:80"/"127.0.0.1:80:80"/; s/"443:443/"127.0.0.1:443:443/' "$ANCIEN/serveur/docker-compose.millions.yml"
sed -i "s/pris=\$(ss -ltnp/pris=\$(: ss -ltnp/" "$ANCIEN/installer.sh"
echo "Installation de la version $(sed -n 's/^ *"version": "\(.*\)".*/\1/p' "$ANCIEN/.claude-plugin/plugin.json")"
sh "$ANCIEN/installer.sh" --local --discret >/dev/null 2>&1 || { echo "l'ancienne version ne s'installe pas"; exit 1; }
base -c "create table public.garde(id int primary key, mot text); insert into public.garde select g, 'mot ' || g from generate_series(1, 5000) g"
echo "Avant : $(base -c "select count(*), md5(string_agg(mot, ',' order by id)) from public.garde"), base à $(base -c 'show shared_buffers')"
avant=$(base -c "select count(*), md5(string_agg(mot, ',' order by id)) from public.garde")
echo 'MILLIONS_ECOUTE=127.0.0.1:' >>"$S/.env"
# Une version cassée d'abord : l'ancienne doit revenir, réseau compris.
cp -r "$PROJET" /tmp/casse
echo "throw new Error('cassée exprès');" >>/tmp/casse/console/serveur.mjs
if sh /tmp/casse/installer.sh >/tmp/casse.log 2>&1; then echo "une version cassée a été acceptée"; exit 1; fi
grep -q 'ancienne version est revenue' /tmp/casse.log || { tail -n 20 /tmp/casse.log; echo "l'ancienne version n'est pas revenue"; exit 1; }
millions >/dev/null || { millions; echo "l'ancienne version est revenue abîmée"; exit 1; }
[ "$(base -c "select count(*), md5(string_agg(mot, ',' order by id)) from public.garde")" = "$avant" ] || { echo "des données ont changé"; exit 1; }
echo "Mise à jour ratée : l'ancienne version est revenue, mêmes données"
debut=$(date +%s)
sh "$PROJET/installer.sh" 2>&1 | tail -n 3
echo "Mise à jour en $(($(date +%s) - debut)) s"
millions
[ "$(base -c "select count(*), md5(string_agg(mot, ',' order by id)) from public.garde")" = "$avant" ] || { echo "des données ont changé"; exit 1; }
[ "$(base -c 'show shared_buffers')" != 128MB ] || { echo "la base n'a pas pris la taille du serveur"; exit 1; }
echo "Après : mêmes données, base à $(base -c 'show shared_buffers')"
