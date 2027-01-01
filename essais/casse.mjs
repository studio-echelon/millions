// Casse une vraie installation de toutes les façons, et vérifie qu'elle se relève seule sans rien perdre.
// Sur une machine d'essai seulement : sudo node essais/casse.mjs
import fs from 'node:fs'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process';
import { R, api, bilan, con, connexion, dit, dort, entre, env, jusqua, lance, pas, rate, sql, tente } from './vraie.mjs';
const ENV = `${R}/supabase/.env`; const sh = (c) => execFileSync('sh', ['-c', c], { encoding: 'utf8' });
const pid = (n) => dit('docker', 'inspect', '-f', '{{.State.Pid}}', n).trim(); const noms = sh(`cd ${R}/supabase && docker compose ps --format '{{.Name}}'`).trim().split('\n');
const remis = async (quoi, s = 240) => { const t = Date.now(); await jusqua(quoi, () => { assert.match(dit('millions', 'etat'), /Tout va bien/); }, s); await entre(); return Math.round((Date.now() - t) / 1000); };

await pas('préparation', async () => {
  await entre(); await con('POST', 'comptes', { courriel: 'essai@exemple.fr', motDePasse: 'essai-complet-1' }).catch(() => {});
  await sql("create table public.lignes_casse(id bigint generated always as identity primary key, cle uuid unique, moi uuid default auth.uid(), poids text); alter table public.lignes_casse enable row level security; grant select, insert on public.lignes_casse to authenticated; create policy a_moi on public.lignes_casse to authenticated using (moi = auth.uid()) with check (moi = auth.uid())"); await sql("notify pgrst, 'reload schema'"); await dort(3);
});
await tente('chaque service tué net, un par un', async () => { for (const n of noms) { process.kill(Number(pid(n)), 'SIGKILL'); await dort(0.5); } console.log(`    ${noms.length} services tués, relevés en ${await remis('tous debout')} s`); });
await tente('tous tués au même instant', async () => { sh(`kill -9 ${noms.map(pid).join(' ')}`); await dort(2); console.log(`    relevés en ${await remis('tous debout')} s`); });
await tente('base tuée trois fois pendant que 40 personnes écrivent : rien de confirmé ne se perd', async () => {
  const j = await connexion(); const surs = []; let fin = false; let refus = 0;
  const l = Array.from({ length: 40 }, async () => { while (!fin) { const cle = crypto.randomUUID(); try { const r = await api('/rest/v1/lignes_casse', { method: 'POST', body: JSON.stringify({ cle }), signal: AbortSignal.timeout(8000) }, j); if (r.s === 201) surs.push(cle); else { refus++; await dort(0.2); } } catch { refus++; await dort(0.2); } } });
  for (let i = 0; i < 3; i++) { await dort(5); process.kill(Number(pid('supabase-db')), 'SIGKILL'); } await dort(12); fin = true; await Promise.all(l); await remis('base debout');
  const perdues = []; for (let i = 0; i < surs.length; i += 400) perdues.push(...await sql(`select u from unnest('{${surs.slice(i, i + 400)}}'::uuid[]) u where not exists (select from public.lignes_casse where cle = u)`)); console.log(`    ${surs.length} écritures confirmées, ${refus} refusées pendant les pannes, ${perdues.length} perdue`); assert.ok(surs.length > 500); assert.equal(perdues.length, 0);
});
await tente('serveur redémarré : tout revient seul', async () => { const avant = (await sql('select count(*) from public.lignes_casse'))[0][0]; sh('systemctl restart docker'); console.log(`    de retour en ${await remis('après redémarrage', 300)} s`); assert.equal((await sql('select count(*) from public.lignes_casse'))[0][0], avant); });
await tente('disque plein : les clés et les données tiennent, et ça repart une fois vidé', async () => {
  const avant = (await sql('select count(*) from public.lignes_casse'))[0][0]; const cles = fs.readFileSync(ENV, 'utf8'); const bouchon = `${R}/bouchon`;
  try {
    for (const t of ['1G', '50M', '1M', '4K']) { for (;;) { try { sh(`fallocate -l $(( $(stat -c %s ${bouchon} 2>/dev/null || echo 0) + $(numfmt --from=iec ${t}) )) ${bouchon} 2>/dev/null`); } catch { break; } } }
    console.log(`    reste ${sh(`df -B1 --output=avail ${R} | tail -n 1`).trim()} octets`);
    rate('millions', 'regler', 'MILLIONS_BUDGET_MENSUEL', '31'); assert.equal(fs.readFileSync(ENV, 'utf8'), cles, 'les réglages ont bougé'); assert.ok(!fs.existsSync(`${R}/supabase/.env.neuf`));
    const n = fs.readdirSync(`${R}/sauvegardes`).filter((f) => /^base-.*\.dump$/.test(f)); rate('millions', 'sauvegarder'); assert.deepEqual(fs.readdirSync(`${R}/sauvegardes`).filter((f) => /^base-.*\.dump$/.test(f)), n, 'une sauvegarde vide ou abîmée est restée');
    const j = await connexion().catch(() => null); for (let i = 0; i < 40; i++) await api('/rest/v1/lignes_casse', { method: 'POST', body: JSON.stringify({ cle: crypto.randomUUID(), poids: 'x'.repeat(900000) }), signal: AbortSignal.timeout(5000) }, j).catch(() => {});
    assert.match(rate('millions', 'etat'), /disque est presque plein/);
  } finally { fs.rmSync(bouchon, { force: true }); }
  console.log(`    de retour en ${await remis('après disque plein', 300)} s`); assert.ok(Number((await sql('select count(*) from public.lignes_casse'))[0][0]) >= Number(avant)); lance('millions', 'sauvegarder'); assert.equal(fs.readFileSync(ENV, 'utf8'), cles);
});
await tente('la base n’a pas une page abîmée', () => {
  const r = execFileSync('docker', ['exec', '-i', 'supabase-db', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', 'postgres'], { encoding: 'utf8', input: "create extension if not exists amcheck with schema extensions; set search_path = extensions, public; select count(bt_index_check(c.oid, true)) from pg_class c join pg_am a on a.oid = c.relam where a.amname = 'btree' and c.relkind = 'i' and c.relpersistence = 'p'; select count(*) from pg_class c, lateral verify_heapam(c.oid) where c.relkind in ('r', 'm') and c.relpersistence = 'p'; drop extension amcheck;" }).trim().split('\n');
  console.log(`    ${r[0]} index relus, ${r[1]} défaut dans les tables`); assert.ok(Number(r[0]) > 50); assert.equal(r[1], '0');
});
bilan('Rien n’a cassé.');
