#!/bin/sh
# Copie une base Supabase vers celle-ci. Lancé par sauvegarde.sh quand la console dépose le fichier .transfert.
# L'ancienne base est seulement lue. Ici, rien n'est supprimé : on ajoute, et on met à jour les lignes de même clé.
# Peut être relancé autant de fois qu'on veut.
# On ne fait pas confiance à l'autre base : ses textes passent par psql sous \restrict (aucune commande \), et ses définitions
# et ses données entrent avec « postgres », jamais avec le superutilisateur. Une contrainte piégée là-bas ne commande donc rien ici.
# Première ligne de .transfert : maj, garder, doublon (ne prend que ce qui a changé, puis compare) ou copie (doublon qui efface aussi).
cd /sauvegardes || exit 1
umask 077
export LC_ALL=C PGCLIENTENCODING=UTF8
US=$(printf '\037')
{ read -r MODE; read -r H; read -r P; read -r N; IFS= read -r M; read -r B; } <.transfert
rm -f /sauvegardes/.transfert
T=$(mktemp -d)
trap 'rm -rf "${T:?}"' EXIT

dit() { printf '%s\n' "$1"; } # « echo » de certains shells s'arrête à \c
# Chez Supabase, on vérifie que c'est bien Supabase qui répond : sans ça, quelqu'un sur le trajet pourrait prendre le mot de passe.
SSL=${TRANSFERT_SSL:-require} CA=
case "$SSL $H" in 'require '*.supabase.co | 'require '*.supabase.com) SSL=verify-full CA=${SUPABASE_CA:-/supabase-ca.crt} ;; esac
ancienne() { PGHOST="$H" PGPORT="$P" PGUSER="$N" PGPASSWORD="$M" PGDATABASE="$B" PGSSLMODE="$SSL" PGSSLROOTCERT="$CA" PGOPTIONS='' PGCONNECT_TIMEOUT=15 "$@"; }
maitre() { PGUSER=$MAITRE PGOPTIONS='-c search_path=pg_catalog' "$@"; } # le superutilisateur, seulement pour les tables de Supabase, et sourd aux fonctions de la base
verrou() { printf '\\restrict %s\n' "$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"; }
# « row_security = off » : un compte Supabase bridé échoue franchement, au lieu de ne montrer qu'une partie des lignes sans le dire.
lire() { printf 'set default_transaction_read_only = on; set statement_timeout = 0; set row_security = off;\n%s;\n' "$1" | ancienne psql -XqAt -F "$US" -v ON_ERROR_STOP=1 -f -; }
ecrire() { psql -Xq -v VERBOSITY=verbose "$@"; } # continue après une erreur, le tri se fait dans remarques
publie() { chown 1000:1000 "$1" && mv "$1" "$2"; }
etat() { printf '%s\037%s\037%s\037%s\n' "$1" "$2" "$3" "$4" >.te && publie .te .transfert-etat; }
rate() { etat erreur 0 0 "$(echo "$1" | tr '\n\037' '  ' | cut -c1-400)"; echo "Transfert arrêté : $1" >&2; exit 1; }
# Ce qui existe déjà ici n'est pas une erreur, le reste est montré dans la console.
# Les deux messages écartés viennent des rouages de Supabase, déjà en place ici : ils reviendraient à chaque transfert.
remarques() { grep 'ERROR:' "$1" | grep -vE 'ERROR: +(42P07|42710|42723|42P06|42P16|42701):|Non-superuser owned event trigger must execute|grant options cannot be granted back to your own grantor' | sed 's/^.*ERROR: *[0-9A-Z]*: *//' | sort -u >>.tr; }

INTERNES="auth storage realtime _realtime _analytics _supabase supabase_functions supabase_migrations extensions graphql graphql_public vault pgsodium pgsodium_masks pgbouncer net cron pgtle pgmq_public repack"
LISTE="'pg_catalog','information_schema'"
for s in $INTERNES; do LISTE="$LISTE,'$s'"; done
AMOI="n.nspname not in ($LISTE) and n.nspname not like 'pg\\_%'"
# Ce qui se compare d'une base à l'autre : le nom, puis l'empreinte de la définition.
OBJETS="select 'La fonction ' || format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) q, md5(concat_ws('|', regexp_replace(p.prosrc, '[[:space:]]+', '', 'g'), p.prosecdef, p.provolatile, p.proconfig::text)) d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prokind in ('f','p') and $AMOI and not exists (select from pg_depend x where x.objid = p.oid and x.deptype = 'e')
union all select 'La règle ' || format('%I sur %I.%I', policyname, schemaname, tablename), md5(regexp_replace(concat_ws('|', permissive, cmd, roles::text, qual, with_check), '[[:space:]]+', '', 'g')) from pg_policies join pg_namespace n on n.nspname = schemaname where $AMOI or schemaname = 'storage'
union all select 'L’index ' || format('%I.%I', n.nspname, c.relname), md5(pg_get_indexdef(i.indexrelid)) from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace where $AMOI
union all select 'Le déclencheur ' || format('%I sur %I.%I', t.tgname, n.nspname, c.relname), md5(pg_get_triggerdef(t.oid)) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and $AMOI"

rm -f /sauvegardes/.transfert-tables
: >.tr
SUIVI=
case "$MODE" in doublon | copie) SUIVI=oui ;; esac
etat sauvegarde 0 0 ''
# En doublon, les sauvegardes régulières suffisent après le premier passage.
[ -n "$SUIVI" ] && [ -f .doublon-tables ] || sh "${SAUVEGARDE:-/sauvegarde.sh}" une >/dev/null 2>&1 || rate "La sauvegarde de départ a raté, rien n'a été touché."

MAITRE=${PGUSER:-supabase_admin}
maitre psql -Xq -v ON_ERROR_STOP=1 -c 'grant set on parameter session_replication_role to postgres' >/dev/null 2>"$T/err" || rate "$(cat "$T/err")"
export PGUSER=postgres
verrou | psql -Xq -v ON_ERROR_STOP=1 >/dev/null 2>&1 || rate "psql est trop ancien pour lire une autre base sans risque. Mettez à jour : millions mettre-a-jour supabase"

etat structure 0 0 ''
{
	for s in $INTERNES; do echo "exclude schema \"$s\""; done
	psql -XqAt -c "select format('exclude table \"%s\".\"%s\"', replace(n.nspname,'\"','\"\"'), replace(c.relname,'\"','\"\"')) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and $AMOI"
} >"$T/filtre"
ancienne pg_dump --schema-only --no-owner --no-publications --no-subscriptions --filter="$T/filtre" 2>"$T/err" >"$T/brut.sql" || rate "$(cat "$T/err")"
# Les ouvertures automatiques des futures tables ne suivent pas : ici, une table neuve reste fermée à l'API.
sed '/^ALTER DEFAULT PRIVILEGES /d' "$T/brut.sql" >"$T/schema.sql"
ecrire -f "$T/schema.sql" >/dev/null 2>"$T/err"
remarques "$T/err"
{
	verrou
	echo 'set client_min_messages = error;'
	# Valeurs ajoutées à une liste de choix (enum).
	lire "select format('alter type %I.%I add value if not exists %L%s;', n.nspname, t.typname, e.enumlabel, ' after ' || quote_literal(lag(e.enumlabel) over (partition by t.oid order by e.enumsortorder))) from pg_enum e join pg_type t on t.oid = e.enumtypid join pg_namespace n on n.oid = t.typnamespace where $AMOI order by t.oid, e.enumsortorder" &&
	# Colonnes apparues depuis le dernier transfert, avec leur valeur par défaut. Si le défaut ne passe pas, la colonne vient quand même.
	lire "select format('do \$_\$ begin if to_regclass(%L) is not null and not exists (select from pg_attribute where attrelid = to_regclass(%L) and attname = %L and not attisdropped) then alter table %I.%I add column %I %s; %s end if; end \$_\$;', format('%I.%I', n.nspname, c.relname), format('%I.%I', n.nspname, c.relname), a.attname, n.nspname, c.relname, a.attname, format_type(a.atttypid, a.atttypmod) || case when a.attgenerated = 's' then ' generated always as (' || pg_get_expr(d.adbin, d.adrelid) || ') stored' when a.attidentity <> '' then ' generated by default as identity' else '' end, case when a.attgenerated = '' and d.adbin is not null then format('begin alter table %I.%I alter column %I set default %s; exception when others then null; end;', n.nspname, c.relname, a.attname, pg_get_expr(d.adbin, d.adrelid)) end) from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where c.relkind in ('r','p') and not c.relispartition and a.attnum > 0 and not a.attisdropped and $AMOI order by c.oid, a.attnum" &&
	# Une table protégée après coup là-bas l'est aussi ici. Jamais l'inverse.
	lire "select format('alter table if exists %I.%I enable row level security;', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and c.relrowsecurity and $AMOI" &&
	{ [ "$MODE" = garder ] || {
		# Index, règles et déclencheurs ajoutés à des tables déjà copiées. Ce qui existe ici n'est pas touché.
		lire "select pg_get_indexdef(i.indexrelid) || ';' from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and not c.relispartition and i.indisvalid and not exists (select from pg_constraint k where k.conindid = i.indexrelid and k.contype in ('p','u','x')) and $AMOI" &&
		lire "select format('create policy %I on %I.%I as %s for %s to %s%s%s;', policyname, schemaname, tablename, permissive, cmd, (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ',') from unnest(roles) r), ' using (' || qual || ')', ' with check (' || with_check || ')') from pg_policies join pg_namespace n on n.nspname = schemaname where $AMOI" &&
		lire "select pg_get_triggerdef(t.oid) || ';' from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and t.tgparentid = 0 and $AMOI"
	}; } &&
	# Vos déclencheurs sur les comptes et vos règles sur les fichiers vivent dans des schémas de Supabase.
	lire "select pg_get_triggerdef(t.oid) || ';' from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace x on x.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = p.pronamespace where not t.tgisinternal and x.nspname in ('auth','storage') and $AMOI" &&
	lire "select format('create policy %I on storage.%I as %s for %s to %s%s%s;', policyname, tablename, permissive, cmd, (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ',') from unnest(roles) r), ' using (' || qual || ')', ' with check (' || with_check || ')') from pg_policies where schemaname = 'storage'"
} >"$T/suite.sql" 2>"$T/err" || rate "$(cat "$T/err")"
lire "copy (select schemaname, tablename from pg_publication_tables t join pg_publication p on p.pubname = t.pubname where t.pubname = 'supabase_realtime' and not p.puballtables) to stdout" >"$T/direct" 2>"$T/err" || rate "$(cat "$T/err")"
# Les colonnes d'avant, pour savoir lesquelles sont neuves : leur « obligatoire » se pose après l'arrivée des données.
ICI_COLS="select format('%I.%I', n.nspname, c.relname), format('%I', a.attname) from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and a.attnum > 0 and not a.attisdropped and $AMOI"
psql -XqAt -F "$US" -c "$ICI_COLS" >"$T/cols-avant" 2>/dev/null || :
ecrire -f "$T/suite.sql" >/dev/null 2>"$T/err"
remarques "$T/err"
# Le temps réel : cette liste appartient au superutilisateur. Seuls des noms viennent de là-bas, et seules des tables d'ici y entrent.
cat >"$T/direct.sql" <<'S'
create temp table _d(s text, t text);
\copy _d from pstdin
select format('alter publication supabase_realtime add table %I.%I', n.nspname, c.relname) from _d join pg_namespace n on n.nspname = _d.s join pg_class c on c.relnamespace = n.oid and c.relname = _d.t and c.relkind in ('r','p') where not exists (select from pg_publication_rel r join pg_publication p on p.oid = r.prpubid where p.pubname = 'supabase_realtime' and r.prrelid = c.oid) \gexec
S
maitre psql -Xq -v VERBOSITY=verbose -f "$T/direct.sql" <"$T/direct" >/dev/null 2>"$T/err"
remarques "$T/err"
psql -XqAt -F "$US" -c "$ICI_COLS" 2>/dev/null | awk 'NR == FNR { vu[$0] = 1; next } !($0 in vu)' "$T/cols-avant" - >"$T/cols-neuves"

lire "copy (select n.nspname, c.relname, a.attname, a.attnum, a.attnotnull from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and ($AMOI or (n.nspname, c.relname) in (('auth','users'),('auth','identities'),('auth','mfa_factors'),('storage','buckets'))) and not exists (select from pg_depend d where d.objid = c.oid and d.deptype = 'e')) to stdout" >"$T/colonnes" 2>"$T/err" || rate "$(cat "$T/err")"
cat >"$T/plan.sql" <<'S'
create temp table _c(s text, t text, c text, n int, o bool);
\copy _c from pstdin
do $$ begin if exists (select from _c where concat(s, t, c) ~ '[[:cntrl:]]') then raise exception 'une table ou une colonne a un retour à la ligne dans son nom : renommez-la sur Supabase'; end if; end $$;
with k as (select _c.s, _c.t, _c.c, _c.n, r.oid, r.relkind, a.attidentity, exists (select from pg_index i where i.indrelid = r.oid and i.indisprimary and a.attnum = any(i.indkey)) cle, coalesce((select indnkeyatts from pg_index i where i.indrelid = r.oid and i.indisprimary), 0) ncle
  from _c left join pg_namespace n on n.nspname = _c.s left join pg_class r on r.relnamespace = n.oid and r.relname = _c.t and r.relkind in ('r','p') left join pg_attribute a on a.attrelid = r.oid and a.attname = _c.c and not a.attisdropped and a.attgenerated = '')
select format('%I.%I', s, t), max(oid) is not null,
  string_agg(quote_ident(c), ',' order by n) filter (where attidentity is not null),
  case when count(*) filter (where cle) = max(ncle) and max(ncle) > 0 then string_agg(format('t.%I=_h.%I', c, c), ' and ' order by n) filter (where cle) end,
  string_agg(format('%I=_h.%I', c, c), ',' order by n) filter (where not cle and attidentity <> 'a'),
  string_agg(format('t.%I', c), ',' order by n) filter (where attidentity is not null),
  string_agg(format('_h.%I', c), ',' order by n) filter (where attidentity is not null),
  string_agg(quote_ident(c), ',' order by n) filter (where cle),
  case when max(relkind::text) = 'r' then 'only ' else '' end,
  exists (select from pg_index i where i.indrelid = max(oid) and not i.indimmediate),
  case when s not in ('auth','storage') then string_agg(quote_ident(c), ', ' order by n) filter (where attidentity is null) end,
  exists (select from pg_attribute a where a.attrelid = max(oid) and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attname <> all (array_agg(c)))
from k group by s, t order by s <> 'auth', s <> 'storage', s, t;
S
psql -XqAt -F "$US" -v ON_ERROR_STOP=1 -f "$T/plan.sql" <"$T/colonnes" >"$T/plan" 2>"$T/err" || rate "$(cat "$T/err")"

total=$(($(wc -l <"$T/plan")))
fait=0
: >.tt
entre() { # ajoute les lignes de _h qui ne sont pas ici. « on conflict » refuse les tables dont une règle d'unicité est différée.
	if [ "$differe" = t ]; then dit "insert into $table ($cols) overriding system value select $cols from _h where not exists (select 1 from $seul$table t where $cle);"
	else dit "insert into $table ($cols) overriding system value select $cols from _h on conflict do nothing;"; fi
}
# Les tables des comptes et des fichiers sont à Supabase : il y faut le superutilisateur. Les vôtres s'en passent.
charge() { case "$table" in auth.* | storage.*) maitre "$@" ;; *) "$@" ;; esac; }
verse() { # verse maj|garder : une table, dans une seule transaction
	{
		dit 'begin; set local session_replication_role = replica;'
		dit "create temp table _h on commit drop as select $cols from $table with no data;"
		dit '\copy _h from pstdin'
		dit 'analyze _h;'
		if [ -n "$cle" ]; then
			[ "$1" = maj ] && [ -n "$sets" ] && dit "update $seul$table t set $sets from _h where $cle;"
			entre
			dit "select (select count(*) from _h), (select count(*) from _h where not exists (select 1 from $seul$table t where $cle));"
		else
			dit "insert into $table ($cols) overriding system value select $cols from _h where not exists (select 1 from $seul$table t where row($tcols)::text = row($hcols)::text);"
			dit "select (select count(*) from _h), (select count(*) from _h where not exists (select 1 from $seul$table t where row($tcols)::text = row($hcols)::text));"
		fi
		dit 'commit;'
	} >"$T/verse.sql"
	rm -f "$T/coupe"
	{ lire "copy (select $cols from only $table) to stdout" 2>"$T/err-lire" || : >"$T/coupe"; } | charge psql -XqAt -F "$US" -v ON_ERROR_STOP=1 -f "$T/verse.sql" >"$T/compte" 2>"$T/err" || return 1
	[ ! -f "$T/coupe" ] || { cp "$T/err-lire" "$T/err"; return 1; }
}
# --- Le doublon ---
# Même écriture des dates et des nombres des deux côtés, sinon les empreintes ne se comparent pas.
FORMES="set statement_timeout = 0; set timezone = 'UTC'; set datestyle = 'ISO, MDY'; set intervalstyle = 'postgres'; set extra_float_digits = 1; set bytea_output = 'hex';"
source_sql() { # l'empreinte de la table et ses lignes, prises au même instant
	dit "set default_transaction_read_only = on; set row_security = off; $FORMES begin isolation level repeatable read;"
	dit "select txid_snapshot_xmin(txid_current_snapshot()), count(*), coalesce(sum(hashtextextended(row($cols)::text, 0)), 0) from only $table;"
	case "$1" in
	delta) dit "copy (select $cols from only $table where age(xmin) <= age('$((vxmin % 4294967296))'::xid)) to stdout;" ;;
	cles) dit "copy (select $kcols from only $table) to stdout;" ;;
	*) dit "copy (select $cols from only $table) to stdout;" ;;
	esac
	dit 'commit;'
}
ici_sql() { # $1 = delta|cles|tout, $2 = sansmaj|remplace ; nla et hla viennent de l'autre côté
	prend=$cols
	[ "$1" != cles ] || prend=$kcols
	dit "$FORMES begin; set local session_replication_role = replica;"
	dit "create temp table _h on commit drop as select $prend from $table with no data;"
	dit '\copy _h from pstdin'
	dit 'analyze _h;'
	# On n'efface que si la liste est arrivée entière, et jamais une grosse part d'un coup : une table vidée par erreur là-bas ne vide pas sa copie.
	if [ -n "$cle" ] && [ "$1" != delta ] && [ -n "$efface" ]; then
		dit "create temp table _x on commit drop as select $nla > 0 and (select count(*) from _h) = $nla and count(*) filter (where p) <= greatest(5, count(*) * 0.2) ok from (select _h.ctid is null p from $seul$table t left join _h on $cle) q;"
		dit "delete from $seul$table t where (select ok from _x) and not exists (select 1 from _h where $cle);"
	elif [ -z "$cle" ] && [ -n "$efface" ]; then
		dit "create temp table _x on commit drop as select $nla > 0 and (select count(*) from _h) = $nla and count(*) - $nla <= greatest(5, count(*) * 0.2) ok from $seul$table;"
		dit "delete from $seul$table where (select ok from _x);"
	fi
	if [ -n "$cle" ]; then
		if [ "$1" != cles ]; then
			if [ "${2:-}" = remplace ]; then
				# Deux lignes ont échangé une valeur unique : les modifier une à une échoue. On les retire puis on les remet, ou on ne touche à rien.
				dit "create temp table _d on commit drop as select _h.* from _h join $seul$table t on $cle where row($tcols)::text is distinct from row($hcols)::text;"
				dit "delete from $seul$table t using _d _h where $cle;"
			elif [ -n "$sets" ] && [ "${2:-}" != sansmaj ]; then
				dit "update $seul$table t set $sets from _h where $cle and row($tcols)::text is distinct from row($hcols)::text;"
			fi
			entre
			[ "${2:-}" != remplace ] || dit "do \$_\$ begin if exists (select 1 from _d _h where not exists (select 1 from $seul$table t where $cle)) then raise exception 'une ligne ne rentre plus'; end if; end \$_\$;"
		fi
		# Une jointure, pas un « exists » dans la liste : lui relirait tout _h pour chaque ligne.
		dedans='false k' jointure=
		[ "$1" = delta ] || { dedans='_h.ctid is not null k'; jointure="left join _h on $cle"; }
		dit "select (select count(*) from _h), (select count(*) from _h where not exists (select 1 from $seul$table t where $cle)), count(*) - $nla, coalesce(sum(x), 0) - ($hla), count(*) filter (where k) = $nla and coalesce(sum(x) filter (where k), 0) = $hla from (select hashtextextended(row($tcols)::text, 0) x, $dedans from $seul$table t $jointure) q;"
	else
		# Sans clé, deux lignes identiques comptent pour deux.
		dit "insert into $table ($cols) overriding system value select $cols from (select $hcols, row($hcols)::text _z_, row_number() over (partition by row($hcols)::text) _r_ from _h) a left join (select row($tcols)::text _z_, count(*) _n_ from $seul$table t group by 1) b using (_z_) where _r_ > coalesce(_n_, 0);"
		dit "with a as (select row($hcols)::text z, count(*) n from _h group by 1), b as (select row($tcols)::text z, count(*) n, sum(hashtextextended(row($tcols)::text, 0)) x from $seul$table t group by 1), m as (select coalesce(sum(greatest(a.n - coalesce(b.n, 0), 0)), 0) m from a left join b using (z)) select (select count(*) from _h), m, (select coalesce(sum(n), 0) from b) - $nla, (select coalesce(sum(x), 0) from b) - ($hla), m = 0 from m;"
	fi
	dit 'commit;'
}
tour() {
	rm -f "$T/coupe" "$T/compte"
	{ source_sql "$1" | ancienne psql -XqAt -F "$US" -v ON_ERROR_STOP=1 -f - 2>"$T/err-lire" || : >"$T/coupe"; } | {
		IFS="$US" read -r neuf nla hla || exit 1
		dit "$neuf $nla $hla" | grep -qE '^[0-9]+ [0-9]+ -?[0-9]+$' || exit 1 # recopiés dans une requête : des nombres, rien d'autre
		printf '%s\037%s\n' "$neuf" "$nla" >"$T/tete"
		ici_sql "$@" >"$T/verse.sql"
		charge psql -XqAt -F "$US" -v ON_ERROR_STOP=1 -f "$T/verse.sql" >"$T/compte" 2>"$T/err"
	} || { [ ! -f "$T/coupe" ] || cp "$T/err-lire" "$T/err"; return 1; }
	[ ! -f "$T/coupe" ] || { cp "$T/err-lire" "$T/err"; return 1; }
	IFS="$US" read -r neuf nla <"$T/tete"
	IFS="$US" read -r r absentes dn dh bon <"$T/compte" || return 1
	recues=$((recues + r))
}
suivre() { # met une table à jour en lisant le moins possible, puis prouve que les deux côtés sont pareils
	sig="$(NOM="$table" awk -F "$US" '$1 == ENVIRON["NOM"] { print $2 }' "$T/signes")/$(dit "$cols" | cksum | cut -d' ' -f1)"
	vsig='' vxmin='' vdn='' vdh='' vabs='' vn='' vnote='' vquand=0 refaire=''
	if [ -f .doublon-tables ]; then
		NOM="$table" awk -F "$US" '$1 == ENVIRON["NOM"]' .doublon-tables >"$T/avant"
		IFS="$US" read -r _ vsig vxmin vdn vdh vabs vn vnote vquand <"$T/avant" || vquand=0
	fi
	maintenant=$(date +%s)
	recues=0
	# Rien n'a bougé là-bas : on ne lit rien. Une fois par jour, on compare quand même.
	if [ -n "$vsig" ] && [ "$vsig" = "$sig" ] && [ "${sig#/}" = "$sig" ] && [ $((maintenant - vquand)) -lt 86400 ]; then
		cat "$T/avant" >>.td
		compte="$vn$US$vabs" plus=$vdn note=$vnote
		return 0
	fi
	efface=
	case "$MODE $table" in 'copie auth.'* | 'copie storage.'*) ;; copie*) efface=oui ;; esac
	bon=f
	if [ -n "$cle" ] && [ -n "$vxmin" ] && tour delta; then
		if [ "$dn$US$dh" = "0${US}0" ]; then
			bon=t
		elif [ "$dn$US$dh" = "$vdn$US$vdh" ]; then
			bon=t absentes=$vabs note=$vnote
		else
			tour cles || bon=f
		fi
	fi
	if [ "$bon" != t ] && ! tour tout; then
		# « remplace » seulement si la table d'ici n'a aucune colonne à elle, qui serait perdue.
		if [ -z "$cle" ] || [ "$propres" = t ] || ! tour tout remplace; then
			tour tout sansmaj || return 1
			note='lignes déjà ici laissées telles quelles'
			refaire=oui
		fi
	fi
	if [ "$bon" != t ] && [ "$absentes" = 0 ] && [ -z "$note" ]; then note='contenu différent des deux côtés'; fi
	if [ "$bon" = t ] && [ "$dn" -gt 0 ] && [ -n "$efface" ]; then note="$dn lignes effacées d'un coup là-bas, gardées ici par prudence"; fi
	compte="$nla$US$absentes" plus=$dn
	# Des lignes n'ont pas pu être mises à jour : le prochain passage relit tout, au lieu de croire l'écart normal.
	[ -z "$refaire" ] || sig='' neuf=''
	printf '%s\037%s\037%s\037%s\037%s\037%s\037%s\037%s\037%s\n' "$table" "$sig" "$neuf" "$dn" "$dh" "$absentes" "$nla" "$note" "$maintenant" >>.td
}
bouge=oui
if [ -n "$SUIVI" ]; then
	bouge=
	: >.td
	lire "select format('%I.%I', n.nspname, c.relname), concat_ws(',', pg_stat_get_tuples_inserted(c.oid), pg_stat_get_tuples_updated(c.oid), pg_stat_get_tuples_deleted(c.oid), pg_relation_filenode(c.oid), (select extract(epoch from stats_reset) from pg_stat_database where datname = current_database()), extract(epoch from pg_postmaster_start_time())) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r'" >"$T/signes" 2>"$T/err" || rate "$(cat "$T/err")"
fi

while IFS="$US" read -r table ici cols cle sets tcols hcols kcols seul differe manque propres <&4; do
	etat donnees "$fait" "$total" "$table"
	note='' plus=0 recues=0
	if [ "$ici" != t ]; then
		compte="0${US}0"
		note="absente ici, sa structure n'a pas pu être créée"
	elif [ -n "$SUIVI" ] && suivre; then
		[ "$recues" = 0 ] || bouge=oui
	elif [ -z "$SUIVI" ] && verse "$MODE"; then
		compte=$(cat "$T/compte")
	elif [ "$MODE" = maj ] && verse garder; then
		compte=$(cat "$T/compte")
		note='lignes déjà ici laissées telles quelles'
	else
		compte="0${US}0"
		note=$(grep -m1 -E 'ERROR|error|FATAL' "$T/err" | sed 's/^.*ERROR: *//' | tr '\037' ' ' | cut -c1-300)
		note="échec : ${note:-lecture interrompue}"
	fi
	[ -z "$manque" ] || [ "$ici" != t ] || [ -n "$note" ] || note="colonnes absentes ici : $manque"
	printf '%s\037%s\037%s\037%s\037%s\n' "$table" "$compte" "$note" "$plus" "$recues" >>.tt
	fait=$((fait + 1))
done 4<"$T/plan"

etat finition "$total" "$total" ''
{
	verrou
	echo 'set client_min_messages = error;'
	# Les colonnes neuves deviennent obligatoires si elles le sont là-bas.
	awk -F '\t' -v OFS="$US" '$5 == "t" { print $1, $2, $3 }' "$T/colonnes" | psql -XqAt -c 'create temp table _o(s text, t text, c text)' -c "\\copy _o from pstdin with (delimiter E'\\037')" -c "select format('%I.%I', s, t), format('%I', c) from _o" -F "$US" 2>/dev/null | awk -F "$US" 'NR == FNR { neuve[$0] = 1; next } $0 in neuve { print "alter table " $1 " alter column " $2 " set not null;" }' "$T/cols-neuves" -
	# Les compteurs avancent, jamais en arrière.
	lire "select format('select setval(%L, greatest(%s, (select last_value from %I.%I)));', quote_ident(n.nspname) || '.' || quote_ident(s.sequencename), s.last_value, n.nspname, s.sequencename) from pg_sequences s join pg_namespace n on n.nspname = s.schemaname where s.last_value is not null and $AMOI" 2>/dev/null
	[ -z "$bouge" ] || psql -XqAt -c "select format('refresh materialized view %I.%I;', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'm' and $AMOI"
	[ -z "$bouge" ] || echo 'analyze;'
	echo "notify pgrst, 'reload schema';"
} >"$T/fin.sql"
ecrire -f "$T/fin.sql" >/dev/null 2>"$T/err"
remarques "$T/err"
# Une fonction, une règle ou un index modifié là-bas n'est pas remplacé ici sans vous : il est nommé.
if [ -n "$SUIVI" ] && lire "$OBJETS" >"$T/la-bas" 2>/dev/null && psql -XqAt -F "$US" -c "$OBJETS" >"$T/chez-nous" 2>/dev/null; then
	awk -F "$US" 'FILENAME == ARGV[1] { d[$1] = $2; next } !($1 in d) { print $1 " : absent ici" } ($1 in d) && d[$1] != $2 { print $1 " : différent ici, à reprendre à la main si Supabase a changé" }' "$T/chez-nous" "$T/la-bas" | sort | head -n 40 >>.tr
fi
[ -z "$SUIVI" ] || publie .td .doublon-tables
publie .tt .transfert-tables
publie .tr .transfert-remarques
etat ok "$total" "$total" ''
echo "Transfert terminé : $total tables"
