#!/bin/sh
# Copie une base Supabase vers celle-ci. Lancé par sauvegarde.sh quand la console dépose le fichier .transfert.
# L'ancienne base est seulement lue. Ici, rien n'est supprimé : on ajoute, et on met à jour les lignes de même clé.
# Peut être relancé autant de fois qu'on veut.
cd /sauvegardes || exit 1
umask 077
export LC_ALL=C PGCLIENTENCODING=UTF8
US=$(printf '\037')
{ read -r MODE; read -r H; read -r P; read -r N; IFS= read -r M; read -r B; } <.transfert
rm -f /sauvegardes/.transfert
T=$(mktemp -d)
trap 'rm -rf "${T:?}"' EXIT

ancienne() { PGHOST="$H" PGPORT="$P" PGUSER="$N" PGPASSWORD="$M" PGDATABASE="$B" PGSSLMODE="${TRANSFERT_SSL:-require}" PGCONNECT_TIMEOUT=15 "$@"; }
lire() { printf 'set default_transaction_read_only = on;\n%s;\n' "$1" | ancienne psql -XqAt -F "$US" -v ON_ERROR_STOP=1 -f -; }
ecrire() { psql -Xq -v VERBOSITY=verbose "$@"; } # continue après une erreur, le tri se fait dans remarques
publie() { chown 1000:1000 "$1" && mv "$1" "$2"; }
etat() { printf '%s\037%s\037%s\037%s\n' "$1" "$2" "$3" "$4" >.te && publie .te .transfert-etat; }
rate() { etat erreur 0 0 "$(echo "$1" | tr '\n\037' '  ' | cut -c1-400)"; echo "Transfert arrêté : $1" >&2; exit 1; }
# Ce qui existe déjà ici n'est pas une erreur, le reste est montré dans la console.
remarques() { grep 'ERROR:' "$1" | grep -vE 'ERROR: +(42P07|42710|42723|42P06|42P16|42701):' | sed 's/^.*ERROR: *[0-9A-Z]*: *//' | sort -u >>.tr; }

INTERNES="auth storage realtime _realtime _analytics _supabase supabase_functions supabase_migrations extensions graphql graphql_public vault pgsodium pgsodium_masks pgbouncer net cron pgtle pgmq_public repack"
LISTE="'pg_catalog','information_schema'"
for s in $INTERNES; do LISTE="$LISTE,'$s'"; done
AMOI="n.nspname not in ($LISTE) and n.nspname not like 'pg\\_%'"

rm -f /sauvegardes/.transfert-tables
: >.tr
etat sauvegarde 0 0 ''
sh "${SAUVEGARDE:-/sauvegarde.sh}" une >/dev/null 2>&1 || rate "La sauvegarde de départ a raté, rien n'a été touché."

etat structure 0 0 ''
{
	for s in $INTERNES; do echo "exclude schema \"$s\""; done
	psql -XqAt -c "select format('exclude table \"%s\".\"%s\"', replace(n.nspname,'\"','\"\"'), replace(c.relname,'\"','\"\"')) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and $AMOI"
} >"$T/filtre"
ancienne pg_dump --schema-only --no-owner --no-publications --no-subscriptions --filter="$T/filtre" 2>"$T/err" >"$T/brut.sql" || rate "$(cat "$T/err")"
# Les ouvertures automatiques des futures tables ne suivent pas : ici, une table neuve reste fermée à l'API.
sed '/^ALTER DEFAULT PRIVILEGES /d' "$T/brut.sql" >"$T/schema.sql"
PGUSER=postgres ecrire -f "$T/schema.sql" >/dev/null 2>"$T/err"
remarques "$T/err"
{
	echo 'set client_min_messages = error;'
	# Colonnes apparues depuis le dernier transfert.
	lire "select format('alter table %I.%I add column if not exists %I %s;', n.nspname, c.relname, a.attname, format_type(a.atttypid, a.atttypmod)) from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and not c.relispartition and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and $AMOI order by c.oid, a.attnum"
	# Vos déclencheurs sur les comptes et vos règles sur les fichiers vivent dans des schémas de Supabase.
	lire "select pg_get_triggerdef(t.oid) || ';' from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace x on x.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = p.pronamespace where not t.tgisinternal and x.nspname in ('auth','storage') and $AMOI"
	lire "select format('create policy %I on storage.%I as %s for %s to %s%s%s;', policyname, tablename, permissive, cmd, (select string_agg(quote_ident(r), ',') from unnest(roles) r), ' using (' || qual || ')', ' with check (' || with_check || ')') from pg_policies where schemaname = 'storage'"
	lire "select format('alter publication supabase_realtime add table %I.%I;', schemaname, tablename) from pg_publication_tables t join pg_publication p on p.pubname = t.pubname where t.pubname = 'supabase_realtime' and not p.puballtables"
} >"$T/suite.sql" 2>"$T/err" || rate "$(cat "$T/err")"
ecrire -f "$T/suite.sql" >/dev/null 2>"$T/err"
remarques "$T/err"

lire "copy (select n.nspname, c.relname, a.attname, a.attnum from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and ($AMOI or (n.nspname, c.relname) in (('auth','users'),('auth','identities'),('auth','mfa_factors'),('storage','buckets'))) and not exists (select from pg_depend d where d.objid = c.oid and d.deptype = 'e')) to stdout" >"$T/colonnes" 2>"$T/err" || rate "$(cat "$T/err")"
cat >"$T/plan.sql" <<'S'
create temp table _c(s text, t text, c text, n int);
\copy _c from pstdin
with k as (select _c.s, _c.t, _c.c, _c.n, r.oid, a.attidentity, exists (select from pg_index i where i.indrelid = r.oid and i.indisprimary and a.attnum = any(i.indkey)) cle, coalesce((select indnkeyatts from pg_index i where i.indrelid = r.oid and i.indisprimary), 0) ncle
  from _c left join pg_namespace n on n.nspname = _c.s left join pg_class r on r.relnamespace = n.oid and r.relname = _c.t and r.relkind in ('r','p') left join pg_attribute a on a.attrelid = r.oid and a.attname = _c.c and not a.attisdropped and a.attgenerated = '')
select format('%I.%I', s, t), max(oid) is not null,
  string_agg(quote_ident(c), ',' order by n) filter (where attidentity is not null),
  case when count(*) filter (where cle) = max(ncle) and max(ncle) > 0 then string_agg(format('t.%I=_h.%I', c, c), ' and ' order by n) filter (where cle) end,
  string_agg(format('%I=_h.%I', c, c), ',' order by n) filter (where not cle and attidentity = ''),
  string_agg(format('t.%I', c), ',' order by n) filter (where attidentity is not null),
  string_agg(format('_h.%I', c), ',' order by n) filter (where attidentity is not null)
from k group by s, t order by s <> 'auth', s <> 'storage', s, t;
S
psql -XqAt -F "$US" -v ON_ERROR_STOP=1 -f "$T/plan.sql" <"$T/colonnes" >"$T/plan" 2>"$T/err" || rate "$(cat "$T/err")"

total=$(($(wc -l <"$T/plan")))
fait=0
: >.tt
verse() { # verse maj|garder : une table, dans une seule transaction
	{
		echo 'begin; set local session_replication_role = replica;'
		echo "create temp table _h on commit drop as select $cols from $table with no data;"
		echo '\copy _h from pstdin'
		echo 'analyze _h;'
		if [ -n "$cle" ]; then
			[ "$1" = maj ] && [ -n "$sets" ] && echo "update $table t set $sets from _h where $cle;"
			echo "insert into $table ($cols) overriding system value select $cols from _h on conflict do nothing;"
			echo "select (select count(*) from _h), (select count(*) from _h where not exists (select 1 from $table t where $cle));"
		else
			echo "insert into $table ($cols) overriding system value select $cols from _h where not exists (select 1 from $table t where row($tcols)::text = row($hcols)::text);"
			echo "select (select count(*) from _h), (select count(*) from _h where not exists (select 1 from $table t where row($tcols)::text = row($hcols)::text));"
		fi
		echo 'commit;'
	} >"$T/verse.sql"
	rm -f "$T/coupe"
	{ lire "copy (select $cols from only $table) to stdout" 2>"$T/err-lire" || : >"$T/coupe"; } | psql -XqAt -F "$US" -v ON_ERROR_STOP=1 -f "$T/verse.sql" >"$T/compte" 2>"$T/err" || return 1
	[ ! -f "$T/coupe" ] || { cp "$T/err-lire" "$T/err"; return 1; }
}
while IFS="$US" read -r table ici cols cle sets tcols hcols <&4; do
	etat donnees "$fait" "$total" "$table"
	note=
	if [ "$ici" != t ]; then
		compte="0${US}0"
		note="absente ici, sa structure n'a pas pu être créée"
	elif verse "$MODE"; then
		compte=$(cat "$T/compte")
	elif [ "$MODE" = maj ] && verse garder; then
		compte=$(cat "$T/compte")
		note='lignes déjà ici laissées telles quelles'
	else
		compte="0${US}0"
		note=$(grep -m1 -E 'ERROR|error|FATAL' "$T/err" | sed 's/^.*ERROR: *//' | tr '\037' ' ' | cut -c1-300)
		note="échec : ${note:-lecture interrompue}"
	fi
	printf '%s\037%s\037%s\n' "$table" "$compte" "$note" >>.tt
	fait=$((fait + 1))
done 4<"$T/plan"

etat finition "$total" "$total" ''
{
	echo 'set client_min_messages = error;'
	# Les compteurs avancent, jamais en arrière.
	lire "select format('select setval(%L, greatest(%s, (select last_value from %I.%I)));', quote_ident(n.nspname) || '.' || quote_ident(s.sequencename), s.last_value, n.nspname, s.sequencename) from pg_sequences s join pg_namespace n on n.nspname = s.schemaname where s.last_value is not null and $AMOI" 2>/dev/null
	psql -XqAt -c "select format('refresh materialized view %I.%I;', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'm' and $AMOI"
	echo "analyze; notify pgrst, 'reload schema';"
} >"$T/fin.sql"
ecrire -f "$T/fin.sql" >/dev/null 2>"$T/err"
remarques "$T/err"
publie .tt .transfert-tables
publie .tr .transfert-remarques
etat ok "$total" "$total" ''
echo "Transfert terminé : $total tables"
