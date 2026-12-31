#!/bin/sh
# 250 visiteurs sur une vraie installation : une page et trois lectures dans la base chacun, toutes les 1 à 3 secondes.
# À lancer depuis /opt/millions, avec le chemin du projet : sh essais/mesure.sh <projet> <node>
set -eu
PROJET=$1
NODE=${2:-node}
cle=$(sed -n 's/^SUPABASE_PUBLISHABLE_KEY=//p' .env | tr -d "\"'")
docker compose exec -T db psql -q -U postgres -d postgres <<'S'
create table if not exists public.charge(id int primary key, nom text, detail jsonb);
insert into public.charge select g, 'projet ' || g, jsonb_build_object('scene', g % 50, 'texte', repeat('x', 200)) from generate_series(1, 20000) g on conflict do nothing;
alter table public.charge enable row level security;
drop policy if exists tous on public.charge;
create policy tous on public.charge for select using (true);
grant select on public.charge to anon;
notify pgrst, 'reload schema';
S
mkdir -p www/essai
head -c 20000 /dev/urandom | base64 >www/essai/index.html
sed 's#www.monsite.fr#http://site.localhost#; s#/srv/monsite#/srv/essai#' sites/exemple.caddy.txt >sites/essai.caddy
sh run.sh restart caddy >/dev/null
sleep 5
echo "Machine : $(nproc) cœurs, $(free -m | awk '/^Mem/{print $2}') Mo"
echo "Mémoire prise au repos : $(free -m | awk '/^Mem/{print $3}') Mo"
API=http://api.localhost/rest/v1/charge
CLE=$cle "$NODE" "$PROJET/outils/charge.mjs" 250 40 http://site.localhost/ "$API?select=id,nom&limit=20" "$API?select=*&detail->>scene=eq.7&limit=20" "$API?id=eq.4242" >resultat-charge.txt 2>&1 &
p=$!
sleep 25
echo "Pendant la charge :"
docker stats --no-stream --format '{{.Name}} processeur {{.CPUPerc}} mémoire {{.MemUsage}}'
echo "Mémoire prise sous charge : $(free -m | awk '/^Mem/{print $3}') Mo"
code=0
wait $p || code=$?
cat resultat-charge.txt
exit $code
