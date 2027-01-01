// La vie d'un serveur : mise à jour, mise à jour ratée, copie ailleurs, serveur perdu puis reconstruit.
// Après complet.mjs, sur une machine d'essai seulement (elle est effacée en route) : sudo node essais/entretien.mjs <dossier du projet>
import fs from 'node:fs'; import assert from 'node:assert/strict';
import { R, api, con, connexion, dit, entre, lance, lisEnv, mcp, pas, rate, sql } from './vraie.mjs';
const projet = process.argv[2]; const vivant = () => assert.match(dit('millions', 'etat'), /Tout va bien/);
const contenu = async () => { await entre(); return sql("select (select string_agg(mot, ',') from public.essai), (select count(*)::text from public.venue), (select count(*)::text from auth.users), (select decrypted_secret from vault.decrypted_secrets where name = 'essai')"); };

await entre(); await sql("select vault.create_secret('chut', 'essai')"); await sql('create role lecteur_essai login password \'x\'; grant select on public.essai to lecteur_essai');
const avant = await contenu(); assert.equal(avant[0][3], 'chut');
await pas('mise à jour, sans rien perdre', async () => { lance('sh', `${projet}/installer.sh`); vivant(); assert.deepEqual(await contenu(), avant); assert.ok(!fs.existsSync(`${R}/code.avant`)); });
await pas('mise à jour ratée : l’ancienne version revient', async () => {
  dit('cp', '-r', projet, '/tmp/casse'); fs.appendFileSync('/tmp/casse/console/serveur.mjs', "\nthrow new Error('version cassée exprès');\n");
  assert.match(rate('sh', '/tmp/casse/installer.sh'), /ancienne version est revenue/); vivant(); assert.deepEqual(await contenu(), avant); assert.ok(!fs.readFileSync(`${R}/code/console/serveur.mjs`, 'utf8').includes('cassée exprès'));
});
await pas('un site mal écrit ne coupe rien', async () => { fs.writeFileSync(`${R}/sites/faute.caddy`, 'site.localhost {{ oups'); assert.match(rate('millions', 'sites'), /rien n'a changé/); fs.rmSync(`${R}/sites/faute.caddy`); lance('millions', 'sites'); vivant(); });
await pas('copie ailleurs', async () => {
  assert.match(rate('millions', 'copie', 'root@localhost', '22'), /ne laisse pas encore entrer/);
  fs.appendFileSync('/root/.ssh/authorized_keys', fs.readFileSync('/root/.ssh/id_ed25519.pub')); lance('millions', 'copie', 'root@localhost', '22'); lance('millions', 'copie');
  const l = fs.readdirSync('/root/millions/sauvegardes'); assert.equal(l.length, 3, l.join()); assert.ok(fs.existsSync('/root/millions/supabase/.env')); assert.match(fs.readFileSync('/etc/cron.d/millions', 'utf8'), /^20 \* \* \* \* root millions copie/m); vivant();
});
await pas('serveur perdu, puis reconstruit depuis la copie', async () => {
  const cles = lisEnv(); dit('sh', '-c', `cd ${R}/supabase && docker compose down -v --remove-orphans 2>&1`); dit('mv', R, '/opt/perdu'); fs.rmSync('/usr/local/bin/millions'); fs.rmSync('/etc/cron.d/millions');
  lance('sh', `${projet}/installer.sh`, '--reprendre', '/root/millions'); vivant();
  for (const k of ['ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'JWT_SECRET', 'POSTGRES_PASSWORD', 'MILLIONS_MOT_DE_PASSE', 'MILLIONS_MCP_JETON']) assert.equal(lisEnv()[k], cles[k], k);
  assert.deepEqual(await contenu(), avant); const j = await connexion(); assert.equal((await api('/rest/v1/essai', {}, j)).d.length, 1);
  const d = fs.readdirSync(`${R}/sauvegardes`).filter((x) => x.endsWith('.dump')); assert.equal(d.length, 2, `la base vide a été sauvegardée : ${d}`);
  const f = await api('/storage/v1/object/public/essai/a/b.txt'); assert.equal(f.d, 'contenu'); assert.match(f.type, /text\/plain/); assert.ok(!(await mcp('select 1')).isError);
  assert.equal((await sql("select has_table_privilege('lecteur_essai', 'public.essai', 'select')::text"))[0][0], 'true'); assert.equal((await con('GET', 'etat')).services.filter((s) => !s.ok).length, 0);
});
await pas('relancer l’installation ne casse rien', async () => { lance('sh', `${projet}/installer.sh`); vivant(); assert.deepEqual(await contenu(), avant); });
console.log('Tout marche.');
