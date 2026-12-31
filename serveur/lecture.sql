-- L'utilisateur de l'accès MCP : il lit les tables, rien d'autre. Son mot de passe est le jeton MCP.
-- Relancé à chaque démarrage du service sauvegarde, avec les droits de supabase_admin.
select 'create role hosta_lecture' where not exists (select from pg_roles where rolname = 'hosta_lecture') \gexec
alter role hosta_lecture nosuperuser nocreatedb nocreaterole noreplication inherit bypassrls connection limit 5;
alter role hosta_lecture set default_transaction_read_only = on;
grant pg_read_all_data to hosta_lecture;
select case when :'jeton' = '' then 'alter role hosta_lecture nologin' else format('alter role hosta_lecture login password %L', :'jeton') end \gexec
