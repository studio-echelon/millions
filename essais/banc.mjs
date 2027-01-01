// Banc d'essai : vrai PostgreSQL, doublures pour les services Comptes et Fichiers.
import http from 'node:http'; import net from 'node:net'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
const ICI = path.dirname(fileURLToPath(import.meta.url));
const corps = async (r) => { const m = []; for await (const x of r) m.push(x); return Buffer.concat(m); };
// Sous Windows, tuer PostgreSQL laisse des morceaux ouverts : on passe par son arrêt officiel.
async function arrete(base, dossier) {
  if (process.platform !== 'win32') { await base.stop().catch(() => {}); return; }

  const { pg_ctl: exe } = await import('@embedded-postgres/windows-x64');
  await new Promise((ok) => spawn(exe, ['stop', '-m', 'immediate', '-w', '-D', dossier], { stdio: 'ignore' }).on('exit', ok).on('error', ok)); base.process = undefined;
}

/** Doublure de outils/ouvrier.sh, qui a son propre essai (ouvrier.sh) : mêmes demandes, mêmes réponses. */
function ouvrier(racine, essaiTsv) {
  const D = path.join(racine, 'demandes'); const P = path.join(racine, 'reponses'); for (const d of [D, P]) fs.mkdirSync(d, { recursive: true });
  const genre = new Map(fs.readFileSync(essaiTsv, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t').slice(0, 2)));
  const env = new Map([['SITE_URL', 'https://www.exemple.fr'], ['DISABLE_SIGNUP', 'false'], ['ENABLE_EMAIL_AUTOCONFIRM', 'true'], ['GOOGLE_ENABLED', 'true'], ['GOOGLE_CLIENT_ID', '123-abc.apps.googleusercontent.com'], ['GOOGLE_SECRET', 'un-vrai-secret'], ['SMTP_HOST', 'smtp.exemple.fr'], ['SMTP_PORT', '587'], ['SMTP_PASS', 'un-vrai-secret'], ['MILLIONS_MCP_ECRITURE', '0'], ['JWT_EXPIRY', '3600']]); const cles = new Set(['RESEND_API_KEY']); const vus = [];
  const faire = ([quoi, ...a]) => {
    if (quoi === 'journaux') return ['ok', `une ligne de ${a[0]}`]; if (quoi === 'redemarrer') return ['ok', `${a[0]} est reparti`];
    if (quoi === 'reglages') return ['ok', [...[...genre].map(([n, g]) => `${n}=${g === 'secret' ? (env.get(n) ? 1 : '') : env.get(n) ?? ''}`), ...[...cles].map((c) => `secret:${c}`)].join('\n')];
    if (quoi === 'regler') { for (let i = 0; i < a.length; i += 2) env.set(a[i], a[i + 1]); return ['ok', 'en place']; }
    if (quoi === 'revenir') return ['ok', a[0] === 'annuler' ? 'La base d’avant le retour est revenue.' : 'La base est revenue.'];
    if (quoi === 'projets') return ['ok', 'principal\thttp://localhost/\t1830\t14\t\t3200\nboutique\thttp://boutique.localhost/\t1254\t13\t\t3200\nboutique-essai\thttp://boutique-essai.localhost/\t1190\t13\tboutique\t3200'];
    if (quoi === 'projet') return ['ok', a[0] === 'changements' ? '20270101120000 ajoute_avis\n20270101130000 index_avis' : 'C’est fait.'];
    if (quoi === 'secret') { cles.add(a[0]); return ['ok', 'en place']; } if (quoi === 'oublier') { cles.delete(a[0]); return ['ok', 'en place']; } return ['erreur', 'demande inconnue'];
  };
  const t = setInterval(() => { for (const f of fs.readdirSync(D)) if (f.endsWith('.demande')) { const l = fs.readFileSync(path.join(D, f), 'utf8').split('\n'); fs.rmSync(path.join(D, f)); vus.push(l); const r = path.join(P, f.replace('.demande', '.reponse')); fs.writeFileSync(`${r}.neuf`, `${faire(l).join('\n')}\n`); fs.renameSync(`${r}.neuf`, r); } }, 60);
  return { env, cles, vus, fin: () => clearInterval(t) };
}

export async function banc({ port = 4100, panne = [], ecriture = false, alerte = '', veille = '' } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'millions-')); const sauv = path.join(tmp, 'sauvegardes'); fs.mkdirSync(sauv);
  const P = { pg: port + 1, auth: port + 2, stock: port + 3 };
  const base = new EmbeddedPostgres({ databaseDir: path.join(tmp, 'pg'), user: 'postgres', password: 'essai', port: P.pg, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C', '--no-sync'], postgresFlags: ['-c', 'fsync=off'], onLog() {}, onError() {} });
  await base.initialise(); await base.start();
  const c = base.getPgClient(); await c.connect();
  await c.query(`create role anon; create role authenticated; create role service_role bypassrls; create role supabase_admin superuser login password 'essai'; create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; create table auth.users(id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, created_at timestamptz default now() - interval '30 days', confirme boolean generated always as (encrypted_password is not null) stored);
    create table auth.identities(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), provider text); create table auth.mfa_factors(id uuid primary key, secret text); create table auth.refresh_tokens(id bigint primary key, token text); insert into auth.refresh_tokens values(1, 'jeton-de-visiteur');
    create schema storage; create table storage.buckets(id text primary key, name text, public boolean); create table storage.objects(bucket_id text, name text, metadata jsonb, owner_id text, updated_at timestamptz default now(), primary key(bucket_id,name)); alter table storage.objects enable row level security; create publication supabase_realtime;
    insert into auth.users(email) select 'p'||g||'@exemple.fr' from generate_series(1,248) g;
    create table public.projets(id bigint generated always as identity primary key, nom text not null, client text, en_ligne boolean not null default false, vues integer default 0, reglages jsonb, cree_le timestamptz not null default now());
    insert into projets(nom,client,en_ligne,vues,reglages) select (array['Vitrine vélo','Visite du musée','Configurateur lampe','Carte du festival','Boutique céramique','Stand virtuel'])[1+g%6]||' '||g, (array['Atelier Nord','Musée des Ponts','Lumen','Festival Rive'])[1+g%4], g%3<>0, (g*7919)%4200, jsonb_build_object('scene','v'||g%5,'ombres',g%2=0) from generate_series(1,132) g;
    create table public.scenes(id uuid primary key default gen_random_uuid(), projet_id bigint references projets(id), fichier text not null, polygones integer); insert into scenes(projet_id,fichier,polygones) select g,'scene-'||g||'.glb',g*1250 from generate_series(1,40) g;
    alter table scenes enable row level security; grant select on scenes to anon; create policy lecture on scenes for select using (true);
    create table public.messages(id serial primary key, courriel text, texte text); create table public.journal(quand timestamptz default now(), quoi text); insert into journal(quoi) values('ouverture');`);
  // Le même fichier que sur un vrai serveur, joué comme le ferait psql (\gexec compris).
  const jeton = 'jeton-mcp-essai-'.repeat(3);
  for (const q of fs.readFileSync(path.join(ICI, '../serveur/lecture.sql'), 'utf8').replace(/^(--|\\getenv).*$/gm, '').replaceAll(":'jeton'", `'${jeton}'`).split(/;\n|(?<=\\gexec)\n/)) {
    if (!q.trim()) continue; const r = await c.query(q.replace('\\gexec', '')); if (q.includes('\\gexec')) for (const l of r.rows) await c.query(Object.values(l)[0]);
  }
  await c.query('analyze'); await c.end();
  const noms = ['lea.martin', 'hugo.petit', 'ines.moreau', 'atelier', 'noe.garnier', 'jade.roux', 'contact', 'sami.leroy'];
  const comptes = noms.map((n, i) => ({ id: crypto.randomUUID(), email: `${n}@exemple.fr`, created_at: new Date(Date.now() - i * 9e8).toISOString(), last_sign_in_at: i === 6 ? null : new Date(Date.now() - i * 5e6 - 3e5).toISOString(), email_confirmed_at: i === 6 ? null : '2026-01-01T00:00:00Z', app_metadata: { provider: 'email' } }));
  const J = (s, d, h = {}) => { s.setHeader('content-type', 'application/json'); for (const k in h) s.setHeader(k, h[k]); s.end(JSON.stringify(d)); };
  const garde = (q, s) => q.url.match(/^\/(health|status|generators|fn)/) || q.headers.authorization === 'Bearer cle-service' || (s.writeHead(401), s.end('{}'), false);
  const auth = http.createServer(async (q, s) => {
    if (!garde(q, s)) return; const url = new URL(q.url, 'http://x'); const id = url.pathname.split('/')[3]; if (q.url.startsWith('/generators')) return s.end('export type Database = { public: { Tables: { projets: {} } } }');
    if (q.url.startsWith('/fn/')) { const n = url.pathname.slice(4); const c = fs.readFileSync(path.join(tmp, 'fonctions', n, 'index.ts'), 'utf8'); if (c.includes('FAUTE')) { s.writeHead(503); return s.end('{"code":"BOOT_ERROR"}'); } return s.end('ok'); }
    const d = q.method !== 'GET' ? JSON.parse((await corps(q)).toString() || '{}') : {}; const i = comptes.findIndex((x) => x.id === id);
    if (q.method === 'GET') { const f = url.searchParams.get('filter') || ''; const l = comptes.filter((x) => x.email.includes(f)); return J(s, { users: l }, { 'x-total-count': l.length }); }
    if (q.method === 'POST') { if (comptes.some((x) => x.email === d.email)) { s.writeHead(422); return s.end('{"msg":"Ce courriel a déjà un compte"}'); } comptes.unshift({ id: crypto.randomUUID(), email: d.email, created_at: new Date().toISOString(), email_confirmed_at: 'x', app_metadata: {} }); return J(s, comptes[0]); }
    if (q.method === 'PUT') { comptes[i].banned_until = d.ban_duration === 'none' ? null : '2126-01-01T00:00:00Z'; return J(s, comptes[i]); }
    comptes.splice(i, 1); J(s, {});
  }).listen(P.auth);
  const seaux = [{ id: 'modeles-3d', name: 'modeles-3d', public: true }, { id: 'factures', name: 'factures', public: false }];
  const objets = new Map([['modeles-3d/lampe.glb', 8421000], ['modeles-3d/velo.glb', 14200000], ['modeles-3d/textures/bois.ktx2', 912000], ['modeles-3d/decor.hdr', 5230000]]);
  const stock = http.createServer(async (q, s) => {
    if (!garde(q, s)) return; const p = decodeURIComponent(q.url).split('/').slice(1); const b = await corps(q); const d = () => JSON.parse(b.toString());
    if (p[0] === 'bucket') { if (q.method === 'POST') { seaux.push(d()); return J(s, {}); } return J(s, seaux); }
    if (p[1] === 'list') { const pre = `${p[2]}/${d().prefix}`; const vu = new Map(); for (const [k, t] of objets) if (k.startsWith(pre)) { const [x, y] = k.slice(pre.length).split('/'); vu.set(x, y ? { name: x, id: null } : { name: x, id: k, metadata: { size: t }, updated_at: '2026-12-30T10:00:00Z' }); } return J(s, [...vu.values()]); }
    if (q.method === 'DELETE') { for (const x of d().prefixes) objets.delete(`${p[1]}/${x}`); return J(s, []); }
    const k = p.slice(1).join('/'); if (objets.has(k) && q.headers['x-upsert'] !== 'true') { s.writeHead(400); return s.end('{"message":"Ce fichier existe déjà"}'); } objets.set(k, b.length); const w = base.getPgClient(); await w.connect(); await w.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3) on conflict(bucket_id,name) do update set metadata=excluded.metadata, updated_at=now()', [p[1], p.slice(2).join('/'), { size: b.length }]); await w.end(); J(s, { Key: k });
  }).listen(P.stock);
  const env = { ...process.env, PORT: port, MILLIONS_TRANSFERT_SSL: 'disable', MILLIONS_MOT_DE_PASSE: 'mot-de-passe-essai', MILLIONS_SECRET: 'x'.repeat(40), MILLIONS_ADRESSE_PUBLIQUE: 'http://api.exemple.fr', MILLIONS_STUDIO: 'http://studio.exemple.fr', MILLIONS_ADRESSE_CONSOLE: `http://localhost:${port}`, MILLIONS_COUT_MENSUEL: '17.64', MILLIONS_MCP_JETON: 'jeton-mcp-essai-'.repeat(3), MILLIONS_MCP_ECRITURE: ecriture ? '1' : '0', MILLIONS_SAUVEGARDES: sauv, MILLIONS_ALERTE_URL: alerte, MILLIONS_VEILLE_MS: veille, POSTGRES_HOST: 'localhost', POSTGRES_PORT: P.pg, POSTGRES_PASSWORD: 'essai', SERVICE_ROLE_KEY: 'cle-service', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_exemple', SUPABASE_SECRET_KEY: 'sb_secret_exemple', MILLIONS_AUTH_URL: `http://localhost:${P.auth}`, MILLIONS_STOCKAGE_URL: `http://localhost:${P.stock}` };
  const TSV = path.join(ICI, '../serveur/reglages.tsv'); const at = ouvrier(path.join(tmp, 'atelier'), TSV); fs.mkdirSync(path.join(tmp, 'fonctions', 'main'), { recursive: true });
  Object.assign(env, { MILLIONS_ATELIER: path.join(tmp, 'atelier'), MILLIONS_REGLAGES: TSV, MILLIONS_FONCTIONS: path.join(tmp, 'fonctions'), MILLIONS_FONCTIONS_URL: `http://localhost:${P.auth}/fn`, MILLIONS_META_URL: `http://localhost:${P.auth}` });
  for (const k of ['AUTH', 'REST', 'REALTIME', 'STOCKAGE', 'FONCTIONS']) env[`MILLIONS_SONDE_${k}`] = `localhost:${panne.includes(k) ? 1 : P.auth}`;
  env.MILLIONS_PORTE = `http://localhost:${panne.includes('PORTE') ? 1 : P.auth}`;
  const app = spawn(process.execPath, [path.join(ICI, '../console/serveur.mjs')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, non) => { app.stdout.once('data', ok); app.once('exit', () => non(new Error('console arrêtée'))); });
  return { url: `http://localhost:${port}`, sauv, base, pg: P.pg, atelier: at, fonctions: path.join(tmp, 'fonctions'), fin: async () => { at.fin(); app.kill(); auth.close(); stock.close(); auth.closeAllConnections(); stock.closeAllConnections(); await arrete(base, path.join(tmp, 'pg')); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} } };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const b = await banc({ port: Number(process.argv[2]) || 4100, panne: process.argv.slice(3) }); fs.writeFileSync(path.join(b.sauv, 'base-20261231-0300.dump'), Buffer.alloc(4.2e7)); console.log(`${b.url} mot de passe : mot-de-passe-essai`); process.on('SIGINT', () => b.fin().then(() => process.exit())); }
