// Plusieurs projets sur un même serveur, et une copie d'essai dont les changements sont publiés.
// Sur une vraie installation d'essai : sudo node essais/projets.mjs <dossier du projet>
import fs from 'node:fs'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process';
import { R, api, con, dit, entre, env, jusqua, lance, pas, rate, sql } from './vraie.mjs';
const projet = process.argv[2]; const vivant = (...p) => assert.match(dit('millions', ...p, 'etat'), /Tout va bien/);
const lis = (n) => Object.fromEntries(fs.readFileSync(`${R}/projets/${n}/supabase/.env`, 'utf8').split('\n').filter((l) => /^[A-Z]/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')]; }));
const la = (n) => { const e = lis(n); return { e, api: async (p, o = {}) => { const r = await fetch(e.MILLIONS_API + p, { ...o, headers: { apikey: e.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json', ...o.headers } }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; } }; };
const base = (n, q) => execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', 'postgres', '-c', q], { cwd: n ? `${R}/projets/${n}/supabase` : `${R}/supabase`, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const memoire = () => Number(/^MemAvailable:\s+(\d+)/m.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1]) / 1024;

await entre();
await sql("create table public.avis(id serial primary key, texte text, auteur uuid references auth.users(id)); alter table public.avis enable row level security; create policy lire on public.avis for select using (true); grant select on public.avis to anon, authenticated; insert into public.avis(texte) values ('vrai avis 1'), ('vrai avis 2')");
await sql("create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text); insert into supabase_migrations.schema_migrations values ('20260101000000', array['select 1'], 'depart')");
await sql("create role lecteur_essai login password 'x'"); await sql('grant select on public.avis to lecteur_essai'); await sql("select vault.create_secret('cle-de-production', 'paiement')");
await sql("create extension if not exists pg_cron"); await sql("select cron.schedule('rappels', '0 9 * * *', 'select 1')");
await con('POST', 'comptes', { courriel: 'client@exemple.fr', motDePasse: 'essai-complet-1' });
fs.mkdirSync(`${R}/supabase/volumes/functions/bonjour`, { recursive: true }); fs.writeFileSync(`${R}/supabase/volumes/functions/bonjour/index.ts`, "Deno.serve(() => new Response('bonjour'));\n"); lance('millions', 'redemarrer', 'functions');

await pas('un second projet, neuf', async () => {
  const avant = memoire(); lance('millions', 'projet', 'creer', 'boutique'); const b = la('boutique'); console.log(`    mémoire prise : ${Math.round(avant - memoire())} Mo`);
  assert.notEqual(b.e.ANON_KEY, env.ANON_KEY); assert.notEqual(b.e.POSTGRES_PASSWORD, env.POSTGRES_PASSWORD); await jusqua('API de boutique', async () => assert.equal((await b.api('/auth/v1/health')).s, 200));
  vivant(); vivant('-p', 'boutique'); assert.match(dit('millions', 'projets'), /boutique\n\s+Console : http:\/\/console\.boutique\.localhost/);
  assert.equal((await api('/auth/v1/health')).s, 200);
});
await pas('les deux ne se mélangent pas', async () => {
  const b = la('boutique'); assert.equal((await b.api('/rest/v1/avis')).s, 404); assert.equal((await api('/rest/v1/avis')).d.length, 2);
  assert.equal((await fetch(`${b.e.MILLIONS_API}/rest/v1/`, { headers: { apikey: env.SUPABASE_SECRET_KEY } })).status, 401, 'la clé du premier ouvre le second');
  const vu = (c, h) => { try { execFileSync('docker', ['exec', c, 'getent', 'hosts', h], { stdio: 'pipe' }); return true; } catch { return false; } };
  assert.equal(vu('millions-boutique-caddy', 'supabase-db'), false); assert.equal(vu('millions-boutique-caddy', 'millions-console'), false); assert.equal(base('boutique', "select to_regclass('public.avis')"), '');
});
await pas('une copie d’essai : la structure, sans les données ni les secrets', async () => {
  lance('millions', 'projet', 'creer', 'essai', '--copie-de', 'principal'); const c = la('essai'); vivant('-p', 'essai');
  assert.deepEqual((await jusqua('API', async () => { const r = await c.api('/rest/v1/avis'); assert.equal(r.s, 200, JSON.stringify(r.d)); return r; })).d, []);
  assert.equal(base('essai', "select (select count(*) from auth.users) || ',' || (select count(*) from vault.secrets) || ',' || (select count(*) from cron.job where active) || ',' || has_table_privilege('lecteur_essai', 'public.avis', 'select')"), '0,0,0,true');
  await jusqua('fonction', async () => assert.equal((await c.api('/functions/v1/bonjour', { headers: { authorization: `Bearer ${c.e.ANON_KEY}` } })).d, 'bonjour'));
  const i = await c.api('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email: 'testeur@exemple.fr', password: 'essai-complet-1' }) }); assert.ok(i.d.access_token, `inscription : ${JSON.stringify(i.d)}`);
  const r = await c.api('/auth/v1/health'); assert.equal(r.s, 200); assert.equal((await api('/rest/v1/avis')).d.length, 2);
});
await pas('un changement essayé dans la copie, puis publié', async () => {
  dit('millions', '-p', 'essai', 'claude', 'tout'); const e = lis('essai');
  const outil = async (name, args) => { const r = await fetch(`${e.MILLIONS_CONSOLE}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${e.MILLIONS_MCP_JETON}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }); const d = (await r.json()).result; assert.ok(!d.isError, d.content[0].text); return JSON.parse(d.content[0].text); };
  await jusqua('MCP de la copie', () => outil('appliquer_migration', { nom: 'ajoute_note', sql: "alter table public.avis add column note int default 5; create function public.moyenne() returns numeric language sql as $f$ select avg(note) from public.avis; $f$;" }));
  assert.match(dit('millions', 'projet', 'changements', 'essai'), /^\d{14} ajoute_note$/m); assert.equal(base('', "select count(*) from information_schema.columns where table_name='avis' and column_name='note'"), '0');
  lance('millions', 'projet', 'publier', 'essai', '--oui'); assert.equal(base('', 'select public.moyenne()::int, count(*) from public.avis'), '5|2');
  assert.match(dit('millions', 'projet', 'publier', 'essai', '--oui'), /Rien de neuf/); assert.equal((await jusqua('API à jour', async () => { const r = await api('/rest/v1/avis?select=note'); assert.equal(r.s, 200); return r; })).d.length, 2);
  // Un changement impossible sur l'original : rien ne passe, pas même le premier des deux.
  base('', 'create table public.deja(id int)'); await outil('appliquer_migration', { nom: 'bon', sql: 'create table public.bon(id int primary key); alter table public.bon enable row level security' }); await outil('appliquer_migration', { nom: 'mauvais', sql: 'create table public.deja(id int primary key); alter table public.deja enable row level security' });
  assert.match(rate('millions', 'projet', 'publier', 'essai', '--oui'), /rien n'a été appliqué/); assert.equal(base('', "select to_regclass('public.bon')"), '');
});
await pas('mettre à jour : tous les projets suivent', async () => { lance('sh', `${projet}/installer.sh`); vivant(); vivant('-p', 'boutique'); vivant('-p', 'essai'); assert.equal((await la('essai').api('/rest/v1/avis')).s, 200); });
await pas('retirer un projet : il est mis de côté, les autres ne bougent pas', async () => { lance('millions', 'projet', 'retirer', 'boutique', '--oui'); vivant(); vivant('-p', 'essai'); assert.doesNotMatch(dit('millions', 'projets'), /boutique/); assert.equal(fs.readdirSync(`${R}/retires`).length, 1); assert.match(rate('millions', '-p', 'boutique'), /pas de projet/); assert.match(rate('millions', 'projet', 'retirer', 'principal', '--oui'), /ne se retire pas/); });
await pas('un projet perdu se refait depuis sa copie ailleurs', async () => {
  rate('millions', '-p', 'essai', 'copie', 'root@localhost', '22'); fs.appendFileSync('/root/.ssh/authorized_keys', fs.readFileSync('/root/.ssh/id_ed25519.pub')); base('essai', "insert into public.avis(texte) values ('gardé')"); lance('millions', '-p', 'essai', 'copie', 'root@localhost', '22');
  const avant = lis('essai'); base('essai', "insert into public.avis(texte) values ('juste après')"); const t = Date.now(); dit('systemctl', 'start', 'cron'); await jusqua('copie continue', () => assert.ok(Number(/^jusque=(\d+)/m.exec(fs.readFileSync('/root/millions-essai/sauvegardes/continu/etat', 'utf8'))[1]) * 1000 > t + 1000), 150);
  lance('millions', 'projet', 'retirer', 'essai', '--oui'); lance('sh', `${projet}/installer.sh`, '--projet', 'essai', '--reprendre', '/root/millions-essai', '--discret');
  const e = la('essai'); for (const k of ['ANON_KEY', 'JWT_SECRET', 'POSTGRES_PASSWORD', 'MILLIONS_API']) assert.ok(e.e[k] === avant[k], `${k} a changé`); // sans montrer les valeurs
  assert.deepEqual((await jusqua('API', async () => { const r = await e.api('/rest/v1/avis?select=texte&order=id'); assert.equal(r.s, 200); return r; })).d.map((x) => x.texte), ['gardé', 'juste après']);
  assert.ok((await e.api('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: 'testeur@exemple.fr', password: 'essai-complet-1' }) })).d.access_token, 'le compte ne se connecte plus'); vivant(); vivant('-p', 'essai');
});
console.log('Tout marche.');
