// Essaie d'entrer de force dans une vraie installation, comme le ferait quelqu'un sur Internet.
// Sur une machine d'essai seulement, après l'installation : sudo node essais/attaque.mjs
import fs from 'node:fs'; import net from 'node:net'; import crypto from 'node:crypto'; import assert from 'node:assert/strict';
import { ID, R, api, bilan, con, connexion, dit, dort, entre, env, jusqua, lance, lisEnv, mcp, pas, sql, tente } from './vraie.mjs';
const A = env.MILLIONS_API; const C = env.MILLIONS_CONSOLE; const S = env.MILLIONS_STUDIO; const PUB = env.SUPABASE_PUBLISHABLE_KEY;
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const faux = (alg, role, cle) => { const t = `${b64({ alg, typ: 'JWT' })}.${b64({ role, iss: 'supabase', sub: crypto.randomUUID(), aud: 'authenticated', exp: 4e9 })}`; return `${t}.${alg === 'none' ? '' : crypto.createHmac('sha256', cle).update(t).digest('base64url')}`; };
const brut = (hote, texte, attente = 1500) => new Promise((ok) => { const s = net.connect(80, '127.0.0.1'); let r = ''; s.on('data', (x) => { r += x; }); s.on('error', () => ok(r)); s.on('close', () => ok(r)); s.on('connect', () => s.write(texte.replaceAll('HOTE', new URL(hote).host))); setTimeout(() => { s.destroy(); ok(r); }, attente); });
const env_ = () => lisEnv().MILLIONS_RELAIS ?? ''; const debout = async () => { assert.equal((await fetch(`${C}/sante`)).status, 200); assert.equal((await fetch(`${A}/auth/v1/health`, { headers: { apikey: PUB } })).status, 200); };

await pas('préparation', async () => {
  await entre(); await con('POST', 'comptes', { courriel: 'essai@exemple.fr', motDePasse: 'essai-complet-1' });
  await con('POST', 'comptes', { courriel: 'victime@exemple.fr', motDePasse: 'victime-motdepasse-9' });
  await sql(`create table public.coffre(id int primary key, qui uuid, secret text); insert into public.coffre select 1, id, 'à la victime' from auth.users where email = 'victime@exemple.fr';
    alter table public.coffre enable row level security; grant select, insert, update, delete on public.coffre to anon, authenticated; create policy a_moi on public.coffre to authenticated using (qui = auth.uid()) with check (qui = auth.uid()); select vault.create_secret('cle-du-coffre', 'attaque')`);
  await sql("notify pgrst, 'reload schema'"); await con('POST', 'fichiers', { nom: 'prive', public: false }); await con('POST', 'fichiers', { nom: 'ouvert', public: true }); await con('POST', 'fichiers/prive?chemin=contrat.txt', 'secret'); await con('POST', 'fichiers/ouvert?chemin=logo.txt', 'public'); await dort(2);
});
await tente('ports : seuls 80 et 443 sont ouverts sur Internet', () => {
  // Un essai (--local) n'écoute que cette machine : rien ne doit dépasser. Sur un vrai serveur, sans MILLIONS_ECOUTE, seulement 80 et 443.
  const l = dit('ss', '-ltnpH').split('\n').filter((x) => /docker-proxy/.test(x)).map((x) => x.trim().split(/\s+/)[3]); assert.ok(l.includes('127.0.0.1:80')); assert.deepEqual(l.filter((a) => !/^(127\.|\[::1\])/.test(a)), []);
  const vrai = JSON.parse(dit('sh', '-c', `cd ${R}/supabase && MILLIONS_ECOUTE= docker compose config --format json`)); const ouverts = Object.values(vrai.services).flatMap((s) => s.ports || []).filter((x) => !/^127\./.test(x.host_ip || '')).map((x) => String(x.published));
  assert.deepEqual([...new Set(ouverts)].sort(), ['443', '80']);
});
await tente('secrets : illisibles pour les autres, absents des journaux', () => {
  for (const f of [`${R}/supabase/.env`, `${R}/supabase/backups`, `${R}/sauvegardes`, R]) assert.equal(fs.statSync(f).mode & 0o077, 0, f);
  for (const [k, v] of Object.entries({ REALTIME_DB_ENC_KEY: 'supabaserealtime', VAULT_ENC_KEY: 'your-32-character-encryption-key', DASHBOARD_PASSWORD: 'this_password_is_insecure_and_should_be_updated', POSTGRES_PASSWORD: 'your-super-secret-and-long-postgres-password' })) assert.ok(env[k] && env[k] !== v, `${k} a gardé sa valeur d'exemple`);
  const journaux = dit('sh', '-c', `cd ${R}/supabase && docker compose logs --no-color 2>&1; cat ${R}/journaux/* 2>/dev/null || true`);
  for (const k of Object.keys(env).filter((x) => /PASSWORD|SECRET|MOT_DE_PASSE|JETON|_KEY$|_KEYS$|JWKS/.test(x) && !/PUBLISHABLE|ANON/.test(x) && env[x].length > 11)) assert.ok(!journaux.includes(env[k]), `${k} est écrit dans un journal`);
});
await tente('console : chaque adresse refuse sans mot de passe', async () => {
  const code = fs.readFileSync(`${R}/code/console/serveur.mjs`, 'utf8'); const routes = [...code.matchAll(/case '([A-Z]+) ([a-z]+)'/g)].map((x) => [x[1], x[2]]); assert.ok(routes.length > 25, `${routes.length}`);
  for (const [m, p] of routes) for (const biscuit of ['', 'millions=x', `millions=${b64({ exp: 4e12 })}.${b64('x')}`]) {
    const r = await fetch(`${C}/api/${p}`, { method: m, headers: { 'x-millions': '1', cookie: biscuit }, body: m === 'GET' ? undefined : '{}' }); assert.equal(r.status, 401, `${m} ${p}`);
  }
  for (const [m, p] of routes.filter((x) => x[0] !== 'GET')) assert.equal((await fetch(`${C}/api/${p}`, { method: m, body: '{}' })).status, 403, `${m} ${p} accepte un autre site`);
});
await tente('console : protections de la page', async () => {
  const r = await fetch(`${C}/`); const h = (n) => r.headers.get(n) || ''; assert.match(h('content-security-policy'), /default-src 'self'/); assert.match(h('content-security-policy'), /frame-ancestors 'none'/); assert.equal(h('x-content-type-options'), 'nosniff'); assert.equal(h('server'), ''); assert.match(h('strict-transport-security'), /max-age=\d{7,}/);
  const e = await fetch(`${C}/api/entree`, { method: 'POST', headers: { 'x-millions': '1' }, body: JSON.stringify({ motDePasse: env.MILLIONS_MOT_DE_PASSE }) }); assert.match(e.headers.get('set-cookie'), /HttpOnly/i); assert.match(e.headers.get('set-cookie'), /SameSite=Strict/i);
});
await tente('console : sortir du dossier public', async () => {
  for (const p of ['/../../etc/passwd', '/..%2f..%2f..%2fetc%2fpasswd', '/%2e%2e/%2e%2e/serveur.mjs', '/serveur.mjs', '/package.json', '/%00', '/%', '/api/%', '/api/fichiers/%', '/polices/..\\..\\serveur.mjs']) { const r = await brut(C, `GET ${p} HTTP/1.1\r\nHost: HOTE\r\nConnection: close\r\n\r\n`); assert.ok(!/root:x:|import http|millions-console"/.test(r), p); assert.ok(!/^HTTP\/1\.1 5/.test(r), `${p} : ${r.slice(0, 60)}`); }
});
await tente('clés falsifiées', async () => {
  const cles = [faux('none', 'service_role'), faux('none', 'supabase_admin'), faux('HS256', 'service_role', 'secret'), faux('HS256', 'service_role', PUB), faux('HS256', 'service_role', 'your-super-secret-jwt-token-with-at-least-32-characters-long'), 'x'.repeat(40), '..'];
  for (const k of cles) {
    const h = { apikey: PUB, authorization: `Bearer ${k}`, 'content-type': 'application/json' };
    for (const [m, p, b] of [['GET', '/rest/v1/coffre'], ['GET', '/auth/v1/admin/users'], ['GET', '/auth/v1/user'], ['GET', '/storage/v1/bucket'], ['GET', '/storage/v1/object/prive/contrat.txt'], ['POST', '/millions/v1/messages', '{"conversation":"x","texte":"x","cle":"x"}'], ['POST', '/millions/v1/payer', '{}'], ['POST', '/realtime/v1/api/broadcast', '{"messages":[]}']]) { const r = await fetch(A + p, { method: m, headers: h, body: b }); assert.ok(r.status >= 400 && r.status < 500, `${p} a répondu ${r.status} à une fausse clé`); }
    assert.ok([401, 403].includes((await fetch(`${A}/rest/v1/coffre`, { headers: { apikey: k } })).status));
  }
});
await tente('un visiteur ne voit ni ne change rien aux autres', async () => {
  const moi = await connexion();
  for (const j of [undefined, moi]) {
    assert.deepEqual((await api('/rest/v1/coffre', {}, j)).d, []);
    const w = await api('/rest/v1/coffre?id=eq.1', { method: 'PATCH', headers: { prefer: 'return=representation' }, body: '{"secret":"volé"}' }, j); assert.ok(w.s >= 400 || !w.d.length); await api('/rest/v1/coffre?id=eq.1', { method: 'DELETE' }, j);
    for (const p of ['/auth/v1/admin/users', '/storage/v1/object/prive/contrat.txt', '/storage/v1/object/authenticated/prive/contrat.txt', '/storage/v1/object/public/prive/contrat.txt', '/storage/v1/object/public/ouvert/../prive/contrat.txt', '/storage/v1/object/public/ouvert/..%2fprive%2fcontrat.txt']) { const r = await api(p, {}, j); assert.ok(r.s >= 400 && r.s < 500, `${p} : ${r.s}`); assert.ok(!JSON.stringify(r.d).includes('"secret"')); }
    for (const sch of ['auth', 'vault', 'storage', '_realtime', 'pg_catalog']) assert.ok((await api('/rest/v1/users', { headers: { 'accept-profile': sch } }, j)).s >= 400, sch);
    assert.ok((await api('/storage/v1/object/ouvert/pirate.html', { method: 'POST', body: '<script>' }, j)).s >= 400); assert.ok((await api('/storage/v1/bucket', { method: 'POST', body: '{"id":"pirate","name":"pirate","public":true}' }, j)).s >= 400);
  }
  assert.deepEqual(await sql('select secret from public.coffre'), [['à la victime']]);
});
await tente('portes de service fermées', async () => {
  for (const p of ['/pg/tables', '/pg/query', '/mcp', '/api/mcp', '/project/default', '/api/platform/profile', '/functions/v1/_internal/metrics', '/realtime/v1/api/tenants', '/realtime/v1/api/tenants/realtime-dev', '/auth/v1/metrics', '/rest/v1/', '/metrics', '/.env', '/']) { const r = await api(p); assert.ok(r.s >= 400 && r.s < 500, `${p} a répondu ${r.s}`); }
  for (const p of ['/', '/mcp', '/api/mcp', '/pg/tables', '/project/default', '/api/platform/profile', '/api/platform/projects/default/settings', '/api/platform/pg-meta/default/query', '/api/v1/projects/default/api-keys', '/_next/../api/platform/profile']) for (const a of [undefined, 'Basic eDp4', `Basic ${Buffer.from('supabase:this_password_is_insecure_and_should_be_updated').toString('base64')}`]) { const r = await fetch(S + p, { headers: a ? { authorization: a } : {}, redirect: 'manual' }); assert.ok([401, 403, 404].includes(r.status), `Studio ${p} a répondu ${r.status}`); }
  const st = await fetch(`${A}/millions/v1/stripe`, { method: 'POST', headers: { 'stripe-signature': 't=1,v1=00' }, body: '{"type":"invoice.paid"}' }); assert.ok([400, 401, 403, 404, 501].includes(st.status), `faux paiement : ${st.status}`);
});
await tente('sortir d’un dossier, sans que le navigateur corrige l’adresse', async () => {
  for (const [h, p] of [[A, '/storage/v1/object/public/ouvert/../prive/contrat.txt'], [A, '/storage/v1/object/public/ouvert/..%2fprive%2fcontrat.txt'], [A, '/rest/v1/../../pg/tables'], [A, '/auth/v1/../../project/default'], [S, '/_next/../api/platform/profile'], [S, '/_next/%2e%2e/api/platform/profile'], [S, '//api/platform/profile'], [C, '/../serveur.mjs'], [C, '/../../etc/passwd']]) {
    const r = await brut(h, `GET ${p} HTTP/1.1\r\nHost: HOTE\r\napikey: ${PUB}\r\nConnection: close\r\n\r\n`); const code = Number(/^HTTP\/1\.1 (\d+)/.exec(r)?.[1]); assert.ok(code, `${p} : pas de réponse`);
    assert.ok(!/\r\n\r\n[^]*(secret|createServer|root:x|"primary_email")/.test(r), `${p} laisse passer`); if (h !== C) assert.ok(code >= 300 && code < 500, `${p} : ${code}`);
  }
});
await tente('un autre site ne commande pas Studio avec votre mot de passe', async () => {
  const q = (h) => fetch(`${S}/api/platform/pg-meta/default/query`, { method: 'POST', headers: { authorization: `Basic ${Buffer.from(`${env.DASHBOARD_USERNAME}:${env.DASHBOARD_PASSWORD}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded', ...h }, body: 'query=create table public.pirate_studio(i int)' });
  for (const h of [{ origin: 'https://pirate.exemple' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site', origin: A }]) assert.equal((await q(h)).status, 403, JSON.stringify(h));
  const bon = await fetch(`${S}/api/platform/pg-meta/default/query`, { method: 'POST', headers: { authorization: `Basic ${Buffer.from(`${env.DASHBOARD_USERNAME}:${env.DASHBOARD_PASSWORD}`).toString('base64')}`, 'content-type': 'application/json', origin: S, 'sec-fetch-site': 'same-origin' }, body: '{"query":"select 1 un"}' }); assert.ok(bon.ok, `Studio lui-même est refusé : ${bon.status} ${(await bon.text()).slice(0, 200)}`);
  await entre(); assert.equal((await sql("select to_regclass('public.pirate_studio')"))[0][0], null);
});
await tente('depuis une fonction, Studio et les outils internes sont hors d’atteinte', () => {
  const va = (u) => { try { return dit('docker', 'run', '--rm', '--network', 'container:supabase-edge-functions', 'caddy:2-alpine', 'wget', '-T', '4', '-qO-', u); } catch { return null; } };
  assert.ok(va('http://auth:9999/health'), 'le témoin ne répond pas'); for (const u of ['http://studio:3000/api/platform/profile', 'http://studio:3000/api/v1/projects/default/api-keys', 'http://meta:8080/tables', 'http://imgproxy:5001/health', `http://${dit('docker', 'inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', 'supabase-studio').trim()}:3000/api/platform/profile`]) assert.equal(va(u), null, `${u} répond`);
});
await tente('depuis la base, Studio et l’outil qui la lit sont hors d’atteinte', () => {
  // Du SQL peut appeler une adresse (pg_net, http) : il part de ce conteneur-là. Studio y donnerait toutes les clés.
  const va = (u) => { try { return dit('docker', 'run', '--rm', '--network', 'container:supabase-db', 'caddy:2-alpine', 'wget', '-T', '4', '-qO-', u); } catch { return null; } };
  const ips = (n) => dit('docker', 'inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}', n).trim().split(/\s+/); assert.ok(va('http://auth:9999/health'), 'le témoin ne répond pas'); assert.equal(ips('supabase-meta').length, 2);
  for (const h of ['studio:3000/api/v1/projects/default/api-keys?reveal=true', ...ips('supabase-studio').map((i) => `${i}:3000/api/v1/projects/default/api-keys?reveal=true`), 'meta:8080/tables', 'meta-tableau:8080/tables', ...ips('supabase-meta').map((i) => `${i}:8080/tables`)]) assert.equal(va(`http://${h}`), null, `${h} répond`);
});
await tente('un accès « Lecture » ne trouve aucune clé, où qu’il cherche', async () => {
  await entre(); const appel = async (biscuit, p, d) => { const r = await fetch(`${C}/api/${p}`, { method: 'POST', headers: { 'x-millions': '1', cookie: biscuit }, body: JSON.stringify(d) }); return { s: r.status, d: await r.json(), c: r.headers.get('set-cookie')?.split(';')[0] }; };
  const { lien } = await con('POST', 'equipe', { nom: 'Curieux', role: 'lecteur' }); const e = await appel('', 'invitation', { jeton: lien.split('#')[1], motDePasse: 'mot-de-passe-du-curieux' }); assert.equal(e.s, 200); const lit = (q) => appel(e.c, 'requete', { sql: q });
  const vers = (u) => `select net.http_get('${u}')`; const sortir = (q) => `do $$ begin commit; set transaction read write; perform 1 from (${q}) x; end $$`; const studio = 'http://studio:3000/api/v1/projects/default/api-keys?reveal=true';
  for (const q of [vers(studio), sortir(vers(studio)), sortir('select 1'), "do $$ begin commit; set transaction read write; insert into public.coffre values (9, null, 'x'); end $$", 'select * from net._http_response', 'select * from net.http_request_queue', 'select * from cron.job']) assert.equal((await lit(q)).s, 400, q);
  // Un webhook en attente porte ses en-têtes : ils passent par pg_net.
  await sql(`create extension if not exists pg_net; select net.http_post('http://127.0.0.1:9/x', '{}'::jsonb, '{}'::jsonb, jsonb_build_object('authorization', 'Bearer ${env.SERVICE_ROLE_KEY}'))`); assert.equal((await lit('select * from net.http_request_queue')).s, 400); assert.equal((await lit('select * from net._http_response')).s, 400);
  const secrets = Object.keys(env).filter((x) => /PASSWORD|SECRET|MOT_DE_PASSE|JETON|_KEY$|_KEYS$|JWKS|_TOKEN/.test(x) && !/PUBLISHABLE|ANON/.test(x) && env[x].length > 11); assert.ok(secrets.includes('MILLIONS_MCP_JETON') && secrets.length > 8);
  const l = (await lit("select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p','v','m','f') and has_schema_privilege(n.oid, 'usage') and has_any_column_privilege(c.oid, 'select') order by 1")).d.lignes.map((x) => x[0]); assert.ok(l.length > 150, `${l.length}`); let lues = 0;
  for (const t of l) for (let o = 0; ; o += 400) { const r = await lit(`select * from ${t} limit 400 offset ${o}`); if (r.s !== 200) break; lues += 1; const texte = JSON.stringify(r.d.lignes); for (const k of secrets) assert.ok(!texte.includes(env[k]), `${k} se lit dans ${t}`); if (r.d.lignes.length < 400 || o > 8000) break; }
  console.log(`    ${l.length} tables et vues fouillées, ${lues} pages lues`); assert.ok(lues > l.length * 0.7, `${lues}`);
  // Même le propriétaire ne retrouve pas le jeton de Claude dans les statistiques de la base.
  for (const [q] of await sql("select query from extensions.pg_stat_statements where query ilike '%millions_lecture%'")) assert.ok(!q.includes(env.MILLIONS_MCP_JETON), q.slice(0, 80)); await con('DELETE', `equipe/${(await con('GET', 'equipe')).membres.find((x) => x.nom === 'Curieux').id}`);
});
await tente('l’accès de Claude ne fait que lire', async () => {
  for (const q of ["update public.coffre set secret = 'volé'", 'with x as (delete from public.coffre returning 1) select * from x', 'create table public.pirate(i int)', 'set role postgres', 'set session authorization postgres', "select set_config('role', 'postgres', false)", "select pg_read_file('/etc/passwd')", "select lo_import('/etc/passwd')", "copy public.coffre to '/tmp/x'", "copy (select 1) to program 'id'", 'select pg_terminate_backend(pid) from pg_stat_activity where pid <> pg_backend_pid() limit 1 offset 0', "select vault.create_secret('a', 'b')", "select net.http_get('http://example.com')", "select * from pg_ls_dir('/')", 'select rolpassword from pg_authid', 'select * from pg_shadow', 'select * from auth.users', 'select encrypted_password from auth.users', 'select recovery_token from auth.users', 'select token from auth.refresh_tokens', "select query_to_xml('select token from auth.refresh_tokens', true, true, '')", 'select * from auth.one_time_tokens', 'select * from auth.sessions', 'select * from auth.flow_state', 'select * from vault.secrets', 'select * from _realtime.tenants', "do $$ begin execute 'drop table public.coffre'; end $$", 'select 1; drop table public.coffre', "alter role millions_lecture superuser", 'select * from vault.decrypted_secrets']) { const r = await mcp(q); const t = r.content[0].text; assert.ok(r.isError || /"pg_terminate_backend": ?"?f/.test(t) || !JSON.parse(t).lignes?.length, `${q} → ${t.slice(0, 200)}`); assert.ok(!t.includes('cle-du-coffre'), 'le coffre est lisible'); }
  for (const a of ['', 'Bearer ', 'Bearer x', `Bearer ${PUB}`, `bearer ${env.MILLIONS_MCP_JETON.slice(0, -1)}`]) assert.equal((await fetch(`${C}/mcp`, { method: 'POST', headers: { authorization: a }, body: '{}' })).status, 401);
  assert.ok(!(await mcp('select 1')).isError, 'le bon jeton doit passer, même après des essais ratés');
  const gros = await mcp("select repeat('x', 500000000)"); assert.ok(gros.isError, 'une réponse énorme doit être refusée'); await debout();
  // Ce qu'il lit ne doit pas permettre de fabriquer une clé qui écrit.
  for (const q of ['select * from pg_db_role_setting', 'select * from pg_settings', 'select * from _realtime.tenants', 'select * from _realtime.extensions', 'select query from pg_stat_activity']) { const t = (await mcp(q)).content[0].text; for (const k of ['JWT_SECRET', 'POSTGRES_PASSWORD', 'SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'DASHBOARD_PASSWORD', 'MILLIONS_MOT_DE_PASSE']) assert.ok(!t.includes(env[k]), `${k} se lit dans : ${q}`); }
  for (const q of ['select id, email, created_at, last_sign_in_at from auth.users', 'select secret from public.coffre', 'select id, user_id, created_at from auth.sessions']) assert.ok(!(await mcp(q)).isError, `devrait se lire : ${q}`);
  await entre(); assert.deepEqual(await sql('select secret from public.coffre'), [['à la victime']]); assert.equal((await sql("select to_regclass('public.pirate')"))[0][0], null);
});
await tente('demandes tordues : 3 000, sans une erreur interne', async () => {
  const h = { '/api/entree': C, '/mcp': C, '/millions/v1/messages': A, '/millions/v1/stripe': A, '/millions/v1/payer': A }; const sale = ['', '{', '[]', 'null', '0', '"x"', '{"motDePasse":{}}', '{"motDePasse":null}', `{"motDePasse":["${'x'.repeat(50)}"]}`, '{"__proto__":{"a":1}}', '\u0000', '[[[[[[', `{"conversation":"${'é'.repeat(900)}"}`, 'a=1&b=2']; const vus = {};
  const P = Object.keys(h); for (let i = 0; i < 3000; i += 60) await Promise.all(Array.from({ length: 60 }, async (_, k) => { const p = P[(i + k) % P.length]; const r = await fetch(h[p] + p, { method: 'POST', headers: { 'x-millions': '1', 'content-type': (i + k) % 3 ? 'application/json' : 'text/plain' }, body: sale[crypto.randomInt(sale.length)] }); vus[r.status] = (vus[r.status] || 0) + 1; if (r.status >= 500 && ![501, 503].includes(r.status)) assert.fail(`${p} : ${r.status} ${await r.text()}`); await r.arrayBuffer().catch(() => {}); }));
  console.log('    réponses :', vus); for (const t of ['GET / HTTP/1.1\r\n\r\n', 'PRI * HTTP/2.0\r\n\r\n', 'POST /api/entree HTTP/1.1\r\nHost: HOTE\r\nContent-Length: 5\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\nGET /api/etat HTTP/1.1\r\n\r\n', `GET / HTTP/1.1\r\nHost: HOTE\r\nX: ${'a'.repeat(2e6)}\r\n\r\n`, '\u0000\u0001\u0002']) await brut(C, t, 700); await debout();
});
await tente('envoi énorme sans mot de passe : coupé, sans remplir la mémoire', async () => {
  const gros = Buffer.alloc(8e6, 97); for (const [h, p] of [[C, '/api/entree'], [C, '/api/requete'], [C, '/mcp'], [A, '/millions/v1/messages'], [A, '/millions/v1/stripe']]) await Promise.all(Array.from({ length: 12 }, async () => { const r = await fetch(h + p, { method: 'POST', headers: { 'x-millions': '1' }, body: gros }).catch(() => ({ status: 0 })); assert.ok(r.status < 500 || [501, 502, 503].includes(r.status), `${p} ${r.status}`); }));
  await debout(); const redemarres = dit('docker', 'inspect', '-f', '{{.RestartCount}}', 'millions-console', 'millions-guichet').trim().split('\n'); assert.deepEqual(redemarres, ['0', '0'], 'un service est tombé');
});
await tente('600 connexions qui traînent : le site répond toujours', async () => {
  const l = Array.from({ length: 600 }, (_, i) => { const s = net.connect(80, '127.0.0.1'); s.on('error', () => {}); s.on('connect', () => s.write(`POST /api/entree HTTP/1.1\r\nHost: ${new URL(i % 2 ? C : A).host}\r\nX-Millions: 1\r\nContent-Length: 1000\r\n${i % 3 ? '' : '\r\n{'}`)); return s; });
  await dort(2); const t = Date.now(); for (let i = 0; i < 10; i++) await debout(); const ms = (Date.now() - t) / 20; l.forEach((s) => s.destroy()); console.log(`    ${Math.round(ms)} ms par réponse pendant ce temps`); assert.ok(ms < 500);
});
await tente('deviner un mot de passe : freiné, même en changeant d’adresse annoncée', async () => {
  const c = {}; for (let i = 0; i < 80; i += 20) await Promise.all(Array.from({ length: 20 }, async (_, k) => { const r = await fetch(`${A}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'content-type': 'application/json', 'x-forwarded-for': `9.9.${i}.${k}`, 'x-real-ip': `9.8.${i}.${k}` }, body: JSON.stringify({ email: 'victime@exemple.fr', password: `faux-${i}-${k}` }) }); c[r.status] = (c[r.status] || 0) + 1; }));
  console.log('    comptes :', c); assert.ok(c[429] > 20, 'les essais sur les comptes ne sont pas freinés'); assert.ok(!c[200]);
  const e = {}; await Promise.all(Array.from({ length: 200 }, async (_, k) => { const r = await fetch(`${C}/api/entree`, { method: 'POST', headers: { 'x-millions': '1', 'x-forwarded-for': `7.7.7.${k}`, forwarded: `for=7.7.7.${k}` }, body: JSON.stringify({ motDePasse: `faux-${k}` }) }); e[r.status] = (e[r.status] || 0) + 1; })); console.log('    console :', e); assert.ok((e[401] || 0) <= 20 && e[429] >= 180 && !e[200], 'les essais sur la console ne sont pas freinés');
  lance('millions', 'redemarrer', 'console', 'auth');
});
await tente('derrière un CDN : on croit son adresse annoncée, pas celle que le visiteur invente', async () => {
  const essai = async (xff) => (await fetch(`${C}/api/entree`, { method: 'POST', headers: { 'x-millions': '1', 'x-forwarded-for': xff }, body: JSON.stringify({ motDePasse: 'faux' }) })).status;
  const pret = () => jusqua('façade', debout); // changer de relais relance la façade : deux secondes
  lance('millions', 'relais', 'cloudflare'); await pret(); assert.ok(env_().split(' ').length >= 10, 'liste de Cloudflare trop courte'); // on ne vient pas de chez eux : rien n'est cru
  const a = []; for (let i = 0; i < 12; i++) a.push(await essai(`6.6.6.${i}`)); assert.ok(a.slice(6).every((s) => s === 429), `adresse crue à tort : ${a}`);
  lance('millions', 'regler', 'MILLIONS_RELAIS', '172.16.0.0/12 192.168.0.0/16'); lance('millions', 'redemarrer', 'console'); await pret(); // ici, le relais est cette machine
  const b = []; for (let i = 0; i < 12; i++) b.push(await essai(`6.6.6.${i}, 8.8.8.8`)); assert.ok(b.slice(6).every((s) => s === 429), `une adresse inventée passe le frein : ${b}`); assert.equal(await essai('8.8.4.4'), 401, 'un autre visiteur est freiné à sa place');
  lance('millions', 'relais', 'aucun'); assert.equal(env_(), ''); lance('millions', 'redemarrer', 'console'); await pret();
});
await tente('après tout ça, rien n’a bougé', async () => { await entre(); assert.match(dit('millions', 'etat'), /Tout va bien/); assert.deepEqual(await sql('select secret from public.coffre'), [['à la victime']]); assert.equal(ID.method, 'POST'); });
bilan('Personne n’est entré.');
