// Vérifie une vraie installation de bout en bout : sudo node essais/complet.mjs
import fs from 'node:fs'; import assert from 'node:assert/strict';
import { ID, R, api, con, connexion, dit as sortie, dort, entre, env, jusqua, lance, mcp, pas, rate, sql } from './vraie.mjs';
const A = env.MILLIONS_API;

await pas('console ouverte', entre);
await pas('la commande millions dit que tout va bien', async () => { const t = sortie('millions', 'etat'); console.log(t.replace(/^/gm, '    ')); assert.match(t, /Tout va bien/); });
await pas('aucun mot de passe dans une sortie de programme', async () => assert.match(rate('millions', 'mot-de-passe'), /dans un terminal/));
await pas('six services debout', async () => { for (let i = 0; ; i++) { const e = await con('GET', 'etat'); const bas = e.services.filter((s) => !s.ok).map((s) => s.nom); if (!bas.length) return; assert.ok(i < 12, `en panne : ${bas}`); await dort(5); } });
await pas('table créée et ouverte', async () => { await con('POST', 'requete', { ecriture: true, sql: 'create table public.essai(id bigint generated always as identity primary key, moi uuid default auth.uid(), mot text); create policy a_moi on public.essai to authenticated using (moi = auth.uid()) with check (moi = auth.uid())' }); await con('POST', 'acces/public/essai', { ouvrir: true }); await con('POST', 'requete', { ecriture: true, sql: "notify pgrst, 'reload schema'" }); await dort(3); });
let jeton;
await pas('compte créé, connexion', async () => { await con('POST', 'comptes', { courriel: 'essai@exemple.fr', motDePasse: 'essai-complet-1' }); const r = await api('/auth/v1/token?grant_type=password', ID); assert.equal(r.s, 200, JSON.stringify(r.d)); jeton = r.d.access_token; });
await pas('écriture et protection par ligne', async () => { let r = await jusqua('écriture', async () => { const x = await api('/rest/v1/essai', { method: 'POST', body: '{"mot":"bonjour"}' }, jeton); assert.equal(x.s, 201, JSON.stringify(x.d)); return x; }); r = await api('/rest/v1/essai', {}, jeton); assert.equal(r.d.length, 1); r = await api('/rest/v1/essai'); assert.equal(r.d.length, 0); });
await pas('fichier envoyé puis lu', async () => { await con('POST', 'fichiers', { nom: 'essai', public: true }); await con('POST', 'fichiers/essai?chemin=a/b.txt', 'contenu'); assert.equal((await api('/storage/v1/object/public/essai/a/b.txt')).d, 'contenu'); });
await pas('Studio répond, avec mot de passe seulement', async () => { const S = env.MILLIONS_STUDIO; assert.equal((await fetch(`${S}/`)).status, 401); const r = await fetch(`${S}/api/platform/profile`, { headers: { authorization: `Basic ${Buffer.from(`${env.DASHBOARD_USERNAME}:${env.DASHBOARD_PASSWORD}`).toString('base64')}` } }); assert.equal(r.status, 200); });
await pas('Studio et base absents de l’adresse publique', async () => { assert.equal((await fetch(`${A}/`)).status, 404); assert.equal((await fetch(`${A}/pg/tables`)).status, 404); });
await pas('accès MCP : lit, n’écrit pas', async () => { const l = await mcp('select email from auth.users'); assert.ok(!l.isError && l.content[0].text.includes('essai@exemple.fr'), l.content[0].text); assert.ok((await mcp('delete from public.essai')).isError); assert.ok((await mcp("copy (select 1) to program 'true'")).isError); });
let dump;
await pas('sauvegarde', async () => { const avant = (await con('GET', 'sauvegardes')).liste.map((x) => x.nom); await con('POST', 'sauvegardes'); for (let i = 0; i < 30; i++) { await dort(2); const s = await con('GET', 'sauvegardes'); assert.equal(s.erreur, null); dump = s.liste.find((x) => !avant.includes(x.nom)); if (dump && !s.enCours) return; } assert.fail('pas de sauvegarde après une minute'); });
await pas('une sauvegarde abîmée est refusée, rien ne bouge', async () => {
  const entier = fs.readFileSync(`${R}/sauvegardes/${dump.nom}`); fs.writeFileSync('/tmp/abimee.dump', entier.subarray(0, Math.floor(entier.length * 0.7)));
  assert.match(rate('millions', 'restaurer', '/tmp/abimee.dump', '--oui'), /abîmée|abîmé/); assert.equal(Number((await sql('select count(*) from public.essai'))[0][0]), 1);
});
await pas('restauration : rien de plus récent ne reste', async () => {
  // Le piège : une table créée après la sauvegarde et accrochée à une plus ancienne, et des lignes changées depuis.
  await sql("update public.essai set mot = 'abîmé'; insert into public.essai(mot) values ('trop tard'); create table public.apres(id bigint references public.essai(id)); create view public.vue_apres as select * from public.essai; insert into public.apres select id from public.essai");
  lance('millions', 'restaurer', dump.nom, '--oui'); await entre();
  assert.deepEqual(await sql('select mot from public.essai'), [['bonjour']]); assert.equal((await sql("select to_regclass('public.apres')"))[0][0], null);
  jeton = await connexion(); const r = await api('/rest/v1/essai', {}, jeton); assert.equal(r.d.length, 1, JSON.stringify(r.d));
  assert.equal((await api('/storage/v1/object/public/essai/a/b.txt')).d, 'contenu'); assert.ok(!(await mcp('select 1')).isError);
  // Le service des comptes écrit encore dans la base remise en place (et l'envoi de courriels n'est pas réglé ici, on le sait d'avance).
  await con('POST', 'comptes', { courriel: 'apres@exemple.fr', motDePasse: 'essai-complet-2' }); assert.match(sortie('millions', 'etat'), /Courriels : pas encore réglés/); await jusqua('alerte des courriels', async () => assert.ok((await con('GET', 'etat')).veille.problemes.some((x) => x.cle === 'courriels'))); await sql("delete from auth.users where email = 'apres@exemple.fr'");
});
await pas('transfert depuis une autre base Supabase', async () => {
  const d = (...a) => sortie('docker', ...a); const reseau = d('inspect', '-f', '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}', 'millions-sauvegarde').trim();
  d('run', '-d', '--name', 'millions-source', '--network', reseau, '-e', 'POSTGRES_PASSWORD=essai', 'supabase/postgres:17.6.1.136');
  try {
    const labas = `create table public.venue(id int primary key, mot text); insert into public.venue select g, 'mot '||g from generate_series(1,500) g; insert into auth.users(id,email) values(gen_random_uuid(),'venu@exemple.fr');
      create type public.couleur as enum('bleu', 'vert'); create table public.espion(qui text); create function public.qui_charge(int) returns boolean language plpgsql as $f$ begin insert into public.espion values(current_user); return true; end $f$;
      create table public.appat(i int primary key check (public.qui_charge(i)), c public.couleur default 'vert', n bigint generated always as identity); insert into public.appat(i) values(1),(2); truncate public.espion; create materialized view public.vm as select count(*) n from public.venue;
      create function public.accueil() returns trigger language plpgsql as $f$ begin return new; end $f$; create trigger a_l_arrivee after insert on auth.users for each row execute function public.accueil(); alter table public.venue enable row level security; create policy lecture on public.venue for select using (true);`;
    const maitre = "alter publication supabase_realtime add table public.venue; do $x$ begin if to_regclass('storage.objects') is not null then execute 'create policy \"les miens\" on storage.objects for select using (owner_id is null)'; end if; end $x$";
    for (let i = 0; ; i++) { try { d('exec', '-e', 'PGPASSWORD=essai', 'millions-source', 'psql', '-h', 'localhost', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-1', '-c', labas); break; } catch (e) { if (i > 15) throw e; await dort(4); } }
    d('exec', '-e', 'PGPASSWORD=essai', 'millions-source', 'psql', '-h', 'localhost', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', maitre); const regle = d('exec', '-e', 'PGPASSWORD=essai', 'millions-source', 'psql', '-h', 'localhost', '-U', 'postgres', '-XAtc', "select count(*) from pg_policies where schemaname = 'storage'").trim();
    for (let tour = 0; tour < 2; tour++) {
      await con('POST', 'transfert', { base: 'postgresql://postgres:essai@millions-source:5432/postgres' });
      let e; for (let i = 0; i < 90; i++) { await dort(2); e = await con('GET', 'transfert'); if (!e.enCours) break; }
      assert.equal(e.etape, 'ok', JSON.stringify(e)); assert.deepEqual(e.tables.filter((t) => t.absentes || t.note), []); if (e.remarques.length) console.log('    remarques :', e.remarques);
      const r = await con('POST', 'requete', { sql: "select (select count(*) from public.venue), (select count(*) from auth.users), (select count(*) from public.essai)" }); assert.deepEqual(r.lignes[0].map(Number), [500, 2, 1]);
      assert.deepEqual(await sql("select (select string_agg(distinct qui, ',') from public.espion), (select string_agg(i || c::text || n, ',' order by i) from public.appat), (select n::text from public.vm), (select count(*)::text from pg_trigger where tgname = 'a_l_arrivee'), (select count(*)::text from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'venue'), (select count(*)::text from pg_policies where policyname in ('lecture', 'les miens'))"), [['postgres', '1vert1,2vert2', '500', '1', '1', String(1 + Number(regle))]]);
    }
  } finally { d('rm', '-f', 'millions-source'); }
});
console.log('Tout marche.');
