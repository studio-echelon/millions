// Derrière un autre serveur web : l'adresse du visiteur, HTTPS, le temps réel et Studio passent bien. Lancé par acote.sh.
import assert from 'node:assert/strict'; import fs from 'node:fs';
import { R, dit, env, pas, sql, entre } from './vraie.mjs';
const A = env.MILLIONS_API; const C = env.MILLIONS_CONSOLE; const S = env.MILLIONS_STUDIO; const PUB = env.SUPABASE_PUBLISHABLE_KEY;
await pas('la console s’ouvre, son biscuit ne part qu’en HTTPS', async () => {
  assert.ok(C.startsWith('https://')); await entre(); const r = await fetch(`${C}/api/entree`, { method: 'POST', headers: { 'x-millions': '1' }, body: JSON.stringify({ motDePasse: env.MILLIONS_MOT_DE_PASSE }) }); assert.match(r.headers.get('set-cookie'), /Secure/);
  assert.match(fs.readFileSync(`${R}/reglages/base.conf`, 'utf8'), /^max_connections/m); assert.notEqual((await sql("select current_setting('shared_buffers')"))[0][0], '128MB');
});
await pas('temps réel, à travers l’autre serveur web', async () => {
  const w = new WebSocket(`${A.replace('https', 'wss')}/realtime/v1/websocket?apikey=${PUB}&vsn=1.0.0`);
  await new Promise((ok, ko) => { const t = setTimeout(() => ko(new Error('pas de réponse')), 15000); w.onerror = () => ko(new Error('connexion refusée')); w.onopen = () => w.send(JSON.stringify({ topic: 'realtime:acote', event: 'phx_join', ref: '1', payload: { config: { broadcast: { self: true } } } })); w.onmessage = (m) => { if (/"status":"ok"/.test(m.data)) { clearTimeout(t); ok(); } }; }); w.close();
});
await pas('Studio accepte ses propres demandes, pas celles d’un autre site', async () => {
  const demande = async (origin) => (await fetch(`${S}/api/essai`, { method: 'POST', headers: { origin, authorization: `Basic ${Buffer.from(`${env.DASHBOARD_USERNAME}:${env.DASHBOARD_PASSWORD}`).toString('base64')}` } })).status;
  assert.notEqual(await demande(S), 403); assert.equal(await demande('https://mechant.test'), 403);
});
await pas('deviner un mot de passe : freiné, même en inventant une adresse', async () => {
  const l = []; for (let i = 0; i < 12; i++) l.push((await fetch(`${C}/api/entree`, { method: 'POST', headers: { 'x-millions': '1', 'x-forwarded-for': `6.6.6.${i}` }, body: JSON.stringify({ motDePasse: 'faux' }) })).status);
  assert.ok(l.slice(6).every((s) => s === 429), `une adresse inventée passe : ${l}`);
  const k = []; for (let i = 0; i < 12; i++) k.push((await fetch(`${A}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'content-type': 'application/json', 'x-forwarded-for': `6.6.7.${i}` }, body: JSON.stringify({ email: 'x@exemple.fr', password: 'faux' }) })).status); assert.ok(k.every((s) => s === 400 || s === 429), `comptes : ${k}`); dit('millions', 'redemarrer', 'console');
});
