import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
import { banc } from './banc.mjs';
// Le vrai client MCP officiel, celui du dossier console.
const req = createRequire(new URL('../console/serveur.mjs', import.meta.url)); const charge = (m) => import(pathToFileURL(req.resolve(m)));
const JETON = 'jeton-mcp-essai-'.repeat(3); let b; let e; const clients = [];
async function client(url, jeton = JETON) {
  const { Client } = await charge('@modelcontextprotocol/sdk/client/index.js'); const { StreamableHTTPClientTransport } = await charge('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const c = new Client({ name: 'essai', version: '1' }); await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${jeton}` } } })); clients.push(c); return c;
}
const appel = async (c, name, a = {}) => { const r = await c.callTool({ name, arguments: a }); const t = r.content[0].text; return r.isError ? { erreur: t } : JSON.parse(t); };
before(async () => { [b, e] = await Promise.all([banc({ port: 4400 }), banc({ port: 4500, ecriture: true })]); });
after(async () => { for (const c of clients) await c.close(); await Promise.all([b.fin(), e.fin()]); });

test('outils proposés, sans écriture par défaut', async () => { const c = await client(b.url); assert.deepEqual((await c.listTools()).tools.map((t) => t.name), ['bilan', 'plan_de_la_base', 'etat_du_serveur', 'lister_tables', 'decrire_table', 'lire_sql', 'brancher_un_site', 'types_typescript', 'lister_migrations', 'lister_fonctions', 'lire_fonction', 'journaux', 'lire_reglages', 'modeles_prets', 'points_de_retour', 'lister_projets', 'changements_de_la_copie', 'etat_du_transfert', 'sauvegarder', 'etat_du_doublon', 'rattraper_doublon', 'lister_commandes', 'lancer_commande', 'ajouter_commande']); });
test('lecture', async () => {
  const c = await client(b.url); assert.equal((await appel(c, 'etat_du_serveur')).comptes, 248); assert.equal((await appel(c, 'lister_tables')).length, 4);
  const t = await appel(c, 'decrire_table', { table: 'scenes' }); assert.equal(t.acces[0].nom, 'lecture'); assert.equal(t.index.length, 1);
  const r = await appel(c, 'lire_sql', { sql: 'select client, count(*) n from projets group by 1 order by 1' }); assert.deepEqual(r.lignes[0], { client: 'Atelier Nord', n: '33' });
  assert.equal((await appel(c, 'lire_sql', { sql: 'select generate_series(1,900) n' })).lignes.length, 200);
});
test('impossible d’écrire en lecture seule', async () => {
  const c = await client(b.url);
  for (const sql of ['delete from projets', 'commit; delete from projets', 'set transaction read write; delete from projets', "with x as (delete from projets returning 1) select * from x", "select set_config('transaction_read_only','off',true), query_to_xml('delete from projets returning 1',true,true,'')", 'drop table projets', "copy (select 1) to program 'exit 0'", "copy projets to '/tmp/x'", "do $x$ begin copy (select 1) to program 'exit 0'; end $x$", "do $x$ begin reset role; set local role postgres; end $x$", "select pg_read_file('postgresql.conf')", 'select pg_reload_conf()', 'select lo_creat(-1)', "do $$ begin execute 'delete from projets'; end $$"]) assert.ok((await appel(c, 'lire_sql', { sql })).erreur, `aurait dû être refusé : ${sql}`);
  assert.equal((await appel(c, 'lire_sql', { sql: 'select count(*) n from projets' })).lignes[0].n, '132'); assert.ok((await appel(c, 'ecrire_sql', { sql: 'delete from projets' })).erreur);
});
test('la lecture voit tout, même derrière la protection par ligne', async () => { const c = await client(b.url); assert.equal((await appel(c, 'lire_sql', { sql: 'select count(*) n from auth.users' })).lignes[0].n, '248'); assert.equal((await appel(c, 'lire_sql', { sql: 'select count(*) n from scenes' })).lignes[0].n, '40'); });
test('les mots de passe et les jetons ne se lisent pas', async () => {
  const c = await client(b.url);
  for (const sql of ['select * from auth.users', 'select encrypted_password from auth.users', 'select u from auth.users u', 'select token from auth.refresh_tokens', "select query_to_xml('select token from auth.refresh_tokens',true,true,'')", 'select secret from auth.mfa_factors', 'select rolpassword from pg_authid', 'select * from pg_shadow']) assert.ok((await appel(c, 'lire_sql', { sql })).erreur, `aurait dû être refusé : ${sql}`);
  assert.match((await appel(c, 'lire_sql', { sql: 'select * from auth.users' })).erreur, /nommez les colonnes/); assert.equal((await appel(c, 'lire_sql', { sql: 'select id, email, created_at from auth.users limit 3' })).lignes.length, 3);
});
test('une table créée après coup se lit tout de suite, une clé en dur est masquée', async () => {
  const c = await client(e.url); const cle = `eyJ${'a'.repeat(20)}.${'b'.repeat(20)}.${'c'.repeat(20)}`;
  for (const sql of ['create schema neuf', 'create table neuf.t(i int)', 'insert into neuf.t values(7)', 'create function neuf.f() returns trigger language plpgsql as $$ begin return new; end $$', `create trigger appel after insert on neuf.t for each row execute function neuf.f('{"Authorization":"Bearer ${cle}"}')`]) assert.ok(!(await appel(c, 'ecrire_sql', { sql })).erreur, sql);
  assert.equal((await appel(c, 'lire_sql', { sql: 'select i from neuf.t' })).lignes[0].i, '7'); const p = JSON.stringify(await appel(c, 'plan_de_la_base')); assert.ok(p.includes('clé masquée') && !p.includes(cle));
});
test('écriture quand elle est permise', async () => { const c = await client(e.url); assert.equal((await appel(c, 'ecrire_sql', { sql: "insert into journal(quoi) values('claude')" })).total, 1); assert.equal((await appel(c, 'lire_sql', { sql: 'select count(*) n from journal' })).lignes[0].n, '2'); });
test('commandes : lancer, ajouter, et les retrouver dans Claude', async () => {
  const c = await client(b.url); const noms = async () => (await c.listPrompts()).prompts.map((p) => p.name); assert.ok((await noms()).includes('inscrits')); assert.equal((await appel(c, 'etat_du_doublon')).actif, false); assert.ok((await appel(c, 'rattraper_doublon')).erreur);
  assert.equal((await appel(c, 'lancer_commande', { nom: 'inscrits' })).lignes.length, 14); assert.ok((await appel(c, 'lancer_commande', { nom: 'place' })).lignes.length > 3); assert.equal((await appel(c, 'lancer_commande', { nom: 'fichiers' })).total, 0);
  assert.equal((await appel(c, 'lancer_commande', { nom: 'compte', valeur: 'p24@' })).total, 1); assert.match((await appel(c, 'lancer_commande', { nom: 'compte' })).erreur, /valeur/); assert.match((await appel(c, 'lancer_commande', { nom: 'compte', valeur: "x' or true --" })).total + '', /^0$/); assert.match((await appel(c, 'lancer_commande', { nom: 'revenus' })).erreur, /absente/);
  const neuve = { nom: 'projets-de', description: 'Les projets d’un client', sql: 'select nom from projets where client = $1;' }; assert.ok((await appel(c, 'ajouter_commande', neuve)).ok); assert.equal((await appel(c, 'lancer_commande', { nom: 'projets-de', valeur: 'Lumen' })).total, 33);
  const p = (await c.listPrompts()).prompts.find((x) => x.name === 'projets-de'); assert.equal(p.arguments[0].name, 'valeur'); assert.match((await c.getPrompt({ name: 'projets-de', arguments: { valeur: 'Lumen' } })).messages[0].content.text, /"Lumen"/);
  for (const x of [neuve, { ...neuve, nom: 'bilan' }, { ...neuve, nom: 'Été !' }, { ...neuve, nom: 'casse', sql: 'delete from projets' }, { ...neuve, nom: 'casse', sql: 'select 1; drop table projets' }, { ...neuve, nom: 'casse', sql: 'select nimporte from quoi' }]) assert.ok((await appel(c, 'ajouter_commande', x)).erreur, x.nom + x.sql);
  assert.equal((await appel(c, 'lancer_commande', { nom: 'place' })).erreur, undefined);
});
test('portes fermées', async () => {
  const p = (h, m = 'POST') => fetch(`${b.url}/mcp`, { method: m, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...h }, body: m === 'POST' ? '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' : undefined }).then((r) => r.status);
  assert.equal(await p({}), 401); assert.equal(await p({ authorization: `Bearer ${JETON}`, origin: 'https://mechant.fr' }), 403); assert.equal(await p({ authorization: `Bearer ${JETON}` }, 'GET'), 405); assert.equal(await p({ authorization: `Bearer ${JETON}` }), 200);
  let s; for (let i = 0; i < 7; i++) s = await p({ authorization: 'Bearer non' }); assert.equal(s, 429);
});
