-- L'utilisateur de l'accès MCP : il lit les tables, rien d'autre. Son mot de passe est le jeton MCP.
-- Relancé à chaque démarrage du service sauvegarde, avec les droits de supabase_admin.
select 'create role millions_lecture' where not exists (select from pg_roles where rolname = 'millions_lecture') \gexec
alter role millions_lecture nosuperuser nocreatedb nocreaterole noreplication inherit bypassrls connection limit 5;
alter role millions_lecture set default_transaction_read_only = on;
grant pg_read_all_data to millions_lecture;
select case when :'jeton' = '' then 'alter role millions_lecture nologin' else format('alter role millions_lecture login password %L', :'jeton') end \gexec
