// Ce que partagent les essais sur une vraie installation, dans /opt/millions.
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
export const R = '/opt/millions';
export const lisEnv = () => Object.fromEntries(fs.readFileSync(`${R}/supabase/.env`, 'utf8').split('\n').filter((l) => /^[A-Z]/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')]; }));
export const env = lisEnv(); const A = env.MILLIONS_API; const C = env.MILLIONS_CONSOLE; let biscuit = '';
export const dort = (s) => new Promise((r) => { setTimeout(r, s * 1000); });
export const con = async (m, p, d) => { const r = await fetch(`${C}/api/${p}`, { method: m, headers: { 'x-millions': '1', cookie: biscuit }, body: d && (typeof d === 'string' ? d : JSON.stringify(d)) }); if (p === 'entree' && r.ok) biscuit = r.headers.get('set-cookie').split(';')[0]; const j = await r.json(); if (!r.ok) throw new Error(`${m} ${p} : ${r.status} ${j.erreur}`); return j; };
export const api = async (p, o = {}, jeton) => { const r = await fetch(A + p, { ...o, headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), 'content-type': 'application/json', ...o.headers } }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d, type: r.headers.get('content-type') }; };
export const mcp = async (sql) => { const r = await fetch(`${C}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${env.MILLIONS_MCP_JETON}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'lire_sql', arguments: { sql } } }) }); return (await r.json()).result; };
export const sql = async (s, ecriture = true) => (await con('POST', 'requete', { ecriture, sql: s })).lignes;
export const pas = async (nom, f) => { const t = Date.now(); await f(); console.log(`ok  ${nom} (${Math.round((Date.now() - t) / 1000)} s)`); };
/** Comme « pas », mais un raté n'arrête pas la suite : on veut voir tous les défauts d'un coup. */
const rates = [];
export const tente = async (nom, f) => { try { await pas(nom, f); } catch (e) { rates.push(nom); console.log(`RATÉ  ${nom}\n${e.stack}`); } };
export const bilan = (bon) => { if (rates.length) { console.log(`${rates.length} raté(s) : ${rates.join(' ; ')}`); process.exit(1); } console.log(bon); };
export const jusqua = async (nom, f, s = 60) => { const fin = Date.now() + s * 1000; for (;;) { try { return await f(); } catch (e) { if (Date.now() > fin) throw new Error(`${nom} : ${e.message}`, { cause: e }); await dort(3); } } };
export const entre = () => jusqua('console', () => con('POST', 'entree', { motDePasse: env.MILLIONS_MOT_DE_PASSE }));
export const lance = (c, ...a) => execFileSync(c, a, { stdio: 'inherit' });
export const dit = (c, ...a) => execFileSync(c, a, { encoding: 'utf8' });
export const rate = (c, ...a) => { try { execFileSync(c, a, { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { return `${e.stdout}${e.stderr}`; } throw new Error(`${c} ${a.join(' ')} aurait dû échouer`); };
export const ID = { method: 'POST', body: JSON.stringify({ email: 'essai@exemple.fr', password: 'essai-complet-1' }) };
export const connexion = () => jusqua('connexion', async () => { const r = await api('/auth/v1/token?grant_type=password', ID); if (r.s !== 200) throw new Error(JSON.stringify(r.d)); return r.d.access_token; });
