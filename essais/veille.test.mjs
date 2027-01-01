import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { banc } from './banc.mjs'; import os from 'node:os'; import { creerVeille } from '../console/veille.mjs';
let b; let c; let biscuit; const recues = []; const dort = (s) => new Promise((r) => setTimeout(r, s * 1000));
const boite = http.createServer(async (q, r) => { let t = ''; for await (const x of q) t += x; recues.push(t); r.end('ok'); }).listen(4750);
const mcp = async (name, args = {}) => { const r = await fetch(`${b.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${'jeton-mcp-essai-'.repeat(3)}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }); const x = (await r.json()).result; assert.ok(!x.isError, x.content[0].text); return JSON.parse(x.content[0].text); };
const ap = async (m, p, d) => { const r = await fetch(`${b.url}/api/${p}`, { method: m, headers: { 'x-millions': '1', cookie: biscuit || '' }, body: d && JSON.stringify(d) }); biscuit ||= r.headers.get('set-cookie')?.split(';')[0]; return { s: r.status, d: await r.json() }; };
const attend = async (f, quoi) => { for (let i = 0; i < 60; i++) { if (await f()) return; await dort(0.25); } assert.fail(`rien vu : ${quoi}`); };
const cles = async () => (await mcp('bilan')).problemes.map((x) => x.cle);
before(async () => { b = await banc({ port: 4700, alerte: 'http://localhost:4750/', veille: '400' }); c = b.base.getPgClient(); await c.connect(); await ap('POST', 'entree', { motDePasse: 'mot-de-passe-essai' }); });
after(async () => { await c.end().catch(() => {}); await b.fin(); boite.close(); boite.closeAllConnections(); });

test('prévient de lui-même : pas de sauvegarde, pas de copie ailleurs', async () => { await attend(() => recues.join().includes('Aucune sauvegarde') && recues.join().includes('ne quittent pas ce serveur'), 'alerte de sauvegarde'); });
test('dit quand c’est réglé', async () => { fs.writeFileSync(path.join(b.sauv, 'base-20261231-030000.dump'), 'x'); fs.writeFileSync(path.join(b.sauv, '.copie-externe'), ''); await attend(() => recues.join().includes('Réglé : Aucune sauvegarde') && recues.join().includes('Réglé : Les sauvegardes ne quittent pas'), 'retour au calme'); });
test('une seule alerte par problème', async () => { const n = recues.length; await dort(2); assert.equal(recues.length, n); assert.equal(recues.join('\n').split('À voir : Aucune sauvegarde.').length - 1, 1); });
test('un pic ne dérange personne, une vraie surcharge oui, une seule fois', async () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'millions-pic-')); let part = 0.2; const lus = []; const s = http.createServer(async (q, r) => { let t = ''; for await (const x of q) t += x; lus.push(t); r.end(); }).listen(4751);
  const etat = async () => ({ services: [], memoire: { utilise: 1, total: 10 }, processeur: { part, coeurs: 4 }, sauvegarde: { date: new Date() }, base: null }); fs.writeFileSync(path.join(dossier, '.copie-externe'), '');
  const v = creerVeille({ dossier, etat, bassin: { query: async () => ({ rows: [] }) }, nom: 'essai', alerteUrl: 'http://localhost:4751/', heures: 1, periode: 1e9, duree: 600 }); const passe = async (ms) => { const fin = Date.now() + ms; while (Date.now() < fin) { await v.bilan(); await dort(0.04); } };
  await passe(100); part = 1; await passe(250); part = 0.2; await passe(250); part = 1; await passe(250); assert.equal(lus.length, 0, lus.join());
  await passe(800); assert.equal(lus.length, 1); assert.match(lus[0], /processeur est au maximum/); part = 0.2; await passe(200); part = 1; await passe(200); assert.equal(lus.length, 1); part = 0.2; await passe(1000); assert.equal(lus.length, 2); assert.match(lus[1], /Réglé : Le processeur/); s.close(); s.closeAllConnections();
});
test('sauvegarde ratée ou en retard', async () => {
  fs.writeFileSync(path.join(b.sauv, '.erreur'), 'No space left on device'); await attend(() => recues.join().includes('URGENT : La dernière sauvegarde a échoué'), 'échec'); fs.rmSync(path.join(b.sauv, '.erreur'));
  const v = new Date(Date.now() - 5 * 3600e3); fs.utimesSync(path.join(b.sauv, 'base-20261231-030000.dump'), v, v); assert.ok((await mcp('bilan')).problemes.some((x) => x.titre === 'Les sauvegardes ont pris du retard')); fs.writeFileSync(path.join(b.sauv, 'base-20261231-040000.dump'), 'x');
});
test('serveur de secours : prêt ne dérange personne, muet ou en panne oui', async () => {
  const f = path.join(b.sauv, '.secours'); const pose = (etat, age, message = '') => { const t = Math.floor(Date.now() / 1000) - age; fs.writeFileSync(f, `role=attente\netat=${etat}\nvu=${t}\njusque=${t - 3}\nversion=0.4.0\nmessage=${message}\n`); }; const titre = async () => (await mcp('bilan')).problemes.find((x) => x.cle === 'secours')?.titre;
  pose('ok', 5); await dort(0.6); assert.equal(await titre(), undefined); assert.equal((await ap('GET', 'sauvegardes')).d.secours.etat, 'ok');
  pose('ok', 1200); await attend(async () => (await titre()) === 'Le serveur de secours ne répond plus', 'silence'); pose('erreur', 5, 'la base ne s’allume pas'); await attend(async () => (await titre()) === 'Le serveur de secours demande un geste', 'panne');
  fs.rmSync(f); await attend(async () => !(await titre()), 'retour au calme');
});
test('failles d’accès repérées', async () => {
  await c.query(`grant usage on schema public to anon, authenticated; create table fuite(id int primary key, secret text); grant select on fuite to anon;
    create table ouverte(id int primary key); alter table ouverte enable row level security; grant insert on ouverte to anon; create policy tout on ouverte for insert to anon with check (true);
    create view liste_comptes as select email from auth.users; grant select on liste_comptes to anon; create view saine with (security_invoker=on) as select 1 un; grant select on saine to anon;
    create table compteur(id serial primary key); select setval('compteur_id_seq', 2000000000); create table interne(id int); create function appelle() returns text language sql as $f$ select 'Bearer eyJaaaaaaaaaaaa.bbbbbbbbbbbbbb.cccccccccccc'::text; $f$;`);
  const l = await cles(); for (const k of ['sans-protection:fuite', 'ecriture-libre:ouverte (tout)', 'vue-ouverte:liste_comptes', 'compteur-plein:compteur_id_seq', 'sans-cle:interne', 'lien-sans-index:scenes.projet_id', 'cle-en-dur:La fonction appelle']) assert.ok(l.includes(k), `${k} absent de ${l}`);
  assert.ok(!l.includes('vue-ouverte:saine')); assert.ok(!l.some((k) => k.startsWith('sans-protection:') && k !== 'sans-protection:fuite'));
  await attend(() => recues.join().includes('URGENT : La table fuite est ouverte à tout Internet'), 'alerte de faille');
  const x = await mcp('bilan'); assert.match(x.verdict, /urgent/); assert.equal(x.problemes[0].gravite, 'urgent');
  await c.query('alter table fuite enable row level security; drop policy tout on ouverte'); const s = await cles(); assert.ok(!s.includes('sans-protection:fuite')); assert.ok(!s.includes('ecriture-libre:ouverte (tout)'));
});
test('inscriptions de robots, blocage', async () => {
  await c.query("insert into auth.users(email, created_at) select 'robot'||g||'@exemple.fr', now() from generate_series(1,80) g"); await attend(() => recues.join().includes('80 inscriptions en une heure'), 'robots');
});
test('plan complet de la base', async () => { const p = await mcp('plan_de_la_base'); assert.ok(p.tables.some((t) => t.table === 'public.projets')); assert.ok(p.colonnes['public.projets'].some((x) => x.startsWith('nom text obligatoire'))); assert.ok(p.regles_d_acces.some((r) => r.regle === 'lecture')); assert.ok(p.contraintes.some((x) => /scenes : FOREIGN KEY/.test(x)), p.contraintes.join()); });
test('modèles posés sans créer de faille', async () => {
  await c.query('alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant all on functions to anon, authenticated, service_role');
  const avant = (await mcp('bilan')).problemes.map((x) => x.cle); const l = (await ap('GET', 'modeles')).d; assert.equal(l.length, 3);
  for (const x of l) { const r = await ap('POST', `modeles/${x.cle}`); assert.equal(r.s, 200, JSON.stringify(r.d)); assert.equal((await ap('POST', `modeles/${x.cle}`)).s, 409); }
  assert.ok((await ap('GET', 'modeles')).d.every((x) => x.pose)); assert.equal((await ap('POST', 'modeles/__proto__')).s, 404);
  assert.deepEqual((await cles()).filter((k) => !avant.includes(k)), []);
});
test('base arrêtée : alerte, et les failles connues ne passent pas pour réglées', async () => {
  await c.query('create table fuite2(id int primary key)'); assert.ok((await cles()).includes('sans-protection:fuite2')); await c.end(); recues.length = 0;
  await b.base.stop(); await attend(() => recues.join().includes('URGENT : Base de données ne répond plus'), 'panne de base'); assert.ok(!recues.some((x) => /Réglé[^"]*(fuite|journal|scenes)/.test(x))); const x = await mcp('bilan'); assert.equal(x.controles_de_la_base_complets, false); assert.ok(x.problemes.some((p) => p.cle === 'sans-protection:fuite2'));
});
