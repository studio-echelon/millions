-- Une copie d'essai ne doit rien envoyer à personne : tâches planifiées et appels vers l'extérieur restent éteints.
do $essai$
declare r record;
begin
	if to_regclass('cron.job') is not null then update cron.job set active = false; end if;
	for r in select c.oid::regclass t, g.tgname n from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_proc p on p.oid = g.tgfoid
		where not g.tgisinternal and (p.prosrc ~* 'net\.http_|http_request' or p.proname = 'http_request') loop
		execute format('alter table %s disable trigger %I', r.t, r.n);
	end loop;
end
$essai$;
