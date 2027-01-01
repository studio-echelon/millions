import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { banc } from './banc.mjs';
let b; let jeton;
const ap = async (m, c, d, h = {}) => { const r = await fetch(`${b.url}/api/${c}`, { method: m, headers: { cookie: jeton || '', 'x-millions': '1', ...h }, body: d === undefined ? undefined : typeof d === 'string' ? d : JSON.stringify(d) }); return { s: r.status, d: await r.json().catch(() => null), h: r.headers }; };
process.env.MILLIONS_ACTIVITE_MS = '300'; before(async () => { b = await banc({ port: 4200, panne: ['FONCTIONS'] }); }); after(() => b.fin());

test('rien sans mot de passe', async () => { for (const c of ['etat', 'activite', 'carte', 'structure/public/projets', 'tables', 'comptes', 'branchement', 'sauvegardes']) assert.equal((await ap('GET', c)).s, 401); assert.equal((await ap('POST', 'requete', { sql: 'select 1' })).s, 401); });
test('session falsifiée refusée', async () => { assert.equal((await ap('GET', 'etat', undefined, { cookie: `millions=${Date.now() + 1e9}.abc.fausse` })).s, 401); });
test('entrée', async () => { assert.equal((await ap('POST', 'entree', { motDePasse: 'non' })).s, 401); const r = await ap('POST', 'entree', { motDePasse: 'mot-de-passe-essai' }); assert.equal(r.s, 200); const c = r.h.get('set-cookie'); assert.match(c, /HttpOnly; SameSite=Strict/); jeton = c.split(';')[0]; });
test('demandes venues d’ailleurs refusées', async () => { assert.equal((await ap('POST', 'requete', { sql: 'select 1' }, { 'x-millions': '0' })).s, 403); assert.equal((await ap('POST', 'requete', { sql: 'select 1' }, { origin: 'https://mechant.fr' })).s, 403); });
test('état', async () => { const { d } = await ap('GET', 'etat'); assert.equal(d.services.filter((s) => !s.ok).map((s) => s.cle).join(), 'fonctions'); assert.equal(d.comptes, 248); assert.equal(d.base.tables, 4); });
test('tables : page, tri, recherche', async () => {
  const p = 'tables/public/projets'; let { d } = await ap('GET', p); assert.equal(d.total, 132); assert.equal(d.lignes.length, 50);
  ({ d } = await ap('GET', `${p}?page=2`)); assert.equal(d.lignes.length, 32);
  ({ d } = await ap('GET', `${p}?tri=vues&sens=desc`)); assert.ok(Number(d.lignes[0][4]) >= Number(d.lignes[1][4]));
  ({ d } = await ap('GET', `${p}?colonne=client&texte=lumen`)); assert.equal(d.total, 33);
  ({ d } = await ap('GET', `${p}?colonne=client&texte=%25`)); assert.equal(d.total, 0);
});
test('injection par les noms', async () => { assert.equal((await ap('GET', 'tables/public/projets?tri=id;drop table projets')).s, 400); assert.equal((await ap('GET', `tables/public/${encodeURIComponent('projets"; drop table projets; --')}`)).s, 404); assert.equal((await ap('GET', 'tables/auth/users')).s, 404); assert.equal((await ap('PATCH', 'tables/public/projets', { valeurs: { 'nom"=1--': 'x' }, cle: { id: 1 } })).s, 400); });
test('lignes : ajouter, modifier, supprimer', async () => {
  const p = 'tables/public/projets'; assert.equal((await ap('POST', p, { valeurs: { nom: 'L\'essai "1"', reglages: '{"a":1}' } })).s, 200);
  let l = (await ap('GET', `${p}?colonne=nom&texte=essai`)).d.lignes[0]; assert.equal(l[1], 'L\'essai "1"');
  assert.equal((await ap('PATCH', p, { cle: { id: l[0] }, valeurs: { client: 'Neuf', vues: null, en_ligne: 'true' } })).s, 200);
  l = (await ap('GET', `${p}?colonne=nom&texte=essai`)).d.lignes[0]; assert.deepEqual([l[2], l[3], l[4]], ['Neuf', 'true', null]);
  assert.equal((await ap('PATCH', p, { cle: {}, valeurs: { client: 'x' } })).s, 400);
  assert.equal((await ap('DELETE', p, { cle: { id: l[0] } })).s, 200); assert.equal((await ap('GET', p)).d.total, 132);
  assert.equal((await ap('DELETE', 'tables/public/journal', { cle: {} })).s, 400);
});
test('ouvrir une table active la protection', async () => {
  let t = (await ap('GET', 'tables')).d.find((x) => x.nom === 'messages'); assert.equal(t.api, false);
  assert.equal((await ap('POST', 'acces/public/messages', { ouvrir: true })).s, 200); t = (await ap('GET', 'tables')).d.find((x) => x.nom === 'messages'); assert.ok(t.api && t.rls);
  await ap('POST', 'acces/public/messages', { ouvrir: false }); t = (await ap('GET', 'tables')).d.find((x) => x.nom === 'messages'); assert.equal(t.api, false);
});
test('demande vide ou réponse énorme : un refus clair, pas une panne', async () => {
  for (const d of [null, 0, 'x', true]) assert.equal((await ap('POST', 'requete', d)).s, 400); const r = await ap('POST', 'requete', { sql: "select repeat('x', 90000000)" }); assert.equal(r.s, 413, r.d.erreur); assert.equal((await ap('POST', 'requete', { sql: 'select 1 un' })).d.lignes[0][0], '1');
});
test('requêtes', async () => {
  let r = await ap('POST', 'requete', { sql: 'select 1 a, null b; select generate_series(1,900) n' }); assert.equal(r.d.total, 900); assert.equal(r.d.lignes.length, 500);
  r = await ap('POST', 'requete', { sql: 'delete from projets' }); assert.equal(r.s, 400); assert.match(r.d.erreur, /Lecture seule/);
  r = await ap('POST', 'requete', { sql: 'selec 1' }); assert.equal(r.d.position, 1);
  r = await ap('POST', 'requete', { sql: 'create table essai(a int)', ecriture: true }); assert.equal(r.d.commande, 'CREATE');
  r = await ap('POST', 'requete', { sql: "select '{\"a\":1}'::jsonb j, now() d, true v, 12 n" }); assert.equal(r.d.lignes[0][0], '{"a":1}'); assert.equal(r.d.lignes[0][2], 'true');
});
test('carte et structure', async () => {
  const { d } = await ap('GET', 'carte'); const s = d.find((x) => x.nom === 'scenes'); assert.deepEqual(s.colonnes.find((c) => c.nom === 'projet_id').vers, { schema: 'public', nom: 'projets', colonne: 'id' });
  assert.equal(s.colonnes.find((c) => c.nom === 'id').cle, true); assert.equal(s.colonnes.filter((c) => c.vers).length, 1); assert.ok(!d.some((x) => x.schema === 'auth')); assert.ok(d.find((x) => x.nom === 'journal').colonnes.every((c) => !c.cle));
  const r = await ap('GET', 'structure/public/scenes'); assert.equal(r.d.acces[0].nom, 'lecture'); assert.ok(r.d.index.some((x) => x.includes('scenes_pkey'))); assert.equal((await ap('GET', 'structure/auth/users')).s, 404);
});
test('activité : une mesure par passage, des nombres', async () => {
  let d; for (let i = 0; i < 40 && !(d?.points.length > 1); i++) { await new Promise((ok) => setTimeout(ok, 100)); ({ d } = await ap('GET', 'activite')); }
  const p = d.points.at(-1); for (const k of ['t', 'requetes', 'connexions', 'processeur', 'memoire']) assert.equal(typeof p[k], 'number', k); assert.ok(p.requetes >= 0 && p.memoire <= 100);
});
test('comptes', async () => {
  assert.equal((await ap('POST', 'comptes', { courriel: 'neuf@exemple.fr', motDePasse: 'azertyuiop' })).s, 200); assert.match((await ap('POST', 'comptes', { courriel: 'neuf@exemple.fr', motDePasse: 'azertyuiop' })).d.erreur, /déjà/);
  let c = (await ap('GET', 'comptes?texte=neuf')).d.comptes[0]; await ap('PATCH', `comptes/${c.id}`, { bloque: true }); c = (await ap('GET', 'comptes?texte=neuf')).d.comptes[0]; assert.equal(c.bloque, true);
  assert.equal((await ap('DELETE', `comptes/${c.id}`)).s, 200); assert.equal((await ap('GET', 'comptes?texte=neuf')).d.total, 0); assert.equal((await ap('DELETE', 'comptes/..%2f..')).s, 400);
});
test('fichiers', async () => {
  assert.equal((await ap('POST', `fichiers/modeles-3d?chemin=${encodeURIComponent('été/a b.glb')}`, 'contenu')).s, 200); const l = (await ap('GET', `fichiers/modeles-3d?dans=${encodeURIComponent('été')}`)).d; assert.equal(l.suite, false); assert.deepEqual([l.liste[0].nom, l.liste[0].taille], ['a b.glb', 7]);
  assert.equal((await ap('POST', 'fichiers/modeles-3d?chemin=../x', 'a')).s, 400); assert.equal((await ap('DELETE', `fichiers/modeles-3d?chemin=${encodeURIComponent('été/a b.glb')}`)).s, 200);
});
test('sauvegardes', async () => {
  fs.writeFileSync(path.join(b.sauv, 'base-20261231-0300.dump'), 'abc'); await ap('POST', 'sauvegardes'); assert.ok(fs.existsSync(path.join(b.sauv, '.demande'))); const { d } = await ap('GET', 'sauvegardes'); assert.equal(d.liste.length, 1); assert.equal(d.enCours, true);
  const f = await fetch(`${b.url}/api/sauvegardes/base-20261231-0300.dump`, { headers: { cookie: jeton } }); assert.equal(await f.text(), 'abc'); assert.equal((await ap('GET', 'sauvegardes/..%2f.demande')).s, 404);
});
test('pages : pas de sortie du dossier public', async () => { const r = await fetch(`${b.url}/..%2fserveur.mjs`); assert.match(await r.text(), /<!doctype html>/); });
test('essais de mot de passe freinés', async () => { let s; for (let i = 0; i < 7; i++) s = (await ap('POST', 'entree', { motDePasse: 'x' })).s; assert.equal(s, 429); });
