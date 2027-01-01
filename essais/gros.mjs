// Un gros site sur une vraie installation : 2 millions d'articles, des milliers de visiteurs, puis des milliers de connectés en temps réel.
// sudo node essais/gros.mjs [visiteurs 1000,3000,6000,10000] [connectés 150,500,2000,5000]
// Les visiteurs tournent sur la même machine que le serveur : sur un vrai VPS, il en resterait plus pour lui.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import crypto from 'node:crypto'; import { fork, execFileSync } from 'node:child_process';
const SUPA = '/opt/millions/supabase'; const ARTICLES = 2_000_000; const GENRES = 2000; const pause = (ms) => new Promise((r) => setTimeout(r, ms)); const hasard = (n) => Math.floor(Math.random() * n);
const env = Object.fromEntries(fs.readFileSync(`${SUPA}/.env`, 'utf8').split('\n').map((l) => /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')]));
const API = 'http://api.localhost'; const CLE = env.SUPABASE_PUBLISHABLE_KEY;
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const jeton = (sub) => { const t = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 7200 })}`; return `${t}.${crypto.createHmac('sha256', env.JWT_SECRET).update(t).digest('base64url')}`; };
const range = (t) => { t.sort((a, b) => a - b); return (x) => Math.round(t[Math.min(t.length - 1, Math.floor(t.length * x))] ?? -1); };

/** Rend les mesures, et attend qu'elles soient parties avant de finir. */
const rendre = (o) => new Promise((ok) => process.send(o, ok));

/* ---------- Un groupe de visiteurs, dans son propre programme ---------- */
async function visiteurs(gens, secondes) {
  const temps = []; const rates = {}; let ecrits = 0; const debut = Date.now(); const montee = 8000; const fin = debut + montee + secondes * 1000;
  const demande = (agent, url, { corps, entetes } = {}) => new Promise((ok) => {
    const t = performance.now(); let fini = false; const dire = (e) => { if (fini) return; fini = true; if (Date.now() > debut + montee) { temps.push(performance.now() - t); if (e) rates[e] = (rates[e] || 0) + 1; } ok(!e); };
    const q = http.request(url, { agent, method: corps ? 'POST' : 'GET', headers: { ...entetes, ...(corps ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(corps) } : {}) }, timeout: 15000 }, (r) => { r.resume(); r.on('end', () => dire(r.statusCode >= 400 ? `réponse ${r.statusCode}` : '')); r.on('error', (e) => dire(e.code || 'coupé')); });
    q.on('timeout', () => { dire('plus de 15 s'); q.destroy(); }); q.on('error', (e) => dire(e.code || 'erreur')); q.end(corps);
  });
  await Promise.all(Array.from({ length: gens }, async () => {
    await pause(Math.random() * montee); const agent = new http.Agent({ keepAlive: true, maxSockets: 6 }); const moi = crypto.randomUUID(); const lire = { apikey: CLE }; const ecrire = { apikey: CLE, authorization: `Bearer ${jeton(moi)}`, prefer: 'return=minimal' };
    while (Date.now() < fin) {
      const d = Math.random(); const a = 1 + hasard(ARTICLES);
      if (d < 0.2) await demande(agent, 'http://site.localhost/');
      else if (d < 0.5) await demande(agent, `${API}/rest/v1/gros_articles?select=id,titre,cree_le&genre=eq.${hasard(GENRES)}&order=id.desc&limit=20`, { entetes: lire });
      else if (d < 0.75) await demande(agent, `${API}/rest/v1/gros_articles?select=*&id=eq.${a}`, { entetes: lire });
      else if (d < 0.9) await demande(agent, `${API}/rest/v1/gros_commentaires?select=id,texte,cree_le&article=eq.${a}&order=id.desc&limit=20`, { entetes: lire });
      else if (await demande(agent, `${API}/rest/v1/gros_commentaires`, { entetes: ecrire, corps: JSON.stringify({ article: a, auteur: moi, texte: 'Un commentaire écrit pendant la charge.' }) })) ecrits++;
      await pause(1000 + Math.random() * 2000);
    }
    agent.destroy();
  }));
  await rendre({ temps, rates, ecrits });
}

/* ---------- Un groupe de connectés en temps réel, par salons de 50 ---------- */
async function connectes(gens, secondes, premier) {
  const parSalon = 50; let entres = 0; let recus = 0; let attendus = 0; const temps = []; const refus = {}; const gensParSalon = {}; const note = (e) => { refus[e] = (refus[e] || 0) + 1; }; let compte = false;
  const tous = await Promise.all(Array.from({ length: gens }, async (_, i) => {
    await pause(i * 4); // 250 arrivées par seconde et par programme
    const salon = `realtime:salon-${Math.floor((premier + i) / parSalon)}`;
    return new Promise((ok) => {
      let w; try { w = new WebSocket(`ws://api.localhost/realtime/v1/websocket?apikey=${CLE}&vsn=1.0.0`); } catch (e) { note(e.message); return ok(null); }
      const sale = setTimeout(() => { note('pas de réponse en 20 s'); ok(null); }, 20000); const c = { w, salon, entre: false };
      w.onopen = () => w.send(JSON.stringify({ topic: salon, event: 'phx_join', ref: '1', join_ref: '1', payload: { config: { broadcast: { ack: false, self: false }, presence: { key: '', enabled: false }, postgres_changes: [], private: false } } }));
      w.onmessage = ({ data }) => { const m = JSON.parse(data);
        if (m.event === 'phx_reply' && m.ref === '1') { clearTimeout(sale); if (m.payload?.status === 'ok') { c.entre = true; entres++; gensParSalon[salon] = (gensParSalon[salon] || 0) + 1; ok(c); } else { note(String(m.payload?.response?.reason || 'refusé').slice(0, 90)); ok(null); } }
        else if (m.event === 'broadcast' && compte) { recus++; temps.push(Date.now() - m.payload.payload.t); } };
      w.onerror = () => { clearTimeout(sale); note('connexion refusée'); ok(null); }; w.onclose = () => { if (c.entre && !c.fini) note('coupé en route'); c.entre = false; };
    });
  }));
  const la = tous.filter(Boolean); await pause(3000); compte = true; const parle = new Map(); for (const c of la) if (!parle.has(c.salon)) parle.set(c.salon, c);
  const battre = setInterval(() => { for (const c of la) if (c.entre) c.w.send('{"topic":"phoenix","event":"heartbeat","payload":{},"ref":"h"}'); }, 20000);
  // Une personne par salon envoie un message toutes les 2 secondes : chaque message part vers 49 autres.
  await Promise.all([...parle.values()].map(async (c) => { await pause(Math.random() * 2000); for (let s = 0; s < secondes; s += 2) { if (c.entre) { attendus += gensParSalon[c.salon] - 1; c.w.send(JSON.stringify({ topic: c.salon, event: 'broadcast', ref: 'm', payload: { type: 'broadcast', event: 'm', payload: { t: Date.now(), texte: 'x'.repeat(120) } } })); } await pause(2000); } }));
  await pause(4000); compte = false; clearInterval(battre); const debout = la.filter((c) => c.entre).length; for (const c of la) { c.fini = true; c.w.close(); } await rendre({ entres, debout, recus, attendus, temps, refus });
}

const [role, n, s, d] = process.argv.slice(2);
if (role === '--visiteurs') { await visiteurs(+n, +s); process.exit(0); }
if (role === '--connectes') { await connectes(+n, +s, +d); process.exit(0); }

/* ---------- Le chef d'orchestre ---------- */
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', cwd: SUPA, maxBuffer: 1e8 }); const sql = (q) => execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], { cwd: SUPA, input: q, encoding: 'utf8' }).trim();
const paliers = (role || '1000,3000,6000,10000').split(',').map(Number); const salles = (n || '150,500,2000,5000').split(',').map(Number); const EQUIPES = Math.max(2, Math.floor(os.cpus().length / 2));
const dire = (l) => { console.log(l); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${l}\n`); };
const equipe = (args) => Promise.all(Array.from({ length: EQUIPES }, (_, i) => new Promise((ok, ko) => { const p = fork(new URL(import.meta.url).pathname, args(i).map(String)); let r; p.on('message', (m) => { r = m; }); p.on('exit', (c) => (r ? ok(r) : ko(new Error(`un groupe s'est arrêté (${c})`)))); })));
const somme = (l, k) => l.reduce((a, r) => a + r[k], 0); const fusion = (l, k) => { const t = {}; for (const r of l) for (const [c, v] of Object.entries(r[k])) t[c] = (t[c] || 0) + v; return Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, v]) => `${c} × ${v}`).join(', '); };
const forces = () => docker('stats', '--no-stream', '--format', '{{.Name}} {{.CPUPerc}} {{.MemUsage}}').trim().split('\n').map((l) => l.split(' ')).sort((a, b) => parseFloat(b[1]) - parseFloat(a[1])).slice(0, 5).map((l) => `${l[0].replace(/^supabase-|^millions-|^realtime-dev\.supabase-/, '')} ${Math.round(parseFloat(l[1]))} % ${l[2]}`).join(' · ');

console.log('Préparation : 2 millions d\'articles');
sql(`create table if not exists public.gros_articles(id bigint primary key, genre int not null, titre text not null, corps text not null, cree_le timestamptz not null default now());
create table if not exists public.gros_commentaires(id bigint generated always as identity primary key, article bigint not null, auteur uuid, texte text not null, cree_le timestamptz not null default now());
insert into public.gros_articles select g, g % ${GENRES}, 'Article ' || g, repeat(md5(g::text), 10), now() - g * interval '1 second' from generate_series(1, ${ARTICLES}) g on conflict do nothing;
insert into public.gros_commentaires(article, texte) select 1 + (random() * ${ARTICLES - 1})::bigint, 'Commentaire ' || g from generate_series(1, 500000) g;
create index if not exists gros_a on public.gros_articles(genre, id desc); create index if not exists gros_c on public.gros_commentaires(article, id desc);
alter table public.gros_articles enable row level security; alter table public.gros_commentaires enable row level security;
drop policy if exists lire on public.gros_articles; create policy lire on public.gros_articles for select using (true); drop policy if exists lire on public.gros_commentaires; create policy lire on public.gros_commentaires for select using (true);
drop policy if exists ecrire on public.gros_commentaires; create policy ecrire on public.gros_commentaires for insert to authenticated with check (auteur = (select auth.uid()));
grant select on public.gros_articles, public.gros_commentaires to anon, authenticated; grant insert (article, auteur, texte) on public.gros_commentaires to authenticated;
notify pgrst, 'reload schema';`); sql('vacuum analyze public.gros_articles'); sql('vacuum analyze public.gros_commentaires');
fs.mkdirSync('/opt/millions/www/gros', { recursive: true }); fs.writeFileSync('/opt/millions/www/gros/index.html', crypto.randomBytes(20000).toString('base64')); fs.chmodSync('/opt/millions/www/gros', 0o755);
fs.writeFileSync('/opt/millions/sites/gros.caddy', fs.readFileSync('/opt/millions/sites/exemple.caddy.txt', 'utf8').replace('www.monsite.fr', 'http://site.localhost').replace('/srv/monsite', '/srv/gros')); execFileSync('millions', ['sites'], { stdio: 'ignore' }); await pause(3000);
const r1 = (q) => sql(`show ${q}`);
dire(`\n**Machine** : ${os.cpus().length} cœurs, ${Math.round(os.totalmem() / 2 ** 30)} Go. Base de test : ${sql("select pg_size_pretty(pg_database_size('postgres'))")}. Mémoire réservée à la base : ${r1('shared_buffers')}, connexions : ${r1('max_connections')}.\n`);
dire('| Visiteurs en même temps | Demandes par seconde | La moitié sous | 95 % sous | 99 % sous | Ratées | Écritures |\n|---|---|---|---|---|---|---|');
const SECONDES = 25; const bilan = { visiteurs: 0, connectes: 0 }; const charges = [];
for (const g of paliers) {
  const avant = Number(sql('select count(*) from public.gros_commentaires')); const c = equipe((i) => ['--visiteurs', Math.ceil((g - i) / EQUIPES), SECONDES]); await pause(20000); charges.push(`- ${g} visiteurs : ${forces()}`); const r = await c;
  const t = r.flatMap((x) => x.temps); const p = range(t); const ratees = r.reduce((a, x) => a + Object.values(x.rates).reduce((b, v) => b + v, 0), 0); const ecrits = somme(r, 'ecrits'); const enBase = Number(sql('select count(*) from public.gros_commentaires')) - avant;
  dire(`| ${g} | ${Math.round(t.length / SECONDES)} | ${p(0.5)} ms | ${p(0.95)} ms | ${p(0.99)} ms | ${ratees}${ratees ? ` (${fusion(r, 'rates')})` : ''} | ${ecrits} confirmées, ${enBase} en base |`);
  if (enBase < ecrits) { dire('\nDES ÉCRITURES CONFIRMÉES MANQUENT'); process.exitCode = 1; }
  // Une seconde : le même code donne 5 ou 540 ms à 3 000 visiteurs selon la machine que GitHub prête.
  if (ratees / t.length < 0.001 && p(0.95) < 1000) bilan.visiteurs = g; else if (ratees / t.length > 0.05 || p(0.95) > 5000) break;
  await pause(4000);
}
dire('\n| Connectés en temps réel | Entrés | Encore là à la fin | Messages reçus | 95 % sous | Refus |\n|---|---|---|---|---|---|');
for (const g of salles) {
  const part = Math.ceil(g / EQUIPES / 50) * 50; const c = equipe((i) => ['--connectes', Math.max(0, Math.min(part, g - i * part)), 20, i * part]); await pause(Math.min(20000, 8000 + part * 4)); charges.push(`- ${g} connectés : ${forces()}`); const r = await c; const p = range(r.flatMap((x) => x.temps)); const entres = somme(r, 'entres'); const recus = somme(r, 'recus'); const attendus = somme(r, 'attendus');
  dire(`| ${g} | ${entres} | ${somme(r, 'debout')} | ${recus} sur ${attendus} | ${p(0.95)} ms | ${fusion(r, 'refus') || '0'} |`);
  if (entres === g && somme(r, 'debout') === g && recus >= attendus * 0.999 && p(0.95) < 500) bilan.connectes = g;
  await pause(6000);
}
dire(`\nCe qui travaillait le plus :\n${charges.join('\n')}`);
dire(`\n**Tenu sans accroc : ${bilan.visiteurs} visiteurs, ${bilan.connectes} connectés en temps réel.**`);
const [vise, visec] = (process.env.EXIGE || '0,0').split(',').map(Number); if (bilan.visiteurs < vise || bilan.connectes < visec) { dire(`\nAttendu au moins : ${vise} visiteurs, ${visec} connectés.`); process.exitCode = 1; }
