// Revenir à la minute, et ne perdre que quelques secondes avec le serveur.
// Sur une vraie installation d'essai (elle est effacée en route) : sudo node essais/retour.mjs <dossier du projet>
import fs from 'node:fs'; import assert from 'node:assert/strict';
import { R, api, con, connexion, dit, dort, entre, env, jusqua, lance, lisEnv, pas, rate, sql } from './vraie.mjs';
const projet = process.argv[2]; const vivant = () => assert.match(dit('millions', 'etat'), /Tout va bien/);
const etat = () => Object.fromEntries(fs.readFileSync(`${R}/sauvegardes/continu/etat`, 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s)));
const pret = () => jusqua('journal continu', () => { const e = etat(); assert.equal(e.etat, 'ok', e.message); assert.ok(Number(e.depuis) > 0 && Number(e.jusque) > Number(e.depuis), JSON.stringify(e)); return e; }, 180);
const mots = async () => (await sql("select coalesce(string_agg(mot, ',' order by id), '') from public.minute"))[0][0];
const heure = (t) => new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' });

await entre();
await pas('le journal continu part tout seul', async () => { const e = await pret(); vivant(); assert.match(dit('millions'), /Retour à la minute : possible/); console.log(`    possible jusqu’à il y a ${Math.round(Date.now() / 1000 - e.jusque)} s`); });
await sql('create table public.minute(id serial primary key, mot text); alter table public.minute enable row level security');
await sql("insert into public.minute(mot) values ('un'), ('deux')"); await sql("insert into auth.users(id, email, aud, role, instance_id) values (gen_random_uuid(), 'avant@exemple.fr', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000')");
await con('POST', 'comptes', { courriel: 'essai@exemple.fr', motDePasse: 'essai-complet-1' });
await dort(4); const bon = Date.now(); await dort(4);
await sql("insert into public.minute(mot) values ('trois')"); await sql('delete from public.minute'); await sql('drop table public.minute'); await sql("delete from auth.users where email = 'avant@exemple.fr'");
await pas('une date d’avant le journal, ou illisible, est refusée', async () => { assert.match(rate('millions', 'revenir', '2020-01-01 10:00', '--oui'), /pas dans le journal/); assert.match(rate('millions', 'revenir', 'hier soir', '--oui'), /date illisible|pas dans le journal/); });
await jusqua('le moment est dans le journal', () => assert.ok(Number(etat().jusque) * 1000 > bon + 6000, JSON.stringify(etat())), 90);
await pas('table effacée : la base revient à la minute d’avant', async () => {
  const t = Date.now(); let coupe = 0; let fini = false; const guet = (async () => { while (!fini) { const a = Date.now(); const r = await api('/auth/v1/health').catch(() => ({ s: 0 })); await dort(0.25); if (r.s !== 200) coupe += Date.now() - a; } })();
  // Lancé à part : la mesure de la coupure continue pendant ce temps.
  const { execFile } = await import('node:child_process'); await new Promise((ok, non) => { execFile('millions', ['revenir', heure(bon), '--oui'], (e, a, b) => { console.log(`    ${a.trim().replace(/\n/g, '\n    ')}`); if (e) non(new Error(b || e.message)); else ok(); }); });
  fini = true; await guet; console.log(`    en ${Math.round((Date.now() - t) / 1000)} s, comptes injoignables ${(coupe / 1000).toFixed(1)} s`);
  await entre(); assert.equal(await mots(), 'un,deux'); assert.equal((await sql("select count(*)::text from auth.users where email = 'avant@exemple.fr'"))[0][0], '1'); vivant();
  await sql('grant select on public.minute to anon, authenticated; create policy lire on public.minute for select using (true)'); await jusqua('API', async () => { const r = await api('/rest/v1/minute?select=mot'); assert.equal(r.d.length, 2, JSON.stringify(r.d)); });
});
await pas('un second retour ne jette pas la base gardée', async () => { await pret(); assert.match(rate('millions', 'revenir', heure(Number(etat().jusque) * 1000), '--oui'), /encore là|pas dans le journal/); });
await pas('annuler le retour', async () => { lance('millions', 'revenir', 'annuler', '--oui'); await entre(); assert.equal((await sql("select to_regclass('public.minute')::text"))[0][0], null); vivant(); 
  // Courant coupé au milieu de l'échange, à ses deux moments : la commande suivante le finit, et aucune base ne se perd.
  const D = `${R}/supabase/volumes/db/data`; const coupe = (...mv) => { dit('sh', '-c', `cd ${R}/supabase && docker compose stop auth rest realtime storage functions supavisor guichet sauvegarde continu db 2>/dev/null`); fs.writeFileSync(`${R}/journaux/.echange`, 'annuler\n'); for (const [a, b] of mv) fs.renameSync(a, b); dit('sh', '-c', 'millions || true'); assert.ok(!fs.existsSync(`${R}/journaux/.echange`) && !fs.existsSync(`${D}.neuve`) && fs.existsSync(`${D}.avant`) && fs.existsSync(D)); };
  coupe([`${D}.avant`, `${D}.neuve`]); await entre(); assert.equal((await sql("select to_regclass('public.minute')::text"))[0][0], null, 'la base en service n’est plus la même'); coupe([`${D}.avant`, `${D}.neuve`], [D, `${D}.avant`]); await entre(); assert.equal(await mots(), 'un,deux'); vivant();
  lance('millions', 'revenir', 'oublier', '--oui'); assert.ok(!fs.existsSync(`${R}/supabase/volumes/db/data.avant`)); vivant(); });
await pas('le journal reprend après une coupure de la base', async () => { await pret(); dit('docker', 'kill', 'supabase-db'); dit('docker', 'start', 'supabase-db'); await entre(); await jusqua('base', () => sql("insert into public.minute(mot) values ('apres-coupure')")); const t = Date.now(); await jusqua('journal', () => assert.ok(Number(etat().jusque) * 1000 > t), 120); vivant(); });

await pas('copie ailleurs, à quelques secondes près', async () => {
  rate('millions', 'copie', 'root@localhost', '22'); fs.appendFileSync('/root/.ssh/authorized_keys', fs.readFileSync('/root/.ssh/id_ed25519.pub')); lance('millions', 'copie', 'root@localhost', '22');
  assert.match(fs.readFileSync('/etc/cron.d/millions', 'utf8'), /^\* \* \* \* \* root millions copie continu/m); assert.equal(fs.statSync('/root/millions').mode & 0o77, 0, 'la copie est lisible par d’autres');
});
await pas('serveur perdu : tout revient, sauf les dernières secondes', async () => {
  const cles = lisEnv(); dit('systemctl', 'start', 'cron'); await dort(65);
  // Une ligne par demi-seconde, jusqu'à la mort du serveur. La copie de toutes les dix secondes meurt avec lui : vivante, elle enverrait encore la fin.
  // La dernière sauvegarde, elle, date d'avant.
  let n = 0; const debut = Date.now(); while (Date.now() - debut < 30000) { await sql(`insert into public.minute(mot) values ('vie ${++n}')`); await dort(0.4); }
  fs.rmSync('/etc/cron.d/millions'); dit('sh', '-c', "pkill -9 -f 'copie-externe.sh contin[u]' || true; pkill -9 rsync || true; pkill -9 -f 'ControlPat[h]=/run/millions' || true; docker kill $(docker ps -q)"); const mort = Date.now();
  dit('sh', '-c', `cd ${R}/supabase && docker compose down -v --remove-orphans 2>&1`); dit('mv', R, '/opt/perdu'); fs.rmSync('/usr/local/bin/millions');
  lance('sh', `${projet}/installer.sh`, '--discret', '--reprendre', '/root/millions'); console.log(`    reconstruit en ${Math.round((Date.now() - mort) / 1000)} s`);
  assert.equal(lisEnv().ANON_KEY, cles.ANON_KEY); await entre(); const r = await sql("select mot from public.minute where mot like 'vie %' order by id"); const perdues = n - r.length;
  console.log(`    ${n} lignes écrites, ${perdues} perdues : ${(perdues * 30 / n).toFixed(1)} s`); assert.ok(r.length > 0, 'le journal n’a pas servi'); assert.ok(perdues * 30 / n < 20, 'trop de secondes perdues');
  r.forEach((l, i) => assert.equal(l[0], `vie ${i + 1}`, 'un trou au milieu')); assert.ok(await connexion()); await pret(); vivant(); void env;
});
console.log('Tout marche.');
