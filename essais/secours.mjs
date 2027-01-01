// Un second serveur prend la suite du premier. Le second est une machine simulée : son système, son Docker, son réseau, sur le même ordinateur.
//   sudo node essais/secours.mjs vivant   on bascule exprès, le premier marche encore : rien ne doit se perdre
//   sudo node essais/secours.mjs mort     le premier meurt d'un coup
// Sur une vraie installation d'essai : le premier serveur est arrêté en route.
import fs from 'node:fs'; import http from 'node:http'; import assert from 'node:assert/strict'; import { execFileSync, execFile } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { R, api, bilan, con, connexion, dit, dort, entre, env, jusqua, lance, pas, rate, sql } from './vraie.mjs';
const cas = process.argv[2]; const second = (...a) => execFileSync('docker', ['exec', 'second', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const lignes = async () => (await sql("select mot from public.minute where mot like 'vie %' order by id")).map((l) => Number(l[0].slice(4)));
const fichier = async (nom) => { const r = await fetch(`${env.MILLIONS_API}/storage/v1/object/public/photos/${nom}`); return { s: r.status, t: await r.text(), type: r.headers.get('content-type') }; };
const pose = (nom, corps) => api(`/storage/v1/object/photos/${nom}`, { method: 'POST', body: corps, headers: { authorization: `Bearer ${env.SERVICE_ROLE_KEY}`, 'content-type': 'image/svg+xml' } });

if (cas === 'apres') { // lancé dans le réseau du second serveur : mêmes adresses, mais c'est lui qui répond
  const { ecrites, perte, fichiers, equipe } = JSON.parse(process.argv[3]); await entre();
  await pas('le second serveur répond à la place du premier', async () => {
    const l = await lignes(); l.forEach((n, i) => assert.equal(n, i + 1, 'un trou au milieu')); const perdues = ecrites - l.length; console.log(`    ${ecrites} écritures confirmées par le premier, ${perdues} perdues`);
    assert.ok(perdues <= perte, `trop de pertes : ${perdues}`); assert.ok(await connexion(), 'le compte ne se connecte plus'); for (const f of fichiers) { const r = await fichier(f); assert.deepEqual([r.s, r.t, r.type], [200, `<svg id="${f}"/>`, 'image/svg+xml'], f); }
    await sql("insert into public.minute(mot) values ('apres')"); assert.equal((await con('GET', 'moi')).role, 'proprietaire'); assert.deepEqual((await con('GET', 'equipe')).invitations.map((x) => x.nom), equipe, 'l’équipe d’il y a une minute');
  });
  process.exit(0);
}

await entre(); const recus = []; const oreille = http.createServer((q, r) => { let t = ''; q.on('data', (x) => { t += x; }); q.on('end', () => { recus.push(t); r.end(); }); }).listen(9988, '0.0.0.0');
await pas('une seconde machine, neuve', async () => {
  fs.mkdirSync('/tmp/second', { recursive: true }); fs.writeFileSync('/tmp/second/Dockerfile', 'FROM ubuntu:24.04\nRUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -qq -y systemd systemd-sysv dbus openssh-server curl ca-certificates iproute2 iptables cron >/dev/null && mkdir -p /root/.ssh && chmod 700 /root/.ssh\nSTOPSIGNAL SIGRTMIN+3\nCMD ["/sbin/init"]\n');
  dit('docker', 'build', '-q', '-t', 'second', '/tmp/second'); dit('docker', 'run', '-d', '--name', 'second', '--hostname', 'second', '--privileged', '--cgroupns=private', '--tmpfs', '/run', '--tmpfs', '/run/lock', '-v', 'second-docker:/var/lib/docker', '-v', 'second-containerd:/var/lib/containerd', 'second'); await jusqua('ssh', () => assert.match(second('systemctl', 'is-active', 'ssh.socket', 'ssh').trim(), /^active/m));
  second('sh', '-c', 'echo "127.0.0.1 api.localhost console.localhost studio.localhost" >>/etc/hosts');
});
const ip = dit('docker', 'inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', 'second').trim(); const pid = () => dit('docker', 'inspect', '-f', '{{.State.Pid}}', 'second').trim();
const apres = (d) => lance('nsenter', '-t', pid(), '-n', process.execPath, fileURLToPath(import.meta.url), 'apres', JSON.stringify(d));
await sql('create table public.minute(id serial primary key, mot text)'); await con('POST', 'comptes', { courriel: 'essai@exemple.fr', motDePasse: 'essai-complet-1' }); await con('POST', 'equipe', { nom: 'Léa', role: 'lecteur' });
await sql("insert into storage.buckets(id, name, public) values ('photos', 'photos', true)"); await jusqua('fichier', async () => assert.equal((await pose('un.svg', '<svg id="un.svg"/>')).s, 200)); lance('millions', 'regler', 'MILLIONS_ALERTE_URL', 'http://172.17.0.1:9988/alerte'); await entre();
await jusqua('journal', () => assert.ok(Number(/^depuis=(\d+)/m.exec(fs.readFileSync(`${R}/sauvegardes/continu/etat`, 'utf8'))[1]) > 0), 180); lance('millions', 'sauvegarder');

await pas('préparer le second, d’une seule commande', async () => {
  assert.match(rate('millions', 'secours', `root@${ip}`), /ne laisse pas encore entrer/); second('sh', '-c', `echo '${fs.readFileSync('/root/.ssh/id_ed25519.pub', 'utf8').trim()}' >/root/.ssh/authorized_keys`);
  lance('millions', 'secours', `root@${ip}`); dit('systemctl', 'start', 'cron');
});
await pas('il suit, sans répondre à personne', async () => {
  await jusqua('secours prêt', () => assert.match(dit('millions'), /Serveur de secours : prêt/), 120); assert.match(second('millions'), /Base : prête/); assert.equal(second('docker', 'ps', '--format', '{{.Names}}').trim(), 'supabase-secours'); assert.throws(() => second('curl', '-sS', '-m', '5', 'http://api.localhost/')); for (const o of ['demarrer', 'redemarrer', 'appliquer', 'sauvegarder']) assert.throws(() => second('millions', o), /attend de prendre la suite/, o);
  assert.equal((await con('GET', 'sauvegardes')).secours.etat, 'ok'); assert.match(rate('sh', `${R}/code/installer.sh`, '--secours', '/root'), /sert déjà sur ce serveur/);
});
let n = 0; const ecris = async () => { await sql(`insert into public.minute(mot) values ('vie ${n + 1}')`); n++; };

if (cas === 'vivant') {
  await pas('le premier revient en arrière : le second repart de sa nouvelle base', async () => {
    const avant = second('cat', '/opt/millions/.secours-serie'); await dort(5); const t = Date.now(); await jusqua('journal', () => assert.ok(Number(/^jusque=(\d+)/m.exec(fs.readFileSync(`${R}/sauvegardes/continu/etat`, 'utf8'))[1]) * 1000 > t + 2000), 90);
    lance('millions', 'revenir', new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }), '--oui'); await entre(); await jusqua('nouvelle série', () => { assert.notEqual(second('cat', '/opt/millions/.secours-serie'), avant); assert.match(second('millions'), /Base : prête/); }, 240);
  });
  await pas('le premier a changé de version de Supabase : le second se refait', async () => { second('sed', '-i', 's|^ref=.*|ref=self-hosted/v0.0.1|', '/opt/millions/supabase/.supabase-version'); lance('millions', 'secours', `root@${ip}`); assert.match(second('cat', '/opt/millions/supabase/.supabase-version'), /v0\.[1-9]/); assert.match(second('millions'), /Base : prête/); });
  await pas('le mettre à la même version de Millions ne dérange rien', async () => { lance('millions', 'secours', `root@${ip}`); assert.match(second('millions'), /Base : prête/); });
  await pas('basculer exprès : le premier donne tout, puis s’arrête', async () => {
    const debut = Date.now(); let arret = 0; const b = new Promise((ok, non) => { execFile('docker', ['exec', 'second', 'millions', 'secours', 'prendre', '--oui'], { encoding: 'utf8' }, (e, a, c) => { console.log(`    ${a.trim().replace(/\n/g, '\n    ')}`); if (e) non(new Error(c || e.message)); else ok(); }); });
    while (Date.now() - debut < 100000) { try { await ecris(); await dort(0.2); } catch { arret = Date.now(); break; } } assert.ok(arret, 'le premier sert encore'); await pose('deux.svg', 'x').catch(() => {}); await b; console.log(`    personne n’a répondu pendant ${Math.round((Date.now() - arret) / 1000)} s`);
    // La dernière écriture a pu passer sans que sa réponse arrive : une de plus est permise, jamais une de moins.
  });
  apres({ ecrites: n, perte: 0, fichiers: ['un.svg'], equipe: ['Léa'] }); assert.match(second('millions'), /Tout va bien/);
  await pas('le premier ne se remet pas à servir', async () => { assert.match(dit('millions'), /a pris la suite/); assert.equal(dit('sh', '-c', `cd ${R}/supabase && docker compose ps -q --status running`).trim(), ''); dit('docker', 'start', 'supabase-db', 'millions-caddy'); await jusqua('arrêt', () => assert.equal(dit('sh', '-c', `cd ${R}/supabase && docker compose ps -q --status running`).trim(), ''), 130); });
} else {
  await pas('des écritures jusqu’à la mort du premier', async () => { assert.equal((await pose('tard.svg', '<svg id="tard.svg"/>')).s, 200); await con('DELETE', `equipe/${(await con('GET', 'equipe')).invitations[0].id}`); await con('POST', 'equipe', { nom: 'Hugo', role: 'editeur' }); const fin = Date.now() + 75000; while (Date.now() < fin) { await ecris(); await dort(0.4); } dit('systemctl', 'stop', 'cron'); dit('sh', '-c', "pkill -9 -f 'copie-externe.sh contin[u]' || true; pkill -9 rsync || true; pkill -9 -f 'ControlPat[h]=/run/millions' || true; docker kill $(docker ps --format '{{.Names}}' | grep -vx second)"); });
  await pas('le second prévient que le premier se tait', async () => { const f = '/root/millions/sauvegardes/continu/etat'; const t = Number(/^jusque=(\d+)/m.exec(second('cat', f))[1]); console.log(`    reçu jusqu’à ${Math.round(Date.now() / 1000 - t)} s avant`); second('sed', '-i', `s/^jusque=.*/jusque=${t - 400}/`, f); second('millions', 'secours', 'suivre'); second('millions', 'secours', 'suivre'); await dort(1); const dits = recus.filter((x) => /serveur principal/.test(x)); assert.equal(dits.length, 1, recus.join()); assert.match(dits[0], /ne donne plus de nouvelles depuis \d+ min.*millions secours prendre/); });
  await pas('il prend la suite', async () => { lance('docker', 'exec', 'second', 'millions', 'secours', 'prendre', '--oui'); });
  apres({ ecrites: n, perte: 50, fichiers: ['un.svg', 'tard.svg'], equipe: ['Hugo'] }); assert.match(second('millions'), /Tout va bien/); assert.throws(() => second('millions', 'secours', 'prendre', '--oui'), /n'est pas un serveur de secours/);
}
oreille.close(); bilan('Le second serveur a pris la suite.');
