// Claude fait le travail lui-même : structure de la base, fonctions, réglages. Et ce qu'il n'a pas le droit de faire.
import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
import { banc } from './banc.mjs'; import { ordres } from '../console/migrations.mjs';
const req = createRequire(new URL('../console/serveur.mjs', import.meta.url)); const charge = (m) => import(pathToFileURL(req.resolve(m))); const JETON = 'jeton-mcp-essai-'.repeat(3); let b; let c; let biscuit;
const appel = async (name, a = {}) => { const r = await c.callTool({ name, arguments: a }); const t = r.content[0].text; return r.isError ? { erreur: t } : JSON.parse(t); };
const web = async (m, p, d) => { const r = await fetch(`${b.url}/api/${p}`, { method: m, headers: { 'x-millions': '1', cookie: biscuit || '', ...(d && { 'content-type': 'application/json' }) }, body: d && JSON.stringify(d) }); return { code: r.status, d: await r.json(), biscuit: r.headers.get('set-cookie')?.split(';')[0] }; };
const dump = (n) => fs.writeFileSync(path.join(b.sauv, `base-20270101-${n}.dump`), 'x');
before(async () => {
  b = await banc({ port: 4600, ecriture: true }); dump('0100'); fs.utimesSync(path.join(b.sauv, 'base-20270101-0100.dump'), new Date(Date.now() - 2 * 3600e3), new Date(Date.now() - 2 * 3600e3)); // vieille de deux heures : il en faut une neuve
  biscuit = (await web('POST', 'entree', { motDePasse: 'mot-de-passe-essai' })).biscuit;
  const { Client } = await charge('@modelcontextprotocol/sdk/client/index.js'); const { StreamableHTTPClientTransport } = await charge('@modelcontextprotocol/sdk/client/streamableHttp.js');
  c = new Client({ name: 'essai', version: '1' }); await c.connect(new StreamableHTTPClientTransport(new URL(`${b.url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${JETON}` } } }));
});
after(async () => { await c?.close(); await b?.fin(); });

test('les ordres d’un SQL se lisent sans se laisser tromper', () => {
  assert.deepEqual(ordres(String.raw`select E'\''; commit; --'`), ["select", 'commit']); assert.deepEqual(ordres("select 'a; commit; b'").length, 1);
  assert.equal(ordres('create function f() returns int language plpgsql as $$ begin return 1; end $$; select 1').length, 2); assert.equal(ordres('/* commit; */ -- commit;\nselect 1').length, 1); assert.equal(ordres('select $x$ ; commit; $x$').length, 1);
});
test('essayer ne garde rien, et dit ce qui se passerait', async () => {
  const r = await appel('essayer_sql', { sql: "create table avis(id int); insert into avis values(1),(2); update projets set nom = 'x'" }); assert.ok(r.ok); assert.equal(r.lignes_touchees, 132);
  assert.equal((await appel('lire_sql', { sql: "select to_regclass('public.avis') t" })).lignes[0].t, null); assert.equal((await appel('lire_sql', { sql: "select count(*) n from projets where nom = 'x'" })).lignes[0].n, '0');
  for (const sql of ['create table avis(id int); commit; select 1', 'begin; select 1', String.raw`select E'\''; commit; --'`, 'vacuum projets', 'create index concurrently i on projets(nom)', ' ; ']) assert.ok((await appel('essayer_sql', { sql })).erreur, sql);
  assert.match((await appel('essayer_sql', { sql: 'do $$ begin commit; end $$' })).erreur, /transaction/); assert.match((await appel('essayer_sql', { sql: 'select nimporte from projets' })).erreur, /nimporte/);
});
test('une migration : sauvegarde avant, tout ou rien, notée, et prévenue si la table est ouverte', { timeout: 60000 }, async () => {
  const attend = appel('appliquer_migration', { nom: 'ajoute_table_avis', sql: 'create table public.avis(id bigint generated always as identity primary key, note int); grant select on public.avis to anon; insert into avis(note) values(5)' });
  await new Promise((ok) => { const t = setInterval(() => { if (fs.existsSync(path.join(b.sauv, '.demande'))) { clearInterval(t); dump('0200'); ok(); } }, 50); }); const r = await attend;
  assert.ok(r.ok, r.erreur); assert.equal(r.sauvegarde_avant, 'base-20270101-0200.dump'); assert.match(r.URGENT, /avis/); assert.match(r.version, /^\d{14}$/);
  const l = await appel('lister_migrations'); assert.equal(l.length, 1); assert.equal(l[0].nom, 'ajoute_table_avis'); assert.match(l[0].sql, /create table public\.avis/);
  assert.equal((await appel('lire_sql', { sql: "select tableowner o from pg_tables where tablename = 'avis'" })).lignes[0].o, 'postgres');
  const rate = await appel('appliquer_migration', { nom: 'casse', sql: 'alter table avis add column a int; alter table avis add column a int' }); assert.match(rate.erreur, /already exists/);
  assert.ok(!(await appel('decrire_table', { table: 'avis' })).colonnes.some((x) => x.nom === 'a')); assert.equal((await appel('lister_migrations')).length, 1); assert.ok((await appel('appliquer_migration', { nom: 'Été', sql: 'select 1' })).erreur);
});
test('deux migrations dans la même seconde : chacune son numéro', async () => { const r = await Promise.all(['une', 'deux', 'trois'].map((nom) => appel('appliquer_migration', { nom, sql: `comment on table avis is '${nom}'` }))); const v = r.map((x) => x.version); assert.ok(r.every((x) => x.ok), JSON.stringify(r)); assert.equal(new Set(v).size, 3, v.join()); });
test('une fonction : posée, essayée, l’ancienne gardée, une faute rendue', async () => {
  const f = (contenu, chemin = 'index.ts') => appel('poser_fonction', { nom: 'bonjour', fichiers: [{ chemin, contenu }] });
  const un = await f("Deno.serve(() => new Response('un'))"); assert.ok(un.ok, un.erreur); assert.equal(un.adresse, 'http://api.exemple.fr/functions/v1/bonjour'); assert.ok(b.atelier.vus.some((v) => v.join() === 'redemarrer,functions'));
  const deux = await f("Deno.serve(() => new Response('deux'))"); assert.match(fs.readFileSync(path.join(b.sauv, deux.version_precedente.replace('sauvegardes/', ''), 'index.ts'), 'utf8'), /'un'/); assert.match((await appel('lire_fonction', { nom: 'bonjour' })).fichiers[0].contenu, /'deux'/);
  const faute = await f('FAUTE'); assert.equal(faute.ok, false); assert.match(faute.ne_demarre_pas, /démarre pas/); assert.match(faute.journaux, /functions/);
  for (const ch of ['../main/index.ts', '/etc/passwd', 'a/../../b', '..']) assert.match((await f('x', ch)).erreur, /refusé/, ch); assert.match((await f('x', 'autre.ts')).erreur, /index\.ts/); assert.match((await f('const k = "[clé masquée]"')).erreur, /Réglages/);
  for (const nom of ['main', '../x', 'Bonjour', '']) assert.ok((await appel('poser_fonction', { nom, fichiers: [{ chemin: 'index.ts', contenu: 'x' }] })).erreur, nom);
  assert.deepEqual((await appel('lister_fonctions')).map((x) => x.nom), ['bonjour']); assert.ok((await appel('retirer_fonction', { nom: 'bonjour' })).ok); assert.equal((await appel('lister_fonctions')).length, 0); assert.ok(fs.existsSync(path.join(b.fonctions, 'main')));
});
test('les réglages : Claude change, mais jamais un secret ni ses propres droits', async () => {
  const r = await appel('lire_reglages'); const t = JSON.stringify(r); assert.ok(!t.includes('un-vrai-secret')); assert.equal(r.reglages.find((x) => x.nom === 'GOOGLE_SECRET').secret, 'rempli'); assert.equal(r.reglages.find((x) => x.nom === 'SMTP_PASS').valeur, undefined); assert.equal(r.retour, 'http://api.exemple.fr/auth/v1/callback');
  assert.ok((await appel('changer_reglages', { valeurs: { SITE_URL: 'https://neuf.fr' } })).etat === 'ok'); assert.equal(b.atelier.env.get('SITE_URL'), 'https://neuf.fr'); const n = b.atelier.vus.length;
  for (const valeurs of [{ SMTP_PASS: 'x' }, { MILLIONS_MCP_ECRITURE: '1' }, { POSTGRES_PASSWORD: 'x' }, { SITE_URL: 'javascript:alert(1)' }, { SITE_URL: 'https://a.fr\nJWT_SECRET=x' }, { SITE_URL: 'https://a.fr$(id)`id`' }, {}]) assert.ok((await appel('changer_reglages', { valeurs })).erreur, JSON.stringify(valeurs));
  assert.equal(b.atelier.vus.length, n, 'rien n’est parti vers le serveur');
});
test('journaux, services, types, branchement, dossiers, modèles', async () => {
  assert.match((await appel('journaux', { service: 'auth' })).lignes, /auth/); assert.ok((await appel('journaux', { service: 'auth; id' })).erreur); assert.match((await appel('redemarrer_service', { service: 'rest' })).texte, /reparti/);
  assert.match((await appel('types_typescript')).fichier, /Database/); assert.ok((await appel('types_typescript', { schemas: ['a,b'] })).erreur);
  const s = await appel('brancher_un_site'); assert.match(s.code, /sb_publishable_exemple/); assert.ok(!JSON.stringify(s).includes('sb_secret')); assert.ok((await appel('creer_dossier_de_fichiers', { nom: 'photos' })).ok); assert.ok((await appel('creer_dossier_de_fichiers', { nom: 'Mes Photos' })).erreur);
  assert.ok((await appel('modeles_prets')).length >= 3); assert.ok((await appel('poser_modele', { cle: 'commentaires' })).ok); assert.ok((await appel('modeles_prets')).find((m) => m.cle === 'commentaires').deja_en_place);
});
test('la page Réglages : la personne met ses secrets, ils ne ressortent pas', { timeout: 60000 }, async () => {
  const fin = async (id) => { for (;;) { const r = (await web('GET', `reglages/${id}`)).d; if (r.etat === 'ok' || r.etat === 'erreur') return r; await new Promise((ok) => { setTimeout(ok, 50); }); } };
  assert.equal((await fin((await web('POST', 'reglages', { SMTP_PASS: 'n0uveau $#', MILLIONS_MCP_ECRITURE: '1' })).d.id)).etat, 'ok'); assert.equal(b.atelier.env.get('SMTP_PASS'), 'n0uveau $#'); assert.ok(!JSON.stringify((await web('GET', 'reglages')).d).includes('n0uveau'));
  assert.equal((await web('POST', 'cles', { nom: 'OPENAI_KEY', valeur: 'abc' })).code, 200); assert.ok((await web('GET', 'reglages')).d.cles.includes('OPENAI_KEY')); assert.equal((await web('POST', 'cles', { nom: 'a b', valeur: 'x' })).code, 400); assert.equal((await web('DELETE', 'cles/OPENAI_KEY')).code, 200);
  for (const id of ['../../etc/passwd', 'a'.repeat(24).toUpperCase()]) assert.equal((await web('GET', `reglages/${encodeURIComponent(id)}`)).code, 400); biscuit = ''; for (const p of ['reglages', 'journaux/auth', 'fonctions', 'migrations']) assert.equal((await web('GET', p)).code, 401);
});
