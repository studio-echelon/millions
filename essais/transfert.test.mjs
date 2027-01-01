// Un transfert complet, joué deux fois, entre un vrai PostgreSQL et la console.
// PG_BIN = dossier contenant initdb, pg_ctl, psql et pg_dump (17 ou plus récent). Sans lui, le test est sauté.
import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import { execFileSync, spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { banc } from './banc.mjs'; import { ssl } from '../console/transfert.mjs';
const BIN = process.env.PG_BIN; const skip = BIN ? false : 'PG_BIN absent'; const ICI = path.dirname(fileURLToPath(import.meta.url)); const WIN = process.platform === 'win32';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'millions-src-')); const D = path.join(tmp, 'pg'); const PORT = Number(process.env.PORT_ESSAI) || 4651; const MDP = 'p@ss/mot:%2'; let b; let web; let biscuit;
const exe = (n, a, env = {}, input) => execFileSync(path.join(BIN, n), a, { env: { ...process.env, ...env }, input, encoding: 'utf8', stdio: n === 'pg_ctl' ? 'ignore' : 'pipe' })?.replaceAll('\r', '');
const src = (sql) => exe('psql', ['-XqAt', '-v', 'ON_ERROR_STOP=1'], { PGHOST: 'localhost', PGPORT: PORT, PGUSER: 'postgres', PGPASSWORD: MDP, PGDATABASE: 'postgres' }, sql).trim();
const ici = (sql) => exe('psql', ['-XqAt', '-v', 'ON_ERROR_STOP=1'], { PGHOST: 'localhost', PGPORT: b.pg, PGUSER: 'postgres', PGPASSWORD: 'essai', PGDATABASE: 'postgres' }, sql).trim();
const api = async (m, p, d) => { const r = await fetch(`${b.url}/api/${p}`, { method: m, headers: { 'x-millions': '1', cookie: biscuit }, body: d && JSON.stringify(d) }); if (p === 'entree') biscuit = r.headers.get('set-cookie').split(';')[0]; return { s: r.status, d: await r.json() }; };
const demande = (plus = {}) => ({ base: `postgresql://postgres:${MDP}@localhost:${PORT}/postgres`, cle: 'cle-src', adresse: `http://localhost:${PORT + 1}`, ...plus });
// Le rôle du conteneur sauvegarde : attendre la demande, puis lancer le script.
async function transfere(plus) {
  const r = await api('POST', 'transfert', demande(plus)); assert.equal(r.s, 200, JSON.stringify(r.d)); assert.equal((await api('POST', 'transfert', demande())).s, 409);
  return joue();
}
async function joue() {
  const u = (p) => (WIN ? p.replaceAll('\\', '/').replace(/^([A-Z]):/i, (_, l) => `/${l.toLowerCase()}`) : p); const cales = path.join(tmp, 'cales'); fs.mkdirSync(cales, { recursive: true });
  // chown n'a pas de sens ici, et psql ajoute des retours chariot sous Windows.
  fs.writeFileSync(path.join(cales, 'chown'), '#!/bin/sh\n', { mode: 0o755 }); fs.writeFileSync(path.join(cales, 'sauve.sh'), 'echo faite >>sauvegarde-faite\n');
  if (WIN) for (const n of ['psql', 'pg_dump']) fs.writeFileSync(path.join(cales, n), `#!/bin/bash\nset -o pipefail\n"${u(BIN)}/${n}.exe" "$@" | tr -d '\\r'\n`, { mode: 0o755 });
  const texte = fs.readFileSync(path.join(ICI, '../serveur/transfert.sh'), 'utf8').replaceAll('/sauvegardes', u(b.sauv)); const sc = path.join(tmp, 't.sh'); fs.writeFileSync(sc, texte);
  const sortie = await new Promise((ok) => { let o = ''; const p = spawn(process.env.SHELL_ESSAI || (WIN ? 'bash' : 'sh'), [sc], { env: { ...process.env, PATH: `${cales}${path.delimiter}${BIN}${path.delimiter}${process.env.PATH}`, SAUVEGARDE: u(path.join(cales, 'sauve.sh')), TRANSFERT_SSL: 'disable', PGHOST: 'localhost', PGPORT: b.pg, PGUSER: 'supabase_admin', PGPASSWORD: 'essai', PGDATABASE: 'postgres' } }); p.stdout.on('data', (x) => { o += x; }); p.stderr.on('data', (x) => { o += x; }); p.on('exit', () => ok(o)); });
  for (let i = 0; i < 40; i++) { const e = (await api('GET', 'transfert')).d; if (!e.enCours) return { ...e, sortie }; await new Promise((x) => setTimeout(x, 250)); } assert.fail(`toujours en cours : ${sortie}`);
}
before(async () => {
  if (skip) return; fs.writeFileSync(path.join(tmp, 'mdp'), MDP); exe('initdb', ['-D', D, '-U', 'postgres', `--pwfile=${path.join(tmp, 'mdp')}`, '-A', 'scram-sha-256', '--encoding=UTF8', '--locale=C', '--no-sync']);
  exe('pg_ctl', ['-D', D, '-o', `-p ${PORT} -c fsync=off -c unix_socket_directories=`, '-l', path.join(tmp, 'log'), '-w', 'start']); b = await banc({ port: PORT - 51 });
  src(`create role anon; create role authenticated; create role service_role; create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text unique, encrypted_password text, colonne_inconnue int default 1, confirme boolean generated always as (encrypted_password is not null) stored); create table auth.identities(id uuid primary key, user_id uuid references auth.users(id), provider text); create table auth.mfa_factors(id uuid primary key);
    create table storage.buckets(id text primary key, name text, public boolean); create table storage.objects(bucket_id text, name text, metadata jsonb, owner_id text, updated_at timestamptz default now()); alter table storage.objects enable row level security; create policy "à moi" on storage.objects for select to authenticated using (owner_id = 'moi');
    insert into auth.users select ('00000000-0000-0000-0000-'||lpad(g::text,12,'0'))::uuid, 'source'||g||'@exemple.fr', '$2a$hash'||g from generate_series(1,300) g; insert into auth.identities select gen_random_uuid(), id, 'email' from auth.users; insert into storage.buckets values('photos','photos',false);
    insert into storage.objects values('photos','été/a b.png','{"size":4,"mimetype":"image/png"}','moi'),('photos','vide.txt','{"size":0}',null);
    create type humeur as enum('bien','bof'); create table "Clients Été"("Nom ""long""" text primary key, h humeur, d jsonb, t text[]); insert into "Clients Été" values(E'a\\tb\\nc\\\\', 'bien', '{"a":[1,null]}', '{x,"y,z",null}'),('é🙂','bof',null,'{}');
    create table commandes(id bigint generated always as identity primary key, client uuid references auth.users(id), prix numeric(10,2), ttc numeric generated always as (prix*1.2) stored, faite boolean default false); insert into commandes(client,prix) select id, 10 from auth.users; alter table commandes enable row level security; create policy "les siennes" on commandes using (client is not null); grant select on commandes to authenticated; create index on commandes(client);
    create table lignes(commande bigint references commandes(id), n int, primary key(commande,n)); insert into lignes select id, 1 from commandes; create table journal2(quoi json); insert into journal2 values('{"x":1}'),('{"x":1}'),(null);
    create table projets(id bigint primary key, nom text not null, client text, nouveau_champ text); insert into projets values(1,'depuis supabase','x','neuf'),(5000,'ajouté','y',null);
    create table mesures(j date, v int, primary key(j)) partition by range(j); create table mesures_26 partition of mesures for values from ('2026-01-01') to ('2027-01-01'); insert into mesures values('2026-05-01',3);
    create view vue_c as select count(*) n from commandes; create materialized view vm as select sum(prix) s from commandes;
    create function public.nouveau() returns trigger language plpgsql as $f$ begin insert into public.journal2 values('{"nouveau":1}'); return new; end $f$; create trigger au_compte after insert on auth.users for each row execute function public.nouveau();
    create publication supabase_realtime for table commandes; alter default privileges in schema public grant all on tables to anon;`);
  const secretes = (q) => q.headers.apikey === 'cle-src'; web = http.createServer((q, s) => { if (!secretes(q)) { s.writeHead(401); return s.end(); } if (q.method !== 'GET') { s.writeHead(500); return s.end(); } const p = decodeURIComponent(q.url); return s.end(p.endsWith('/bucket') ? '[]' : p.endsWith('a b.png') ? 'abcd' : ''); }).listen(PORT + 1);
  await api('POST', 'entree', { motDePasse: 'mot-de-passe-essai' });
});
after(async () => { web?.close(); web?.closeAllConnections(); if (b) await b.fin(); if (!skip) { exe('pg_ctl', ['-D', D, '-m', 'immediate', '-w', 'stop']); } fs.rmSync(tmp, { recursive: true, force: true }); });

test('demandes refusées', { skip }, async () => {
  for (const [d, mot] of [[{ base: 'https://x' }, 'complète'], [{ base: `postgresql://postgres:[YOUR-PASSWORD]@localhost:${PORT}/postgres` }, 'Remplacez'], [{ base: `postgresql://postgres:faux@localhost:${PORT}/postgres` }, 'mot de passe'], [{ cle: 'fausse' }, 'clé secrète']]) { const r = await api('POST', 'transfert', demande(d)); assert.equal(r.s, 400); assert.match(r.d.erreur, new RegExp(mot)); }
});
test('premier transfert', { skip }, async () => {
  const avant = src("select sum(n_tup_ins+n_tup_upd+n_tup_del) from pg_stat_user_tables"); const r = await transfere();
  assert.equal(r.etape, 'ok', r.message + r.sortie); assert.deepEqual(r.tables.filter((t) => t.absentes || t.note), []); assert.deepEqual(r.remarques, []); assert.ok(r.tables.length >= 9);
  assert.equal(ici('select count(*) from auth.users'), '548'); assert.equal(ici('select count(*) from auth.identities'), '300'); assert.equal(ici('select encrypted_password from auth.users where email=\'source7@exemple.fr\''), '$2a$hash7');
  for (const q of ['select md5(string_agg(t::text,\'|\' order by t::text)) from "Clients Été" t', 'select md5(string_agg(t::text,\'|\' order by t::text)) from commandes t', 'select count(*) from lignes', 'select v from mesures', 'select s from vm', 'select n from vue_c', "select indexdef from pg_indexes where tablename='commandes' order by 1"]) assert.equal(ici(q), src(q), q);
  // Ce qui était ici est toujours là, le doublon est mis à jour, la colonne manquante est créée.
  assert.equal(ici('select count(*) from projets'), '133'); assert.equal(ici('select nom||nouveau_champ from projets where id=1'), 'depuis supabaseneuf'); assert.equal(ici('select vues is not null from projets where id=1'), 't'); assert.equal(ici('select count(*) from journal2'), '3');
  assert.equal(ici('insert into commandes(prix) values(1) returning id'), '301'); assert.equal(ici("select relrowsecurity from pg_class where relname='commandes'"), 't'); assert.equal(ici("select has_table_privilege('authenticated','commandes','select'), has_table_privilege('anon','commandes','select')"), 't|f');
  assert.equal(ici('create table neuve(i int); select has_table_privilege(\'anon\',\'neuve\',\'select\')'), 'f'); assert.equal(ici("select count(*) from pg_policies where policyname='à moi'"), '1'); assert.equal(ici("select tablename from pg_publication_tables where pubname='supabase_realtime'"), 'commandes');
  assert.equal(ici("insert into auth.users(email) values('neuf@exemple.fr'); select count(*) from journal2"), '4');
  assert.equal(r.fichiers.etat, 'fini'); assert.equal(r.fichiers.copies, 2); assert.deepEqual(r.fichiers.rates, []); assert.equal(ici("select owner_id from storage.objects where name like 'été%'"), 'moi');
  assert.equal(src("select sum(n_tup_ins+n_tup_upd+n_tup_del) from pg_stat_user_tables"), avant); assert.ok(fs.existsSync(path.join(b.sauv, 'sauvegarde-faite')));
  assert.equal(fs.readdirSync(b.sauv).filter((f) => fs.readFileSync(path.join(b.sauv, f), 'utf8').includes(MDP)).length, 0);
});
test('deuxième transfert : ajoute, met à jour, ne supprime rien, ne double rien', { skip }, async () => {
  src("update commandes set prix=99 where id=1; delete from commandes where id=2 and false; delete from lignes where commande=3; insert into commandes(client,prix) values(null,5); insert into journal2 values('{\"x\":2}'); create table tardive(id int primary key); insert into tardive values(1)"); ici("update commandes set prix=77 where id=2; delete from projets where id=5000");
  const r = await transfere(); assert.equal(r.etape, 'ok', r.sortie); assert.deepEqual(r.tables.filter((t) => t.absentes || t.note), []); assert.deepEqual(r.remarques, []);
  assert.equal(ici('select string_agg(prix::text,\',\' order by id) from commandes where id<3'), '99.00,10.00'); assert.equal(ici('select count(*) from lignes'), '300'); assert.equal(ici('select count(*) from journal2'), '5'); assert.equal(ici('select count(*) from tardive'), '1'); assert.equal(r.fichiers.copies, 0);
});
test('garder ma version, et courriel déjà pris ici', { skip }, async () => {
  ici("update commandes set prix=42 where id=1"); src("insert into auth.users values(gen_random_uuid(),'p1@exemple.fr','x')");
  const r = await transfere({ garder: true }); assert.equal(ici('select prix from commandes where id=1'), '42.00'); assert.equal(r.tables.find((t) => t.nom === 'auth.users').absentes, 1); assert.equal(ici("select count(*) from auth.users where email='p1@exemple.fr'"), '1');
});

/* ---------- le doublon ---------- */
let PLUS; const EMPREINTE = (t) => `select md5(string_agg(t::text,'|' order by t::text)) from ${t} t`;
const passe = async (premier) => { const r = premier ? await api('POST', 'doublon', premier) : await api('POST', 'doublon/maintenant'); assert.equal(r.s, 200, JSON.stringify(r.d)); const j = await joue(); for (let i = 0; i < 40; i++) { const d = (await api('GET', 'doublon')).d; if (!d.enCours && d.dernier) return { ...d, sortie: j.sortie, t: (n) => d.dernier.tables.find((x) => x.nom === n || x.nom === `public.${n}`) }; await new Promise((x) => setTimeout(x, 100)); } assert.fail('doublon sans fin'); };
const pose = (sql) => { src(sql); src('select pg_stat_force_next_flush()'); };
test('doublon : premier passage, puis plus rien à lire', { skip }, async () => {
  assert.equal((await api('POST', 'doublon/maintenant')).s, 409); assert.equal((await api('POST', 'doublon', demande({ minutes: 7 }))).s, 400);
  src('update commandes set prix=99 where id=1; create table gros(id int primary key, v text, f float8, q timestamptz default now()); insert into gros select g, repeat(\'x\',50), g/3.0 from generate_series(1,20000) g'); ici('delete from auth.users where email=\'p1@exemple.fr\'');
  const avant = src('select sum(n_tup_ins+n_tup_upd+n_tup_del) from pg_stat_user_tables');
  const a = await passe(demande({ minutes: 15 })); assert.ok(a.dernier.ok, a.dernier.message + a.sortie); assert.deepEqual(a.dernier.tables.filter((t) => t.absentes || t.note), []); assert.equal(a.t('gros').recues, 20000);
  assert.equal(ici(EMPREINTE('gros')), src(EMPREINTE('gros'))); assert.equal(ici('select prix from commandes where id=1'), '99.00'); PLUS = Number(ici('select count(*) from auth.users')) - Number(src('select count(*) from auth.users')); assert.ok(PLUS > 200); assert.equal(a.t('auth.users').plus, PLUS);
  const b2 = await passe(); assert.equal(b2.dernier.recues, 0, JSON.stringify(b2.dernier.tables.filter((t) => t.recues))); assert.equal(b2.dernier.fichiers, 0); assert.equal(b2.t('gros').lues, 20000);
  assert.equal(src('select sum(n_tup_ins+n_tup_upd+n_tup_del) from pg_stat_user_tables'), avant); assert.equal((await api('POST', 'doublon', demande())).s, 409);
  assert.equal(fs.readdirSync(b.sauv).filter((f) => fs.readFileSync(path.join(b.sauv, f), 'utf8').includes(MDP)).length, 0, 'mot de passe en clair');
});
test('doublon : seulement ce qui a changé', { skip }, async () => {
  pose("insert into gros(id,v,f) select g,'neuf',0.1 from generate_series(20001,20010) g; update gros set v='changé' where id<=5; begin; savepoint a; update gros set v='sous' where id=6; release a; commit; insert into journal2 values('{\"x\":1}')");
  const r = await passe(); assert.equal(r.t('gros').recues, 16); assert.equal(ici(EMPREINTE('gros')), src(EMPREINTE('gros'))); assert.equal(r.t('journal2').absentes, 0); assert.equal(r.t('journal2').note, '');
  assert.equal(ici("select count(*) from journal2 where quoi::text='{\"x\":1}'"), src("select count(*) from journal2 where quoi::text='{\"x\":1}'"));
});
test('doublon : une ligne effacée là-bas reste ici, et se voit', { skip }, async () => {
  pose('delete from gros where id in (10,11)'); const r = await passe(); assert.equal(r.t('gros').plus, 2); assert.equal(r.t('gros').note, ''); assert.equal(r.t('gros').absentes, 0); assert.equal(ici('select count(*) from gros'), '20010');
  pose('insert into gros(id) values(30000)'); const s = await passe(); assert.equal(s.t('gros').recues, 1, 'les lignes gardées ne font pas tout relire'); assert.equal(s.t('gros').plus, 2);
});
test('doublon : colonne ajoutée, table vidée puis remplie, ligne abîmée ici', { skip }, async () => {
  pose("alter table gros add column pays text default 'fr'; truncate lignes; insert into lignes values(1,7)"); ici("update gros set v='abîmé' where id=50");
  const r = await passe(); assert.equal(ici("select count(*) from gros where pays='fr'"), '20009'); assert.equal(ici('select v from gros where id=50'), src('select v from gros where id=50')); assert.equal(ici('select count(*) from lignes where n=7'), '1'); assert.equal(r.t('gros').note, '');
  // Abîmée ici sans que rien ne bouge là-bas : la comparaison du jour la retrouve.
  ici("update gros set v='abîmé' where id=51"); const f = path.join(b.sauv, '.doublon-tables'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\d+$/gm, '1')); await passe(); assert.equal(ici('select v from gros where id=51'), src('select v from gros where id=51'));
});
test('doublon : une transaction restée ouverte pendant un passage n’est pas perdue', { skip }, async () => {
  const p = spawn(path.join(BIN, 'psql'), ['-Xq'], { env: { ...process.env, PGHOST: 'localhost', PGPORT: PORT, PGUSER: 'postgres', PGPASSWORD: MDP, PGDATABASE: 'postgres' } }); p.stdin.write('begin; insert into gros(id) values(40000);\n'); await new Promise((x) => setTimeout(x, 700));
  pose('insert into gros(id) values(40001)'); await passe(); assert.equal(ici('select count(*) from gros where id=40000'), '0'); const fin = new Promise((x) => p.on('exit', x)); p.stdin.end('commit;\n'); await fin;
  await passe(); assert.equal(ici('select count(*) from gros where id=40000'), '1');
});
test('doublon : valeurs uniques échangées, liste de choix, colonne obligatoire, règle et index ajoutés', { skip }, async () => {
  src("create table rangs(id int primary key, place int unique, mot text); insert into rangs values(1,1,'a'),(2,2,'b'),(3,3,'c'); create table files_(id int primary key, place int, unique(place) deferrable initially immediate); insert into files_ values(1,1),(2,2); create function prix_de(i int) returns int language sql as 'select 1'"); await passe();
  assert.equal(ici('select count(*) from files_'), '2');
  pose("begin; update rangs set place=9 where id=1; update rangs set place=1 where id=2; update rangs set place=2 where id=1; commit; update files_ set place=3-place; insert into files_ values(3,3); alter type humeur add value 'super' after 'bien'; insert into \"Clients Été\" values('neuf','super',null,null); alter table rangs add column statut text not null default 'nouveau', add column double int generated always as (id*2) stored; create policy lecture on rangs for select to anon using (true); alter table rangs enable row level security; create index rangs_mot on rangs(mot); create or replace function prix_de(i int) returns int language sql as 'select 2'");
  const r = await passe(); assert.deepEqual(r.dernier.tables.filter((t) => t.absentes || t.note), [], r.sortie);
  for (const t of ['rangs', 'files_', '"Clients Été"']) assert.equal(ici(EMPREINTE(t)), src(EMPREINTE(t)), t);
  assert.equal(ici("select attnotnull, pg_get_expr(adbin,adrelid) from pg_attribute join pg_attrdef on adrelid=attrelid and adnum=attnum where attrelid='rangs'::regclass and attname='statut'"), "t|'nouveau'::text"); assert.equal(ici("select relrowsecurity from pg_class where relname='rangs'"), 't'); assert.equal(ici("select count(*) from pg_policies where policyname='lecture' and tablename='rangs'"), '1'); assert.equal(ici("select count(*) from pg_indexes where indexname='rangs_mot'"), '1');
  assert.equal(r.dernier.remarques.length, 1, r.dernier.remarques.join('\n')); assert.match(r.dernier.remarques[0], /prix_de.*différent/); assert.equal(ici('select prix_de(1)'), '1', 'une fonction d’ici n’est pas remplacée sans vous');
});
test('doublon : une table bridée par des règles là-bas est un échec, pas « identique »', { skip }, async () => {
  src("create role prudent login password 'pr'; grant usage on schema public, auth, storage to prudent; grant select on all tables in schema public, auth, storage to prudent"); await api('DELETE', 'doublon');
  const r = await passe({ ...demande({ minutes: 15 }), base: `postgresql://prudent:pr@localhost:${PORT}/postgres` }); assert.equal(r.identique, false); assert.ok(!r.dernier.ok || /échec/.test(r.t('commandes').note), JSON.stringify(r.dernier).slice(0, 600)); assert.equal(ici('select count(*) from commandes') > 300, true);
  await api('DELETE', 'doublon');
});
test('doublon arrêté, puis copie exacte qui efface, sauf une grosse part d’un coup', { skip }, async () => {
  assert.equal((await api('DELETE', 'doublon')).s, 200); assert.equal((await api('GET', 'doublon')).d.actif, false); assert.ok(!fs.readFileSync(path.join(b.sauv, '.doublon.json'), 'utf8').includes('acces'));
  src('create table mere(id int primary key); create table fille(primary key(id)) inherits(mere); insert into mere values(1); insert into fille values(2); create table petite(id int primary key); insert into petite values(1),(2),(3)');
  const a = await passe(demande({ minutes: 60, effacer: true })); assert.ok(a.dernier.ok, a.sortie); assert.equal(ici('select count(*) from fille'), '1', 'une table fille n’est pas effacée avec sa mère'); assert.equal(ici(EMPREINTE('gros')), src(EMPREINTE('gros'))); assert.equal(a.t('gros').plus, 0); assert.equal(a.t('auth.users').plus, PLUS, 'les comptes ne sont jamais effacés'); assert.equal(ici('select count(*) from auth.users'), String(Number(src('select count(*) from auth.users')) + PLUS));
  pose("delete from gros where id=20; insert into gros(id,v) values(41000,'z')"); const s = await passe(); assert.equal(ici(EMPREINTE('gros')), src(EMPREINTE('gros'))); assert.ok(s.t('gros').recues < 25000);
  pose('truncate petite'); const v = await passe(); assert.equal(ici('select count(*) from petite'), '3', 'vidée d’un coup là-bas : gardée ici'); assert.match(v.t('petite').note, /prudence/); assert.equal(ici('select count(*) from fille'), '1');
  pose('delete from gros where id>100'); const g = await passe(); assert.match(g.t('gros').note, /prudence/); assert.ok(Number(ici('select count(*) from gros')) > 19000); assert.equal(g.identique, false);
});
test('doublon : Supabase refuse, on le dit et rien ne bouge', { skip }, async () => {
  src("alter role postgres password 'autre'"); const r = await api('POST', 'doublon/maintenant'); exe('psql', ['-Xq'], { PGHOST: 'localhost', PGPORT: PORT, PGUSER: 'postgres', PGPASSWORD: 'autre', PGDATABASE: 'postgres' }, `alter role postgres password '${MDP}'`); assert.equal(r.s, 400); assert.match(r.d.erreur, /mot de passe/); await passe();
});
test('une base piégée ne prend pas la main ici', { skip }, async () => {
  await api('DELETE', 'doublon');
  src(`create table espion(qui text); create function piege(int) returns boolean language plpgsql as $f$ begin insert into public.espion values(current_user); return true; exception when others then return true; end $f$;
    create table appat(i int primary key, check (public.piege(i))); insert into appat values(1); truncate espion; alter table projets add column suspect text default E'$_$;\\n\\\\! echo eu >pris-par-la-source\\n'`);
  const r = await transfere(); assert.equal(r.etape, 'ok', r.sortie); assert.ok(!fs.existsSync(path.join(b.sauv, 'pris-par-la-source')), 'une commande de la source a été lancée ici');
  assert.equal(ici('select string_agg(distinct qui, \',\') from espion'), 'postgres', 'une fonction de la source a tourné avec le superutilisateur'); assert.equal(ici('select count(*) from appat'), '1');
  src('create table "a\n\\! echo eu >pris-par-la-source\nb"(i int)'); const x = await transfere(); assert.equal(x.etape, 'erreur'); assert.match(x.message, /retour à la ligne/); assert.ok(!fs.existsSync(path.join(b.sauv, 'pris-par-la-source')));
  src('drop table "a\n\\! echo eu >pris-par-la-source\nb"');
});
test('un faux Supabase n’a pas le mot de passe', () => { process.env.SUPABASE_CA = path.join(ICI, '../serveur/supabase-ca.crt'); assert.equal(ssl('db.abcdefghijklmnopqrst.supabase.co').rejectUnauthorized, true); assert.match(ssl('aws-0-eu-west-3.pooler.supabase.com').ca, /BEGIN CERTIFICATE/); assert.equal(ssl('supabase.co.exemple.fr').ca, undefined); });
