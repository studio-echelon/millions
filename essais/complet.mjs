// Vérifie une vraie installation de bout en bout. Depuis /opt/millions : node <projet>/essais/complet.mjs
import fs from 'node:fs'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process';
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split('\n').filter((l) => /^[A-Z]/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')]; }));
const A = env.MILLIONS_API; const C = env.MILLIONS_CONSOLE; const pub = env.SUPABASE_PUBLISHABLE_KEY; let biscuit = ''; const dort = (s) => new Promise((r) => setTimeout(r, s * 1000));
const con = async (m, p, d) => { const r = await fetch(`${C}/api/${p}`, { method: m, headers: { 'x-millions': '1', cookie: biscuit }, body: d && (typeof d === 'string' ? d : JSON.stringify(d)) }); if (p === 'entree' && r.ok) biscuit = r.headers.get('set-cookie').split(';')[0]; const j = await r.json(); if (!r.ok) throw new Error(`${m} ${p} : ${r.status} ${j.erreur}`); return j; };
const api = async (p, o = {}, jeton) => { const r = await fetch(A + p, { ...o, headers: { apikey: pub, ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), 'content-type': 'application/json', ...o.headers } }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
const pas = async (nom, f) => { await f(); console.log(`ok  ${nom}`); };
const ID = { method: 'POST', body: JSON.stringify({ email: 'essai@exemple.fr', password: 'essai-complet-1' }) };

await pas('console ouverte', () => con('POST', 'entree', { motDePasse: env.MILLIONS_MOT_DE_PASSE }));
await pas('six services debout', async () => { for (let i = 0; ; i++) { const e = await con('GET', 'etat'); const bas = e.services.filter((s) => !s.ok).map((s) => s.nom); if (!bas.length) return; assert.ok(i < 12, `en panne : ${bas}`); await dort(5); } });
await pas('table créée et ouverte', async () => { await con('POST', 'requete', { ecriture: true, sql: 'create table public.essai(id bigint generated always as identity primary key, moi uuid default auth.uid(), mot text); create policy a_moi on public.essai to authenticated using (moi = auth.uid()) with check (moi = auth.uid())' }); await con('POST', 'acces/public/essai', { ouvrir: true }); await con('POST', 'requete', { ecriture: true, sql: "notify pgrst, 'reload schema'" }); await dort(3); });
let jeton;
await pas('compte créé, connexion', async () => { await con('POST', 'comptes', { courriel: 'essai@exemple.fr', motDePasse: 'essai-complet-1' }); const r = await api('/auth/v1/token?grant_type=password', ID); assert.equal(r.s, 200, JSON.stringify(r.d)); jeton = r.d.access_token; });
await pas('écriture et protection par ligne', async () => { let r = await api('/rest/v1/essai', { method: 'POST', body: '{"mot":"bonjour"}' }, jeton); assert.equal(r.s, 201, JSON.stringify(r.d)); r = await api('/rest/v1/essai', {}, jeton); assert.equal(r.d.length, 1); r = await api('/rest/v1/essai'); assert.equal(r.d.length, 0); });
await pas('fichier envoyé puis lu', async () => { await con('POST', 'fichiers', { nom: 'essai', public: true }); await con('POST', 'fichiers/essai?chemin=a/b.txt', 'contenu'); assert.equal((await api('/storage/v1/object/public/essai/a/b.txt')).d, 'contenu'); });
await pas('Studio répond, avec mot de passe seulement', async () => { const S = env.MILLIONS_STUDIO; assert.equal((await fetch(`${S}/`)).status, 401); const r = await fetch(`${S}/api/platform/profile`, { headers: { authorization: `Basic ${Buffer.from(`${env.DASHBOARD_USERNAME}:${env.DASHBOARD_PASSWORD}`).toString('base64')}` } }); assert.equal(r.status, 200); });
await pas('Studio et base absents de l’adresse publique', async () => { assert.equal((await fetch(`${A}/`)).status, 404); assert.equal((await fetch(`${A}/pg/tables`)).status, 404); });
await pas('accès MCP : lit, n’écrit pas', async () => { const m = async (sql) => { const r = await fetch(`${C}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${env.MILLIONS_MCP_JETON}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'lire_sql', arguments: { sql } } }) }); return (await r.json()).result; }; const l = await m('select email from auth.users'); assert.ok(!l.isError && l.content[0].text.includes('essai@exemple.fr'), l.content[0].text); assert.ok((await m('delete from public.essai')).isError); assert.ok((await m("copy (select 1) to program 'true'")).isError); });
let dump;
await pas('sauvegarde', async () => { const avant = (await con('GET', 'sauvegardes')).liste.map((x) => x.nom); await con('POST', 'sauvegardes'); for (let i = 0; i < 30; i++) { await dort(2); const s = await con('GET', 'sauvegardes'); assert.equal(s.erreur, null); dump = s.liste.find((x) => !avant.includes(x.nom)); if (dump && !s.enCours) return; } assert.fail('pas de sauvegarde après une minute'); });
await pas('restauration', async () => {
  await con('POST', 'requete', { ecriture: true, sql: 'drop table public.essai' }); execFileSync('sh', ['millions/outils/restaurer.sh', `sauvegardes/${dump.nom}`, '--oui'], { stdio: 'inherit' });
  for (let i = 0; ; i++) { try { const r = await con('POST', 'requete', { sql: 'select mot from public.essai' }); assert.equal(r.lignes[0][0], 'bonjour'); break; } catch (e) { if (i > 10) throw e; await dort(4); } }
  for (let i = 0; ; i++) { const r = await api('/auth/v1/token?grant_type=password', ID).catch(() => ({ s: 0 })); if (r.s === 200) break; assert.ok(i < 12, 'connexion impossible après restauration'); await dort(4); }
});
await pas('transfert depuis une autre base Supabase', async () => {
  const d = (...a) => execFileSync('docker', a, { encoding: 'utf8' }); const reseau = d('inspect', '-f', '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}', 'millions-console').trim();
  d('run', '-d', '--name', 'millions-source', '--network', reseau, '-e', 'POSTGRES_PASSWORD=essai', 'supabase/postgres:17.6.1.136');
  try {
    const sql = "create table public.venue(id int primary key, mot text); insert into public.venue select g, 'mot '||g from generate_series(1,500) g; insert into auth.users(id,email) values(gen_random_uuid(),'venu@exemple.fr');";
    for (let i = 0; ; i++) { try { d('exec', '-e', 'PGPASSWORD=essai', 'millions-source', 'psql', '-h', 'localhost', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-1', '-c', sql); break; } catch (e) { if (i > 15) throw e; await dort(4); } }
    for (let tour = 0; tour < 2; tour++) {
      await con('POST', 'transfert', { base: 'postgresql://postgres:essai@millions-source:5432/postgres' });
      let e; for (let i = 0; i < 90; i++) { await dort(2); e = await con('GET', 'transfert'); if (!e.enCours) break; }
      assert.equal(e.etape, 'ok', JSON.stringify(e)); assert.deepEqual(e.tables.filter((t) => t.absentes || t.note), []); if (e.remarques.length) console.log('    remarques :', e.remarques);
      const r = await con('POST', 'requete', { sql: "select (select count(*) from public.venue), (select count(*) from auth.users), (select count(*) from public.essai)" }); assert.deepEqual(r.lignes[0].map(Number), [500, 2, 1]);
    }
  } finally { d('rm', '-f', 'millions-source'); }
});
console.log('Tout marche.');
