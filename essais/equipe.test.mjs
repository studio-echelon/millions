// Plusieurs personnes dans la console, chacune avec ses droits. Et claude.ai branché par un accord, avec le client officiel.
import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
import { banc } from './banc.mjs';
const req = createRequire(new URL('../console/serveur.mjs', import.meta.url)); const charge = (m) => import(pathToFileURL(req.resolve(m))); let b; const B = {};
const web = async (qui, m, p, d, h = {}) => { const r = await fetch(`${b.url}/api/${p}`, { method: m, headers: { 'x-millions': '1', cookie: B[qui] || '', ...h }, body: d === undefined ? undefined : JSON.stringify(d) }); const c = r.headers.get('set-cookie')?.split(';')[0]; return { s: r.status, d: await r.json().catch(() => null), c }; };
const entre = async (qui, d) => { const r = await web('personne', 'POST', 'entree', d); if (r.s === 200) B[qui] = r.c; return r.s; };
const invite = async (nom, role, mdp = `mot-de-passe-${nom}`) => { const r = await web('chef', 'POST', 'equipe', { nom, role }); assert.equal(r.s, 200, r.d?.erreur); const jeton = r.d.lien.split('#')[1]; const a = await web('personne', 'POST', 'invitation', { jeton, motDePasse: mdp }); assert.equal(a.s, 200, a.d?.erreur); B[nom] = a.c; return jeton; };
before(async () => { b = await banc({ port: 4650 }); assert.equal(await entre('chef', { motDePasse: 'mot-de-passe-essai' }), 200); }); after(() => b.fin());

test('inviter : un lien, une fois, un vrai mot de passe', async () => {
  assert.deepEqual((await web('personne', 'GET', 'entree')).d, { equipe: false });
  const r = await web('chef', 'POST', 'equipe', { nom: 'Léa', role: 'lecteur' }); assert.match(r.d.lien, /^http:\/\/localhost:4650\/invitation#[\w-]{43}$/); const jeton = r.d.lien.split('#')[1];
  assert.deepEqual((await web('personne', 'POST', 'invitation', { jeton })).d, { nom: 'Léa', role: 'lecteur' }); assert.equal((await web('personne', 'POST', 'invitation', { jeton, motDePasse: 'court' })).s, 400);
  const a = await web('personne', 'POST', 'invitation', { jeton, motDePasse: 'mot-de-passe-Léa' }); assert.equal(a.s, 200); B['Léa'] = a.c; assert.equal((await web('personne', 'POST', 'invitation', { jeton, motDePasse: 'mot-de-passe-Léa' })).s, 404);
  assert.deepEqual((await web('personne', 'GET', 'entree')).d, { equipe: true }); await invite('Hugo', 'editeur'); await invite('Inès', 'administrateur');
  assert.equal((await web('chef', 'POST', 'equipe', { nom: 'léa', role: 'lecteur' })).s, 409); assert.equal((await web('chef', 'POST', 'equipe', { nom: 'Propriétaire', role: 'lecteur' })).s, 409); assert.equal((await web('chef', 'POST', 'equipe', { nom: 'Noé', role: 'proprietaire' })).s, 400);
  const f = fs.readFileSync(path.join(b.sauv, '.equipe.json'), 'utf8'); assert.ok(!f.includes(jeton) && !f.includes('mot-de-passe')); if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(b.sauv, '.equipe.json')).mode & 0o77, 0);
});
test('entrer avec son nom, et ne pas deviner qui existe', async () => {
  assert.equal(await entre('Léa', { nom: ' léa ', motDePasse: 'mot-de-passe-Léa' }), 200); const faux = await web('personne', 'POST', 'entree', { nom: 'Léa', motDePasse: 'x' }); const inconnu = await web('personne', 'POST', 'entree', { nom: 'Personne', motDePasse: 'x' });
  assert.deepEqual([faux.s, faux.d], [inconnu.s, inconnu.d]); assert.equal((await web('personne', 'POST', 'entree', { nom: 'Léa', motDePasse: 'mot-de-passe-essai' })).s, 401); assert.equal(await entre('Léa', { nom: 'Léa', motDePasse: 'mot-de-passe-Léa' }), 200);
});
test('chaque rôle s’arrête où il doit', async () => {
  const projet = (await web('chef', 'GET', 'tables/public/projets')).d.lignes[0];
  const pas = { 'Léa': [['POST', 'tables/public/projets', { valeurs: { nom: 'x' } }], ['PATCH', 'tables/public/projets', { cle: { id: projet[0] }, valeurs: { nom: 'x' } }], ['DELETE', 'tables/public/projets', { cle: { id: projet[0] } }], ['POST', 'requete', { sql: 'delete from projets', ecriture: true }], ['POST', 'acces/public/messages', { ouvrir: true }], ['POST', 'comptes', { courriel: 'a@b.fr', motDePasse: 'azertyuiop' }], ['POST', 'sauvegardes', {}], ['POST', 'commandes', { nom: 'x', sql: 'select 1' }], ['POST', 'modeles/messages', {}]],
    Hugo: [['GET', 'equipe'], ['GET', 'reglages'], ['POST', 'reglages', { SITE_URL: 'https://x.fr' }], ['POST', 'branchement/secrete', {}], ['POST', 'branchement/mcp', {}], ['GET', 'sauvegardes/base-20261231-0300.dump'], ['POST', 'redemarrer/auth', {}], ['POST', 'retour', { quand: 'annuler' }], ['POST', 'projets/creer', { nom: 'x' }], ['GET', 'projets'], ['GET', 'journaux/auth'], ['POST', 'transfert', {}]],
    'Inès': [['PATCH', 'equipe/x', { role: 'lecteur' }], ['POST', 'equipe', { nom: 'Ami', role: 'administrateur' }], ['DELETE', 'equipe/x']] };
  for (const [qui, l] of Object.entries(pas)) for (const [m, p, d] of l) for (const autre of Object.keys(pas).slice(0, Object.keys(pas).indexOf(qui) + 1)) assert.equal((await web(autre, m, p, d)).s, 403, `${autre} ${m} ${p}`);
  for (const p of ['etat', 'tables', 'carte', 'comptes', 'fichiers', 'sauvegardes', 'commandes', 'branchement', 'moi']) assert.equal((await web('Léa', 'GET', p)).s, 200, p);
  assert.equal((await web('Hugo', 'PATCH', 'tables/public/projets', { cle: { id: projet[0] }, valeurs: { client: 'Hugo' } })).s, 200); assert.equal((await web('Inès', 'GET', 'reglages')).s, 200); assert.equal((await web('Inès', 'GET', 'projets')).d.length, 3); assert.equal((await web('Inès', 'GET', 'projets/boutique-essai')).d.changements[1].nom, 'index_avis');
});
test('qui regarde ne peut ni écrire, ni lire un secret, même en SQL', async () => {
  assert.equal((await web('Léa', 'POST', 'requete', { sql: 'select count(*) from projets' })).d.lignes[0][0], '132');
  for (const sql of ["do $$ begin commit; set transaction read write; execute 'delete from projets'; end $$", 'delete from projets', 'commit; delete from projets', 'set transaction read write; delete from projets', 'reset role; delete from projets', 'select encrypted_password from auth.users', 'select token from auth.refresh_tokens', 'select * from pg_authid']) assert.equal((await web('Léa', 'POST', 'requete', { sql })).s, 400, sql);
  await web('chef', 'POST', 'requete', { ecriture: true, sql: `create function public.envoi() returns text language sql as $$ select 'sk_live_${'a'.repeat(30)}' $$` }); assert.ok(!JSON.stringify((await web('Léa', 'GET', 'tables')).d).includes('sk_live_a'));
});
test('retirée ou changée, une session s’arrête tout de suite', async () => {
  const id = async (n) => (await web('chef', 'GET', 'equipe')).d.membres.find((x) => x.nom === n).id; await invite('Ancien', 'administrateur'); assert.equal((await web('Ancien', 'GET', 'moi')).d.role, 'administrateur');
  await web('chef', 'PATCH', `equipe/${await id('Ancien')}`, { role: 'lecteur' }); assert.equal((await web('Ancien', 'GET', 'reglages')).s, 403); await web('chef', 'DELETE', `equipe/${await id('Ancien')}`); assert.equal((await web('Ancien', 'GET', 'moi')).s, 401); assert.equal(await entre('x', { nom: 'Ancien', motDePasse: 'mot-de-passe-Ancien' }), 401);
  const avant = B.Hugo; assert.equal((await web('Hugo', 'POST', 'moi', { ancien: 'faux', nouveau: 'un-autre-mot-de-passe' })).s, 403); const r = await web('Hugo', 'POST', 'moi', { ancien: 'mot-de-passe-Hugo', nouveau: 'un-autre-mot-de-passe' }); assert.equal(r.s, 200); B.ancienHugo = avant; B.Hugo = r.c; assert.equal((await web('ancienHugo', 'GET', 'moi')).s, 401); assert.equal((await web('Hugo', 'GET', 'moi')).s, 200);
  // Changer l'identité dans le biscuit casse son sceau.
  const t = B.Hugo.split('='); const p = t[1].split('.'); p[2] = ''; B.faux = `millions=${p.join('.')}`; assert.equal((await web('faux', 'GET', 'moi')).s, 401);
});
test('le carnet dit qui a fait quoi, sans secret', async () => {
  await web('Hugo', 'POST', 'requete', { ecriture: true, sql: `update projets set client = 'sk_live_${'b'.repeat(30)}' where false` }); const { journal } = (await web('chef', 'GET', 'equipe')).d; const t = JSON.stringify(journal);
  assert.match(t, /"qui":"Hugo","quoi":"a modifié une ligne de public\.projets"/); assert.match(t, /a invité Hugo, en édition/); assert.match(t, /a passé Ancien en lecture/); assert.match(t, /a retiré Ancien de l’équipe/); assert.match(t, /a lancé du SQL : update projets/); assert.ok(!t.includes('sk_live_b') && !t.includes('mot-de-passe'));
});

/* ---------- claude.ai ---------- */
const RETOUR = 'https://claude.ai/api/mcp/auth_callback';
/** Joue claude.ai : le client officiel découvre, s'inscrit, renvoie la personne ici ; « dit » est ce qu'elle répond sur la page d'accord. */
async function brancher(qui, dit, memoire = {}) {
  const { Client } = await charge('@modelcontextprotocol/sdk/client/index.js'); const { StreamableHTTPClientTransport } = await charge('@modelcontextprotocol/sdk/client/streamableHttp.js'); let code;
  const foi = { redirectUrl: RETOUR, clientMetadata: { client_name: 'Claude', redirect_uris: [RETOUR], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }, state: () => 'etat-a-rendre', clientInformation: () => memoire.client, saveClientInformation: (x) => { memoire.client = x; }, tokens: () => memoire.jetons, saveTokens: (x) => { memoire.jetons = x; }, saveCodeVerifier: (x) => { memoire.verif = x; }, codeVerifier: () => memoire.verif,
    redirectToAuthorization: async (u) => { assert.equal(u.origin + u.pathname, `${b.url}/autoriser`); const demande = Object.fromEntries(u.searchParams); memoire.demande = demande; const vu = await web(qui, 'GET', `accord/demande?${u.searchParams}`); assert.equal(vu.s, 200, vu.d?.erreur); memoire.vu = vu.d; const r = await web(qui, 'POST', 'accord/reponse', { demande, ...dit }); const v = new URL(r.d.vers); assert.equal(v.origin + v.pathname, RETOUR); assert.equal(v.searchParams.get('state'), 'etat-a-rendre'); code = v.searchParams.get('code'); memoire.erreur = v.searchParams.get('error'); } };
  const voie = () => new StreamableHTTPClientTransport(new URL(`${b.url}/mcp`), { authProvider: foi }); const t = voie(); const c = new Client({ name: 'essai', version: '1' });
  try { await c.connect(t); } catch { if (!code) return { memoire }; await t.finishAuth(code); const c2 = new Client({ name: 'essai', version: '1' }); await c2.connect(voie()); return { c: c2, memoire, code }; } return { c, memoire };
}
const outils = async (c) => (await c.listTools()).tools.map((t) => t.name); const M = { proprio: {}, lea: {} };
test('claude.ai se branche tout seul, après un oui', async () => {
  const { c } = await brancher('chef', { oui: true, tout: false }, M.proprio); assert.equal(M.proprio.vu.maison, 'Claude'); assert.equal(M.proprio.vu.vers, 'claude.ai'); assert.equal(M.proprio.vu.peutTout, true); const l = await outils(c); assert.ok(l.includes('bilan') && l.includes('lire_reglages') && !l.includes('ecrire_sql')); await c.close();
  const tout = await brancher('chef', { oui: true, tout: true }); assert.ok((await outils(tout.c)).includes('ecrire_sql')); const r = await tout.c.callTool({ name: 'ecrire_sql', arguments: { sql: 'create table par_claude(id int)' } }); assert.ok(!r.isError, r.content[0].text); await tout.c.close(); assert.match(JSON.stringify((await web('chef', 'GET', 'equipe')).d.journal), /Claude, pour Propriétaire/);
  const non = await brancher('chef', { oui: false }); assert.equal(non.memoire.erreur, 'access_denied'); assert.ok(!non.c);
});
test('l’accès ne dépasse jamais les droits de la personne', async () => {
  const { c } = await brancher('Léa', { oui: true, tout: true }, M.lea); assert.equal(M.lea.vu.peutTout, false); const l = await outils(c); for (const n of ['ecrire_sql', 'lire_reglages', 'journaux', 'sauvegarder', 'ajouter_commande', 'lister_projets']) assert.ok(!l.includes(n), n); assert.ok(l.includes('lire_sql')); await c.close();
  const id = (await web('chef', 'GET', 'equipe')).d.membres.find((x) => x.nom === 'Léa').id; await web('chef', 'DELETE', `equipe/${id}`); assert.equal((await fetch(`${b.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${M.lea.jetons.access_token}` }, body: '{}' })).status, 401);
});
const poste = async (p, d) => { const r = await fetch(`${b.url}/oauth/${p}`, { method: 'POST', body: p === 'application' ? JSON.stringify(d) : new URLSearchParams(d), headers: p === 'application' ? { 'content-type': 'application/json' } : {} }); return { s: r.status, d: await r.json() }; };
test('renouveler, et couper un accès volé', async () => {
  const client_id = M.proprio.client.client_id; const un = M.proprio.jetons.refresh_token; const deux = await poste('jeton', { grant_type: 'refresh_token', refresh_token: un, client_id }); assert.equal(deux.s, 200); assert.equal((await poste('jeton', { grant_type: 'refresh_token', refresh_token: un, client_id })).s, 200); // réponse perdue en route
  assert.equal((await poste('jeton', { grant_type: 'refresh_token', refresh_token: un, client_id: 'autre' })).d.error, 'invalid_grant'); const { applications } = (await web('chef', 'GET', 'accord')).d; assert.equal(applications.length, 2); for (const a of applications) assert.equal((await web('chef', 'DELETE', `accord/${a.id}`)).s, 200);
  for (const t of [deux.d.access_token, M.proprio.jetons.access_token]) assert.equal((await fetch(`${b.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${t}` }, body: '{}' })).status, 401); assert.equal((await poste('jeton', { grant_type: 'refresh_token', refresh_token: deux.d.refresh_token, client_id })).d.error, 'invalid_grant');
});
const mcp = async (t) => (await fetch(`${b.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${t}` }, body: '{}' })).status;
test('un vieux renouvellement volé qui revient coupe l’accès', async () => {
  const m = {}; await (await brancher('Hugo', { oui: true }, m)).c.close(); const client_id = m.client.client_id; const tours = [m.jetons]; for (let i = 0; i < 3; i++) { const r = await poste('jeton', { grant_type: 'refresh_token', refresh_token: tours.at(-1).refresh_token, client_id }); assert.equal(r.s, 200); tours.push(r.d); }
  assert.notEqual(await mcp(tours[3].access_token), 401); assert.equal((await poste('jeton', { grant_type: 'refresh_token', refresh_token: tours[3].refresh_token.replace(/\.\d+\./, '.9.'), client_id })).s, 400); assert.notEqual(await mcp(tours[3].access_token), 401, 'un faux ne coupe personne');
  assert.equal((await poste('jeton', { grant_type: 'refresh_token', refresh_token: tours[0].refresh_token, client_id })).d.error, 'invalid_grant'); assert.equal(await mcp(tours[3].access_token), 401); assert.equal((await poste('jeton', { grant_type: 'refresh_token', refresh_token: tours[3].refresh_token, client_id })).d.error, 'invalid_grant');
});
test('changer son mot de passe coupe ce qu’on avait accordé', async () => {
  const m = {}; const p = {}; await (await brancher('Hugo', { oui: true }, m)).c.close(); await (await brancher('chef', { oui: true }, p)).c.close(); const r = await web('Hugo', 'POST', 'moi', { ancien: 'un-autre-mot-de-passe', nouveau: 'encore-un-autre-mot' }); assert.equal(r.s, 200); B.Hugo = r.c;
  assert.equal(await mcp(m.jetons.access_token), 401); assert.equal((await poste('jeton', { grant_type: 'refresh_token', refresh_token: m.jetons.refresh_token, client_id: m.client.client_id })).d.error, 'invalid_grant'); assert.notEqual(await mcp(p.jetons.access_token), 401);
  // Le propriétaire change le sien dans les réglages du serveur : la version inscrite dans l'accord ne correspond plus.
  const { creerEquipe } = await charge('./equipe.mjs').catch(() => import(new URL('../console/equipe.mjs', import.meta.url))); const neuve = creerEquipe({ dossier: b.sauv, patron: 'autre-version', refuse: (s, t) => { throw new Error(t); } }); const a = (await neuve.accords()).filter((x) => !x.membre); assert.ok(a.length); for (const x of a) assert.notEqual(x.v, await neuve.version(x.membre));
});
test('regarder ne déclenche rien, et personne ne pousse les autres dehors', async () => {
  await invite('Paul', 'administrateur'); const { c } = await brancher('Paul', { oui: true, tout: false }); const l = await outils(c); for (const n of ['sauvegarder', 'rattraper_doublon', 'ajouter_commande', 'ecrire_sql', 'regler', 'redemarrer']) assert.ok(!l.includes(n), n); await c.close();
  await invite('Zoé', 'lecteur'); const code_challenge = crypto.createHash('sha256').update('x').digest('base64url'); const { client_id } = (await poste('application', { redirect_uris: [RETOUR] })).d; const dit = []; for (let i = 0; i < 11; i++) dit.push((await web('Zoé', 'POST', 'accord/reponse', { oui: true, demande: { response_type: 'code', client_id, redirect_uri: RETOUR, code_challenge, code_challenge_method: 'S256' } })).s);
  assert.deepEqual(dit, [...Array(10).fill(200), 429]); assert.ok((await web('chef', 'GET', 'accord')).d.applications.some((x) => x.qui === 'Paul'));
});
test('une application inconnue, ou une demande trafiquée, n’obtient rien', async () => {
  for (const u of ['https://mechant.fr/retour', 'https://claude.ai.mechant.fr/x', 'https://claude.ai@mechant.fr/x', 'http://claude.ai/x', 'javascript:alert(1)', 'https://claude.ai:8443/api/mcp/x', 'https://claude.ai/api/mcp/x#a', 'https://claude.ai/ailleurs', 'https://claude.ai/api/mcp/../../x', 'https://vscode.dev/redirect']) assert.equal((await poste('application', { redirect_uris: [u] })).d.error, 'invalid_redirect_uri', u);
  const v = crypto.randomBytes(32).toString('base64url'); const defi = crypto.createHash('sha256').update(v).digest('base64url'); const { client_id } = (await poste('application', { client_name: '<b>Claude</b>', redirect_uris: [RETOUR] })).d; const bon = { response_type: 'code', client_id, redirect_uri: RETOUR, code_challenge: defi, code_challenge_method: 'S256' };
  const essai = async (x) => web('chef', 'POST', 'accord/reponse', { oui: true, demande: { ...bon, ...x } }); for (const x of [{ redirect_uri: 'https://mechant.fr/' }, { redirect_uri: 'https://claude.ai/ailleurs' }, { code_challenge_method: 'plain' }, { code_challenge: 'x' }, { client_id: `${client_id.split('.')[0]}.faux` }, { resource: 'https://autre.fr/mcp' }]) assert.equal((await essai(x)).s, 400, JSON.stringify(x));
  const code = new URL((await essai({})).d.vers).searchParams.get('code'); const prend = (x) => poste('jeton', { grant_type: 'authorization_code', code, client_id, redirect_uri: RETOUR, code_verifier: v, ...x }); assert.equal((await prend({ code_verifier: 'a'.repeat(50) })).d.error, 'invalid_grant'); assert.equal((await prend({})).d.error, 'invalid_grant', 'un code manqué ne resert pas');
  assert.equal((await web('personne', 'POST', 'accord/reponse', { oui: true, demande: bon })).s, 401); const r = await fetch(`${b.url}/mcp`, { method: 'POST', body: '{}' }); assert.equal(r.status, 401); assert.match(r.headers.get('www-authenticate'), /resource_metadata="http:\/\/localhost:4650\/\.well-known\/oauth-protected-resource\/mcp"/);
});
test('entrer chez soi ne rend pas des essais pour un autre', async () => {
  const vus = []; for (let i = 0; i < 3; i++) { for (let k = 0; k < 2; k++) vus.push(await entre('x', { nom: 'Paul', motDePasse: `faux-${i}${k}` })); assert.equal(await entre('Hugo', { nom: 'Hugo', motDePasse: 'encore-un-autre-mot' }), 200); } assert.deepEqual(vus, [401, 401, 401, 401, 401, 429]);
});
test('mille essais d’un coup ne passent pas', async () => { const r = await Promise.all(Array.from({ length: 40 }, () => web('personne', 'POST', 'entree', { nom: 'Inès', motDePasse: 'faux' }))); assert.ok(r.filter((x) => x.s === 429).length >= 34, r.map((x) => x.s).join()); });
