// Par MCP seulement, tout le travail sur une vraie installation : table, règles, fonction, réglages. Personne n'ouvre le serveur.
// sudo node essais/mcp-complet.mjs
import fs from 'node:fs'; import assert from 'node:assert/strict'; import { R, api, bilan, con, connexion, dit, dort, entre, env, jusqua, lance, lisEnv, sql, tente } from './vraie.mjs';
const A = env.MILLIONS_API; const C = env.MILLIONS_CONSOLE; let n = 0;
const rpc = async (method, params) => (await (await fetch(`${C}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${env.MILLIONS_MCP_JETON}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) })).json()).result;
const outils = async () => (await rpc('tools/list')).tools.map((t) => t.name); const appel = async (name, a = {}) => { const r = await rpc('tools/call', { name, arguments: a }); const t = r.content[0].text; return r.isError ? { erreur: t } : JSON.parse(t); };
const bon = (r) => { assert.ok(!r.erreur, r.erreur); return r; }; const dedans = (c, ...a) => dit('docker', 'exec', c, ...a);
/** Comme la page Réglages : pose la demande, puis suit la réponse même si la console redémarre. */
const regle = async (v) => { const { id } = await con('POST', 'reglages', v); return jusqua('réglage', async () => { const r = await con('GET', `reglages/${id}`); assert.ok(['ok', 'erreur'].includes(r.etat), r.etat); return r; }, 200); };

await entre();
await tente('au départ, l’accès MCP regarde seulement', async () => { const l = await outils(); assert.ok(l.includes('bilan') && !l.includes('appliquer_migration') && !l.includes('poser_fonction')); assert.ok(bon(await appel('lire_reglages')).reglages.length > 40); });
await tente('la personne le laisse tout faire, depuis la console', async () => { const t = Date.now(); const r = await regle({ MILLIONS_MCP_ECRITURE: '1' }); assert.equal(r.etat, 'ok', r.texte); await entre(); assert.ok((await outils()).includes('poser_fonction')); console.log(`    ${Math.round((Date.now() - t) / 1000)} s`); });
await tente('une table avec ses règles, essayée puis posée, une sauvegarde avant', async () => {
  const q = `create table public.avis(id bigint generated always as identity primary key, auteur uuid not null default auth.uid() references auth.users(id), note int not null check (note between 1 and 5));
alter table public.avis enable row level security; create policy lire on public.avis for select using (true); create policy ecrire on public.avis for insert to authenticated with check (auteur = (select auth.uid()));
grant select on public.avis to anon, authenticated; grant insert (note) on public.avis to authenticated;`;
  bon(await appel('essayer_sql', { sql: q })); assert.equal((await sql("select to_regclass('public.avis')"))[0][0], null);
  const r = bon(await appel('appliquer_migration', { nom: 'ajoute_avis', sql: q })); assert.equal(r.URGENT, undefined, r.URGENT); assert.ok(fs.existsSync(`${R}/sauvegardes/${r.sauvegarde_avant}`)); assert.equal(bon(await appel('lister_migrations'))[0].nom, 'ajoute_avis');
  assert.equal((await sql("select tableowner from pg_tables where tablename = 'avis'"))[0][0], 'postgres');
});
await tente('le site s’en sert tout de suite', async () => {
  await con('POST', 'comptes', { courriel: 'essai@exemple.fr', motDePasse: 'essai-complet-1' }); const j = await connexion();
  await jusqua('avis', async () => { const r = await api('/rest/v1/avis', { method: 'POST', body: '{"note":5}' }, j); assert.equal(r.s, 201, JSON.stringify(r.d)); }); assert.equal((await api('/rest/v1/avis?select=note')).d[0].note, 5); assert.ok((await api('/rest/v1/avis', { method: 'POST', body: '{"note":1}' })).s >= 400);
});
await tente('ce qui a été fait dans la console se change aussi', async () => { await sql('create table public.vieille(id int primary key)'); bon(await appel('appliquer_migration', { nom: 'elargit_vieille', sql: 'alter table public.vieille add column mot text; alter table public.vieille enable row level security' })); });
await tente('les types TypeScript et de quoi brancher le site', async () => { const t = bon(await appel('types_typescript')).fichier; assert.match(t, /avis: \{/); const b = bon(await appel('brancher_un_site')); assert.equal(b.adresse, A); assert.ok(b.code.includes(env.SUPABASE_PUBLISHABLE_KEY) && !JSON.stringify(b).includes(env.SUPABASE_SECRET_KEY)); });

/** Combien de temps les visiteurs perdent les fonctions pendant qu'on en remplace une. */
const coupure = async (fait) => { let fini = false; let perdu = 0; const guet = (async () => { while (!fini) { const t = Date.now(); const r = await fetch(`${A}/functions/v1/bonjour`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY }, signal: AbortSignal.timeout(3000) }).catch(() => null); if (!r || r.status >= 500) { await dort(0.1); perdu += Date.now() - t; } else await dort(0.1); } })(); const t = Date.now(); const r = await fait(); fini = true; await guet; console.log(`    en ligne en ${((Date.now() - t) / 1000).toFixed(1)} s, fonctions coupées ${(perdu / 1000).toFixed(1)} s`); assert.ok(perdu < 6000, `fonctions coupées ${perdu} ms`); return r; };
const f = (contenu) => appel('poser_fonction', { nom: 'bonjour', fichiers: [{ chemin: 'index.ts', contenu }, { chemin: 'outils/mot.ts', contenu: 'export const mot = "bonjour";' }] });
await tente('une fonction en ligne, avec une clé que seule la personne a vue', async () => {
  await con('POST', 'cles', { nom: 'MA_CLE', valeur: 'va$leur #1 "x"' });
  const r = bon(await f('import { mot } from "./outils/mot.ts";\nDeno.serve(() => Response.json({ mot, cle: Deno.env.get("MA_CLE"), url: !!Deno.env.get("SUPABASE_URL") }));')); assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.adresse, `${A}/functions/v1/bonjour`);
  const x = await api('/functions/v1/bonjour', { method: 'POST', body: '{}' }); assert.deepEqual(x.d, { mot: 'bonjour', cle: 'va$leur #1 "x"', url: true }); assert.ok(!JSON.stringify(bon(await appel('lire_reglages'))).includes('va$leur'));
});
await tente('une fonction fausse : l’erreur est rendue, et l’ancienne se remet', async () => {
  const r = bon(await f('import { rien } from "./nexiste-pas.ts";\nDeno.serve(() => new Response(rien));')); assert.equal(r.ok, false, JSON.stringify(r)); assert.match(r.journaux, /nexiste-pas|not found|error/i);
  const a = fs.readFileSync(`${R}/${r.version_precedente}/index.ts`, 'utf8'); assert.ok(bon(await coupure(() => f(a))).ok); assert.equal((await api('/functions/v1/bonjour')).d.mot, 'bonjour');
});
await tente('changer l’adresse du site', async () => { assert.equal(bon(await appel('changer_reglages', { valeurs: { SITE_URL: 'https://neuf.exemple.fr', ENABLE_ANONYMOUS_USERS: 'true' } })).etat, 'ok'); assert.match(dedans('supabase-auth', 'env'), /GOTRUE_SITE_URL=https:\/\/neuf\.exemple\.fr/); const r = await jusqua('anonyme', async () => { const x = await api('/auth/v1/signup', { method: 'POST', body: '{}' }); assert.equal(x.s, 200, JSON.stringify(x.d)); return x; }); assert.equal(r.d.user.is_anonymous, true); });
await tente('connexion avec Google, réglée dans la console', async () => {
  const r = await regle({ GOOGLE_ENABLED: 'true', GOOGLE_CLIENT_ID: '123-essai.apps.googleusercontent.com', GOOGLE_SECRET: 'GOCSPX-e$sai' }); assert.equal(r.etat, 'ok', r.texte); assert.match(dedans('supabase-auth', 'env'), /GOTRUE_EXTERNAL_GOOGLE_SECRET=GOCSPX-e\$sai/);
  await jusqua('google', async () => assert.equal((await api('/auth/v1/settings')).d.external.google, true)); const x = await fetch(`${A}/auth/v1/authorize?provider=google`, { redirect: 'manual', headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY } }); const u = new URL(x.headers.get('location')); assert.equal(u.hostname, 'accounts.google.com'); assert.equal(u.searchParams.get('client_id'), '123-essai.apps.googleusercontent.com'); assert.equal(u.searchParams.get('redirect_uri'), (await con('GET', 'reglages')).retour);
});
await tente('une valeur fausse ne passe pas, et rien ne change', async () => { const r = await regle({ SMTP_PORT: '587', SITE_URL: 'https://[mauvais' }).catch((e) => ({ etat: 'erreur', texte: e.message })); assert.equal(r.etat, 'erreur', JSON.stringify(r)); assert.equal(lisEnv().SITE_URL, 'https://neuf.exemple.fr'); });
await tente('ce que l’accès MCP ne peut pas faire', async () => {
  for (const v of [{ SMTP_PASS: 'x' }, { GOOGLE_SECRET: 'x' }, { MILLIONS_MCP_ECRITURE: '0' }, { POSTGRES_PASSWORD: 'x' }]) assert.ok((await appel('changer_reglages', { valeurs: v })).erreur, JSON.stringify(v));
  const avoue = JSON.stringify([await appel('lire_reglages'), await appel('journaux', { service: 'auth' }), await appel('journaux', { service: 'console' })]); for (const k of ['POSTGRES_PASSWORD', 'JWT_SECRET', 'SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'MILLIONS_MOT_DE_PASSE', 'GOOGLE_SECRET']) assert.ok(!avoue.includes(lisEnv()[k]), `${k} est sorti`);
});
await tente('une console piratée ne touche ni aux réponses, ni à l’aiguilleur, ni à Docker', async () => {
  for (const c of ['echo x > /atelier/reponses/x', 'rm -rf /fonctions/main', 'mv /fonctions/main /fonctions/autre', 'echo x > /fonctions/main/index.ts', 'cat /var/run/docker.sock', 'echo x > /reglages.tsv']) assert.throws(() => dit('docker', 'exec', 'millions-console', 'sh', '-c', `${c} 2>/dev/null`), undefined, c);
  dit('docker', 'exec', 'millions-console', 'sh', '-c', 'ln -s /etc/shadow /atelier/demandes/aaaaaaaaaaaaaaaaaaaaaaaa.demande'); await dort(4); assert.match(fs.readFileSync(`${R}/reponses/aaaaaaaaaaaaaaaaaaaaaaaa.reponse`, 'utf8'), /^erreur/); assert.ok(fs.existsSync('/etc/shadow')); assert.ok(fs.existsSync(`${R}/supabase/volumes/functions/main/index.ts`));
});
await tente('journaux, redémarrage, dossier, modèle', async () => { assert.ok(bon(await appel('journaux', { service: 'rest' })).lignes.length > 20); assert.match(bon(await appel('redemarrer_service', { service: 'rest' })).texte, /reparti/); await jusqua('api', async () => assert.equal((await api('/rest/v1/avis?select=note')).s, 200)); bon(await appel('creer_dossier_de_fichiers', { nom: 'photos', publique: true })); bon(await appel('poser_modele', { cle: 'commentaires' })); });
await tente('tout survit à une mise à jour, et le serveur va bien', async () => {
  lance('sh', `${process.cwd()}/installer.sh`); await entre(); assert.equal((await api('/functions/v1/bonjour')).d.cle, 'va$leur #1 "x"'); assert.ok((await outils()).includes('poser_fonction')); assert.ok(bon(await f('Deno.serve(() => new Response("encore"));')).ok);
  const t = dit('millions', 'etat'); console.log(t.replace(/^/gm, '    ')); assert.match(t, /Tout va bien/); assert.match(dit('millions', 'claude', 'lecture'), /seulement lire/); await entre(); assert.ok(!(await outils()).includes('poser_fonction'));
});
bilan('Tout se fait par MCP, et rien de plus que permis.');
