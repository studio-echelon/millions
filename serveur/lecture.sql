-- L'utilisateur de l'accès MCP : il lit vos tables et la liste des comptes, jamais un secret. Son mot de passe est le jeton MCP.
-- Relancé au démarrage du service sauvegarde, puis après chaque sauvegarde et chaque transfert, avec les droits de supabase_admin.
-- Pas de pg_read_all_data : ce rôle lirait aussi les jetons de connexion des visiteurs, donc permettrait d'agir à leur place.
-- Ce fichier pose un mot de passe : la base n'en garde la trace ni dans ses journaux ni dans ses statistiques, que d'autres lisent. Celle d'une ancienne version s'efface.
set log_statement = 'none';
set pg_stat_statements.track_utility = off;
\getenv jeton JETON
do $$ declare e text := (select extnamespace::regnamespace::text from pg_extension where extname = 'pg_stat_statements'); q bigint; begin if e is not null then for q in execute format('select distinct queryid from %s.pg_stat_statements where query ilike ''%%millions_lecture%%password%%''', e) loop execute format('select %s.pg_stat_statements_reset(0, 0, %s)', e, q); end loop; end if; exception when others then null; end $$;
select 'create role millions_lecture' where not exists (select from pg_roles where rolname = 'millions_lecture') \gexec
alter role millions_lecture nosuperuser nocreatedb nocreaterole noreplication inherit bypassrls connection limit 5;
alter role millions_lecture set default_transaction_read_only = on;
select 'revoke pg_read_all_data from millions_lecture' where pg_has_role('millions_lecture', 'pg_read_all_data', 'member') \gexec
-- Les schémas internes qui gardent des clés ou des jetons restent fermés.
create temp view a_lire as select oid, nspname from pg_namespace where nspname !~ '^pg_' and nspname not in ('information_schema', 'auth', 'vault', 'net', 'cron', 'pgbouncer', 'pgsodium', 'pgsodium_masks', 'supabase_functions', '_realtime', '_analytics', '_supavisor');
select format('grant usage on schema %I to millions_lecture', nspname) from a_lire where not has_schema_privilege('millions_lecture', oid, 'usage') \gexec
select format('grant select on %s to millions_lecture', c.oid::regclass) from pg_class c join a_lire n on n.oid = c.relnamespace where c.relkind in ('r', 'p', 'v', 'm', 'f') and not has_table_privilege('millions_lecture', c.oid, 'select') \gexec
-- pg_net, pg_cron et d'autres ouvrent leur schéma à tous. Des clés y passent : les en-têtes des webhooks en attente, par exemple. Chacun garde son accès, sauf cet utilisateur.
create temp view a_fermer as select oid, nspname from pg_namespace where nspname in ('vault', 'net', 'cron', 'pgbouncer', 'pgsodium', 'pgsodium_masks', 'supabase_functions', '_realtime', '_analytics', '_supavisor') and has_schema_privilege('millions_lecture', oid, 'usage');
select format('grant usage on schema %I to %I', nspname, rolname) from a_fermer, pg_roles where rolname !~ '^pg_' and rolname <> 'millions_lecture' and has_schema_privilege(rolname, a_fermer.oid, 'usage') \gexec
select format('revoke usage on schema %I from public, millions_lecture', nspname) from a_fermer \gexec
drop view a_fermer;
-- Les tables à venir, sans attendre le prochain passage.
alter default privileges for role postgres grant select on tables to millions_lecture;
alter default privileges for role postgres grant usage on schemas to millions_lecture;
select format('alter default privileges for role supabase_admin in schema %I grant select on tables to millions_lecture', nspname) from a_lire \gexec
-- Les comptes : une liste de colonnes permises, pour qu'un futur secret de Supabase ne s'y ajoute pas tout seul.
grant usage on schema auth to millions_lecture;
select format('grant select (%s) on auth.%I to millions_lecture', string_agg(quote_ident(a.attname), ', ' order by a.attnum), c.relname) from pg_class c join pg_attribute a on a.attrelid = c.oid where c.relnamespace = 'auth'::regnamespace and c.relname in ('users', 'identities', 'sessions', 'mfa_factors', 'audit_log_entries') and a.attname in ('id', 'aud', 'role', 'email', 'phone', 'created_at', 'updated_at', 'last_sign_in_at', 'invited_at', 'confirmed_at', 'email_confirmed_at', 'phone_confirmed_at', 'confirmation_sent_at', 'recovery_sent_at', 'raw_app_meta_data', 'raw_user_meta_data', 'is_super_admin', 'banned_until', 'is_sso_user', 'is_anonymous', 'deleted_at', 'user_id', 'provider', 'provider_id', 'identity_data', 'aal', 'not_after', 'refreshed_at', 'user_agent', 'ip', 'tag', 'friendly_name', 'factor_type', 'status', 'last_challenged_at', 'payload', 'ip_address') group by c.relname \gexec
drop view a_lire;
select case when :'jeton' = '' then 'alter role millions_lecture nologin' else format('alter role millions_lecture login password %L', :'jeton') end \gexec
