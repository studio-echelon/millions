-- Vide la base avant une restauration, pour que rien de plus récent ne reste mélangé à la sauvegarde.
-- Lancé par outils/restaurer.sh, dans la même transaction que la remise en place.
set client_min_messages = error;
set event_triggers = off;
select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend';
do $vide$
declare r record;
begin
	for r in select evtname n from pg_event_trigger loop execute format('drop event trigger if exists %I cascade', r.n); end loop;
	for r in select pubname n from pg_publication loop execute format('drop publication if exists %I', r.n); end loop;
	for r in select extname n from pg_extension where extname <> 'plpgsql' loop execute format('drop extension if exists %I cascade', r.n); end loop;
	for r in select nspname n from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema' loop execute format('drop schema if exists %I cascade', r.n); end loop;
	perform lo_unlink(oid) from pg_largeobject_metadata;
end
$vide$;
create schema public authorization pg_database_owner;
grant usage on schema public to public;
