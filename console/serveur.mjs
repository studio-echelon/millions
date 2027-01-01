import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { repondreMcp, sansCle } from './mcp.mjs';
import { creerTransfert } from './transfert.mjs';
import { creerDoublon } from './doublon.mjs';
import { creerCommandes } from './commandes.mjs';
import { creerActivite } from './activite.mjs';
import { creerVeille } from './veille.mjs';
import { parLaPorte } from './porte.mjs';
import { creerAtelier } from './atelier.mjs';
import { creerMigrations } from './migrations.mjs';
import { creerEquipe, RANG } from './equipe.mjs';
import { creerOauth } from './oauth.mjs';

const E = process.env;
const ICI = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ICI, 'public');
const nombre = (v, defaut) => { const x = Number(String(v ?? '').replace(',', '.')); return x > 0 ? x : defaut; }; // « 17,64 » se comprend aussi
const conf = {
  port: Number(E.PORT || 4000),
  motDePasse: E.MILLIONS_MOT_DE_PASSE || '',
  secret: E.MILLIONS_SECRET || '',
  nom: E.MILLIONS_NOM || 'Millions',
  adresse: (E.MILLIONS_ADRESSE_PUBLIQUE || '').replace(/\/$/, ''),
  studio: E.MILLIONS_STUDIO || '',
  console: (E.MILLIONS_ADRESSE_CONSOLE || '').replace(/\/$/, ''),
  deplus: E.MILLIONS_PROJET === 'oui', // un projet de plus sur le serveur : c'est le premier qui s'occupe des projets
  https: (E.MILLIONS_ADRESSE_PUBLIQUE || '').startsWith('https://'),
  clePublique: E.SUPABASE_PUBLISHABLE_KEY || E.ANON_KEY || '',
  cleSecrete: E.SUPABASE_SECRET_KEY || E.SERVICE_ROLE_KEY || '',
  service: E.SERVICE_ROLE_KEY || '',
  auth: E.MILLIONS_AUTH_URL || 'http://auth:9999',
  stockage: E.MILLIONS_STOCKAGE_URL || 'http://storage:5000',
  sauvegardes: E.MILLIONS_SAUVEGARDES || '/sauvegardes',
  fonctions: E.MILLIONS_FONCTIONS_URL || 'http://functions:9000',
  meta: E.MILLIONS_META_URL || 'http://meta:8080',
  cout: nombre(E.MILLIONS_COUT_MENSUEL, 0),
  budget: nombre(E.MILLIONS_BUDGET_MENSUEL, 30),
  mcp: E.MILLIONS_MCP_JETON || '',
  mcpEcrit: E.MILLIONS_MCP_ECRITURE === '1',
  heures: Math.max(1, Number(E.MILLIONS_SAUVEGARDE_HEURES) || 1),
  tailleMax: nombre(E.MILLIONS_FICHIER_MAX, 209715200),
};
if (conf.motDePasse.length < 12 || conf.secret.length < 32) {
  console.error('MILLIONS_MOT_DE_PASSE (12 caractères) et MILLIONS_SECRET (32 caractères) sont obligatoires.');
  process.exit(1);
}

const connexion = {
  host: E.POSTGRES_HOST || 'db', port: Number(E.POSTGRES_PORT || 5432),
  user: E.MILLIONS_DB_USER || 'postgres', password: E.POSTGRES_PASSWORD, database: E.POSTGRES_DB || 'postgres',
  application_name: 'millions-console',
};
if (conf.mcp && conf.mcp.length < 32) {
  console.error('MILLIONS_MCP_JETON doit faire au moins 32 caractères. Accès MCP coupé.');
  conf.mcp = '';
}
const bassin = new pg.Pool({ ...connexion, max: 4, idleTimeoutMillis: 10000, connectionTimeoutMillis: 4000, statement_timeout: 15000, query_timeout: 20000, keepAlive: true }); // query_timeout : une base figée ne fige pas la veille avec elle
bassin.on('error', () => {});
bassin.on('connect', (c) => c.on('error', () => {})); // sans cela, une coupure en pleine transaction arrêterait tout le programme
const id = pg.escapeIdentifier;

class Erreur extends Error { constructor(code, message) { super(message); this.code = code; } }
const refuse = (code, message) => { throw new Erreur(code, message); };

/* ---------- session ---------- */
const signe = (t) => crypto.createHmac('sha256', conf.secret).update(t).digest('base64url');
const egal = (a, b) => {
  const [x, y] = [a, b].map((v) => crypto.createHash('sha256').update(String(v)).digest());
  return crypto.timingSafeEqual(x, y);
};
const DUREE = 12 * 3600;
const PATRON_V = signe(`mot de passe ${conf.motDePasse}`).slice(0, 12); // le changer ferme les sessions du propriétaire, et coupe ses accords
const equipe = creerEquipe({ dossier: conf.sauvegardes, patron: PATRON_V, refuse });
const nouvelleSession = ({ id, v }) => { const t = `${Date.now() + DUREE * 1000}.${crypto.randomBytes(12).toString('base64url')}.${id}.${id ? v : PATRON_V}`; return `${t}.${signe(t)}`; };
/** La personne derrière la demande, ou rien. Relu à chaque fois : quelqu'un de retiré ne reste pas jusqu'au soir. */
async function personne(req) {
  const c = /(?:^|;\s*)millions=([^;]+)/.exec(req.headers.cookie || '')?.[1]; if (!c) return null;
  const i = c.lastIndexOf('.'); const t = c.slice(0, i); if (i <= 0 || !egal(c.slice(i + 1), signe(t))) return null;
  const [fin, , qui, v] = t.split('.'); if (!(Number(fin) > Date.now()) || v === undefined || (!qui && v !== PATRON_V)) return null;
  return equipe.membre(qui, Number(v));
}
const biscuit = (v, age) => `millions=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${conf.https ? '; Secure' : ''}`;
// Caddy est le seul à joindre la console : la dernière adresse de la liste est celle qu'il a vue.
const adresseDe = (req) => (req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;
/** Une même personne a tout un bloc d'adresses IPv6 : on compte par bloc. */
function bloc(ip) {
  if (!ip?.includes(':') || ip.includes('.')) return ip;
  const [a, b] = ip.split('::').map((x) => x.split(':').filter(Boolean));
  return (b ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a).slice(0, 4).join(':');
}
const echecs = new Map();
function freine(ip, max = 5) {
  const e = echecs.get(ip);
  if (e && e.n >= max && Date.now() - e.t < 60000) refuse(429, 'Trop d’essais. Réessayez dans une minute.');
  if (e && Date.now() - e.t >= 60000) echecs.delete(ip);
}
function note(ip) {
  const e = echecs.get(ip) || { n: 0 }; echecs.delete(ip);
  if (echecs.size > 5000) echecs.delete(echecs.keys().next().value); // le plus ancien s'en va, jamais tous d'un coup
  echecs.set(ip, { n: e.n + 1, t: Date.now() });
}

/* ---------- outils ---------- */
async function corps(req, max = 1e6) {
  const morceaux = []; let n = 0;
  for await (const m of req) { n += m.length; if (n > max) refuse(413, 'Demande trop grosse.'); morceaux.push(m); }
  if (!n) return {};
  let d = null; try { d = JSON.parse(Buffer.concat(morceaux)); } catch {}
  if (!d || typeof d !== 'object') refuse(400, 'Demande illisible.'); req.lu = d; return d;
}
async function interne(base, chemin, options = {}) {
  let r;
  try {
    r = await fetch(base + chemin, {
      ...options, signal: options.duplex ? undefined : AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${conf.service}`, apikey: conf.service, ...(options.body && !options.duplex ? { 'content-type': 'application/json' } : {}), ...options.headers },
    });
  } catch { refuse(502, 'Ce service ne répond pas. Regardez la vue d’ensemble.'); }
  const texte = await r.text();
  let d = null; try { d = texte ? JSON.parse(texte) : null; } catch { d = { message: texte.slice(0, 200) }; }
  if (!r.ok) refuse(r.status === 401 || r.status === 403 ? 502 : r.status, d?.msg || d?.message || d?.error || `Erreur ${r.status}`);
  return { d, h: r.headers };
}
const joindre = (hote, port) => new Promise((ok) => {
  const s = net.connect({ host: hote, port, timeout: 2000 });
  const fin = (v) => { s.destroy(); ok(v); };
  s.on('connect', () => fin(true)).on('error', () => fin(false)).on('timeout', () => fin(false));
});

/* ---------- état du serveur ---------- */
const SERVICES = [
  ['base', 'Base de données', null],
  ['comptes', 'Comptes', E.MILLIONS_SONDE_AUTH || 'auth:9999'],
  ['api', 'API', E.MILLIONS_SONDE_REST || 'rest:3000'],
  ['direct', 'Temps réel', E.MILLIONS_SONDE_REALTIME || 'realtime:4000'],
  ['fichiers', 'Fichiers', E.MILLIONS_SONDE_STOCKAGE || 'storage:5000'],
  ['fonctions', 'Fonctions', E.MILLIONS_SONDE_FONCTIONS || 'functions:9000'],
];
let cpuAvant = null; let cpuPart = 0;
function mesureCpu() {
  const t = os.cpus().reduce((a, c) => { const s = Object.values(c.times).reduce((x, y) => x + y, 0); return { total: a.total + s, libre: a.libre + c.times.idle }; }, { total: 0, libre: 0 });
  if (cpuAvant && t.total > cpuAvant.total) cpuPart = 1 - (t.libre - cpuAvant.libre) / (t.total - cpuAvant.total);
  cpuAvant = t;
}
mesureCpu(); setInterval(mesureCpu, 5000).unref();

async function memoire() {
  try {
    const m = await fsp.readFile('/proc/meminfo', 'utf8');
    const v = (k) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(m)[1]) * 1024;
    return { total: v('MemTotal'), utilise: v('MemTotal') - v('MemAvailable') };
  } catch { return { total: os.totalmem(), utilise: os.totalmem() - os.freemem() }; }
}
async function listeSauvegardes() {
  let noms = [];
  try { noms = await fsp.readdir(conf.sauvegardes); } catch { return []; }
  const l = await Promise.all(noms.filter((n) => /^base-[\w-]+\.dump$/.test(n)).map(async (nom) => {
    const s = await fsp.stat(path.join(conf.sauvegardes, nom)); return { nom, taille: s.size, date: s.mtime };
  }));
  return l.sort((a, b) => b.date - a.date);
}
/** De quand à quand on peut revenir, écrit toutes les dix secondes par le journal continu. */
async function etatContinu() {
  const t = await fsp.readFile(path.join(conf.sauvegardes, 'continu', 'etat'), 'utf8').catch(() => null); if (!t) return null;
  const v = Object.fromEntries(t.trim().split('\n').map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; })); const avant = (await fsp.readFile(path.join(conf.sauvegardes, '.base-avant'), 'utf8').catch(() => '')).trim();
  return { ok: v.etat === 'ok', depuis: Number(v.depuis) * 1000 || null, jusque: Number(v.jusque) * 1000 || null, taille: Number(v.taille) * 1024 || 0, message: v.message || '', avant: avant ? Number(avant) * 1000 : null };
}
/** Le second serveur, prêt à prendre la suite : ce qu'il dit de lui-même chaque minute, rapporté par la copie externe. */
async function etatSecours() {
  const t = await fsp.readFile(path.join(conf.sauvegardes, '.secours'), 'utf8').catch(() => null); if (!t) return null;
  const v = Object.fromEntries(t.trim().split('\n').map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; })); const vu = Number(v.vu) * 1000 || 0;
  return { etat: Date.now() - vu > 10 * 60000 ? 'muet' : v.etat, vu, jusque: Number(v.jusque) * 1000 || null, message: (v.message || '').slice(0, 300) };
}
async function revenir(quand, secondes = 0) {
  const c = await etatContinu() || refuse(409, 'Le journal continu ne tourne pas. Sur le serveur : millions journaux continu'); if (['annuler', 'oublier'].includes(quand)) { if (!c.avant) refuse(409, 'Il n’y a pas de base d’avant.'); return atelier.revenir(quand, secondes); }
  const t = typeof quand === 'number' ? quand : Date.parse(quand); if (!Number.isFinite(t)) refuse(400, 'Date illisible. Écrivez-la comme ceci : 2027-01-31T14:32:00+01:00'); if (!c.depuis || t < c.depuis || t > (c.jusque || 0)) refuse(400, 'Ce moment n’est pas dans le journal.');
  if (c.avant) refuse(409, 'La base d’avant le dernier retour est encore gardée. Reprenez-la ou effacez-la d’abord.'); return atelier.revenir(Math.floor(t / 1000), secondes);
}
async function etatSauvegarde() {
  const lire = (n) => fsp.readFile(path.join(conf.sauvegardes, n), 'utf8').catch(() => null);
  const liste = await listeSauvegardes(); const der = liste[0]?.date.getTime(); const prevue = Number(await lire('.prochaine')) * 1000; const H = 3600e3;
  // Une grosse base se sauvegarde moins souvent : on se fie à l'heure prévue, avec de la marge.
  const limite = prevue > der ? prevue + Math.max(2 * H, (prevue - der) / 2) : der + (conf.heures * 2 + 1) * H;
  return { liste, continu: await etatContinu(), secours: await etatSecours(), enCours: (await lire('.demande')) !== null, erreur: (await lire('.erreur'))?.slice(0, 400) || null, retard: !!der && Date.now() > limite };
}
async function etat() {
  const services = await Promise.all(SERVICES.map(async ([cle, nom, cible]) => {
    if (!cible) return { cle, nom, ok: await bassin.query('select 1').then(() => true, () => false) };
    const [h, p] = cible.split(':'); return { cle, nom, ok: await joindre(h, Number(p)) && await parLaPorte(cle) };
  }));
  const base = services[0].ok ? (await bassin.query(`select pg_database_size(current_database())::float8 taille,
    (select count(*)::int from pg_stat_activity where backend_type='client backend') connexions,
    current_setting('max_connections')::int connexions_max,
    (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname='public') tables`)).rows[0] : null;
  let comptes = null;
  if (base) comptes = await bassin.query('select count(*)::int n from auth.users').then((r) => r.rows[0].n, () => null);
  let disque = null;
  try { const s = await fsp.statfs(conf.sauvegardes); disque = { total: s.blocks * s.bsize, utilise: (s.blocks - s.bfree) * s.bsize }; } catch {}
  const s = await etatSauvegarde();
  const mem = await memoire();
  const alertes = [];
  if (mem.utilise / mem.total > 0.88) alertes.push('La mémoire est presque pleine');
  if (disque && disque.utilise / disque.total > 0.85) alertes.push('Le disque est presque plein');
  if (base && base.connexions / base.connexions_max > 0.8) alertes.push('Trop de connexions à la base');
  if (s.erreur) alertes.push('La dernière sauvegarde a échoué');
  else if (!s.liste[0]) alertes.push('Aucune sauvegarde pour l’instant');
  else if (s.retard) alertes.push('Les sauvegardes ont pris du retard');
  const guichet = E.MILLIONS_GUICHET_URL ? await fetch(`${E.MILLIONS_GUICHET_URL}/sante`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => ({ panne: true })) : null;
  return { services, guichet, alertes, memoire: mem, disque, processeur: { part: cpuPart, coeurs: os.cpus().length }, base, comptes, sauvegarde: s.liste[0] || null, sauvegardeEnRetard: s.retard, continu: s.continu, secours: s.secours, cout: conf.cout, budget: conf.budget };
}

/* ---------- tables ---------- */
const INTERNES = `'pg_catalog','information_schema','pg_toast','auth','storage','realtime','_realtime','_analytics','_supabase','supabase_functions','supabase_migrations','extensions','graphql','graphql_public','vault','pgsodium','pgbouncer','net','cron'`;
const aLeRole = (r, droit) => `coalesce((select has_table_privilege(oid, c.oid, '${droit}') from pg_roles where rolname='${r}'), false)`;
async function tables() {
  return (await bassin.query(`select n.nspname schema, c.relname nom, greatest(c.reltuples,0)::float8 lignes,
      pg_total_relation_size(c.oid)::float8 taille, c.relrowsecurity rls,
      (select count(*)::int from pg_policy p where p.polrelid=c.oid) regles,
      (${aLeRole('anon', 'select')} or ${aLeRole('authenticated', 'select')} or ${aLeRole('anon', 'insert')} or ${aLeRole('authenticated', 'insert')}) api
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind in ('r','p') and not c.relispartition and n.nspname not in (${INTERNES}) and n.nspname !~ '^pg_'
    order by n.nspname='public' desc, 1, 2`)).rows;
}
async function structure(schema, nom) {
  const t = (await tables()).find((x) => x.schema === schema && x.nom === nom) || refuse(404, 'Table introuvable.');
  const colonnes = (await bassin.query(`select a.attname nom, format_type(a.atttypid,a.atttypmod) type, a.attnotnull obligatoire,
      pg_get_expr(d.adbin,d.adrelid) defaut, (a.attidentity='a' or a.attgenerated<>'') auto,
      coalesce((select true from pg_index i where i.indrelid=c.oid and i.indisprimary and a.attnum=any(i.indkey)),false) cle
    from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
    left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
    where n.nspname=$1 and c.relname=$2 and a.attnum>0 and not a.attisdropped order by a.attnum`, [schema, nom])).rows;
  return { ...t, colonnes, sql: `${id(schema)}.${id(nom)}` };
}
const colonne = (t, n) => t.colonnes.find((c) => c.nom === n) || refuse(400, `Colonne inconnue : ${n}`);
const LONG = 2000;
async function lignes(schema, nom, q) {
  const t = await structure(schema, nom);
  const page = Math.max(0, Number(q.get('page')) || 0); const par = 50;
  const vals = []; let ou = '';
  if (q.get('texte')) { vals.push(`%${q.get('texte').replace(/[\\%_]/g, '\\$&')}%`); ou = ` where ${id(colonne(t, q.get('colonne')).nom)}::text ilike $1`; }
  const cles = t.colonnes.filter((c) => c.cle).map((c) => id(c.nom));
  // À égalité, un ordre fixe : sinon une ligne peut paraître deux fois, ou jamais, d'une page à l'autre.
  const fixe = cles.length ? cles.join(',') : t.lignes < 200000 ? 'tableoid, ctid' : '';
  const c1 = q.get('tri') && colonne(t, q.get('tri'));
  const tri = [c1 && `${id(c1.nom)} ${q.get('sens') === 'desc' ? 'desc' : 'asc'}${c1.obligatoire ? '' : ' nulls last'}`, fixe].filter(Boolean).join(',');
  const champs = t.colonnes.map((c, i) => `left(${id(c.nom)}::text,${LONG + 1}) c${i}`).join(',');
  const r = await bassin.query({ text: `select ${champs || '1'} from ${t.sql}${ou}${tri ? ` order by ${tri}` : ''} limit ${par} offset ${page * par}`, values: vals, rowMode: 'array' });
  const estime = !ou && t.lignes > 100000;
  const total = estime ? t.lignes : (await bassin.query(`select count(*)::float8 n from ${t.sql}${ou}`, vals)).rows[0].n;
  return { ...t, sql: undefined, lignes: r.rows, total, estime, page, par, long: LONG };
}
function condition(t, cle, vals) {
  const pk = t.colonnes.filter((c) => c.cle);
  if (!pk.length) refuse(400, 'Cette table n’a pas de clé primaire : passez par les requêtes.');
  return pk.map((c) => { if (cle?.[c.nom] == null) refuse(400, 'Ligne mal désignée.'); vals.push(String(cle[c.nom])); return `${id(c.nom)}=$${vals.length}::${c.type}`; }).join(' and ');
}
const valeurs = (t, v, vals) => Object.entries(v || {}).map(([n, x]) => { const c = colonne(t, n); vals.push(x === null ? null : String(x)); return [id(c.nom), `$${vals.length}::${c.type}`]; });
async function ecrireLigne(methode, schema, nom, d) {
  const t = await structure(schema, nom); const vals = [];
  if (methode === 'POST') {
    const v = valeurs(t, d.valeurs, vals);
    await bassin.query(v.length ? `insert into ${t.sql} (${v.map((x) => x[0])}) values (${v.map((x) => x[1])})` : `insert into ${t.sql} default values`, vals);
    return { ok: true };
  }
  let texte;
  if (methode === 'PATCH') {
    const v = valeurs(t, d.valeurs, vals); if (!v.length) refuse(400, 'Rien à changer.');
    texte = `update ${t.sql} set ${v.map((x) => x.join('=')).join(',')} where ${condition(t, d.cle, vals)}`;
  } else texte = `delete from ${t.sql} where ${condition(t, d.cle, vals)}`;
  const r = await bassin.query(texte, vals);
  if (!r.rowCount) refuse(404, 'Cette ligne n’existe plus.');
  return { ok: true };
}
async function acces(schema, nom, ouvrir) {
  const t = await structure(schema, nom);
  const c = await bassin.connect();
  try {
    await c.query('begin');
    if (ouvrir) {
      await c.query(`alter table ${t.sql} enable row level security`);
      await c.query(`grant usage on schema ${id(schema)} to anon, authenticated, service_role`);
      await c.query(`grant select on ${t.sql} to anon`);
      await c.query(`grant select, insert, update, delete on ${t.sql} to authenticated, service_role`);
      const seqs = (await c.query(`select distinct pg_get_serial_sequence($1, attname) s from pg_attribute where attrelid=$1::regclass and attnum>0 and not attisdropped`, [t.sql])).rows;
      for (const { s } of seqs) if (s) await c.query(`grant usage, select on sequence ${s} to authenticated, service_role`);
    } else await c.query(`revoke all on ${t.sql} from anon, authenticated`);
    await c.query('commit');
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  return { ok: true };
}
/** Lance une requête sans garder tout son résultat en mémoire : les premières lignes, et le compte des autres. */
const parFlot = (c, demande, max, attente = 45000) => new Promise((ok, non) => {
  const q = new pg.Query({ ...demande, rowMode: 'array' }); let de = null; let rows = []; let vues = 0; let poids = 0;
  let recu = 0; // depuis la dernière ligne
  // Une seule valeur peut peser un demi-gigaoctet : on raccroche avant que la mémoire de la console y passe.
  c.connection.stream.on('data', (x) => { recu += x.length; if (recu > 32e6) { clearTimeout(garde); c.connection.stream.destroy(); non(new Erreur(413, 'La réponse est trop lourde. Demandez moins de lignes ou de colonnes.')); } });
  const garde = setTimeout(() => { c.connection.stream.destroy(); non(new Erreur(503, 'La base ne répond pas.')); }, attente);
  q.on('row', (l, r) => {
    if (r !== de) { de = r; rows = []; vues = 0; poids = 0; }
    recu = 0; vues++; if (rows.length < max && poids < 16e6) { rows.push(l); for (const v of l) poids += v?.length ?? 8; }
  });
  q.on('error', (e) => { clearTimeout(garde); non(e); });
  q.on('end', (r) => { clearTimeout(garde); const f = Array.isArray(r) ? r.at(-1) : r; ok({ fields: f.fields, command: f.command, rowCount: f.rowCount, rows: f === de ? rows : [], vues: f === de ? vues : 0 }); });
  c.query(q);
});
async function requete({ sql, ecriture }, lecteur) {
  if (!sql?.trim()) refuse(400, 'La requête est vide.');
  if (lecteur && ecriture) refuse(403, 'Votre accès est en lecture seule.'); if (lecteur && !conf.mcp) refuse(409, 'La lecture à part est coupée : MILLIONS_MCP_JETON est vide.');
  // Quelqu'un qui ne fait que regarder passe par un utilisateur de la base qui ne sait rien faire d'autre.
  const c = new pg.Client({ ...connexion, ...(lecteur && { user: 'millions_lecture', password: conf.mcp }), statement_timeout: 30000, connectionTimeoutMillis: 4000 });
  c.on('error', () => {});
  await c.connect();
  const debut = performance.now();
  try {
    // Dans une transaction ouverte ici, un bloc de code ne peut ni la fermer ni repasser en écriture.
    if (lecteur) await c.query('begin read only'); else if (!ecriture) await c.query('set session characteristics as transaction read only');
    const r = await parFlot(c, { text: sql, ...(lecteur && { queryMode: 'extended' }) }, 500);
    const aff = (v) => (v === null ? null : v instanceof Date ? v.toISOString() : Buffer.isBuffer(v) ? `\\x${v.toString('hex')}` : typeof v === 'object' ? JSON.stringify(v) : String(v)).slice?.(0, 5000) ?? null;
    return { colonnes: r.fields.map((f) => f.name), lignes: r.rows.map((l) => l.map((v) => (v === null ? null : aff(v)))), total: r.vues, touchees: r.rowCount, commande: r.command, ms: Math.round(performance.now() - debut) };
  } finally { c.end().catch(() => {}); }
}

/* ---------- accès MCP ---------- */
async function requeteUnique({ sql, ecriture, valeurs }) {
  if (!ecriture && !conf.mcp) refuse(409, 'L’accès en lecture est coupé : MILLIONS_MCP_JETON est vide.');
  // La lecture passe par un utilisateur à part, créé par serveur/lecture.sql : « begin read only » seul laisse passer COPY TO PROGRAM.
  const qui = ecriture ? {} : { user: 'millions_lecture', password: conf.mcp };
  const c = new pg.Client({ ...connexion, ...qui, application_name: 'millions-mcp', statement_timeout: 20000, connectionTimeoutMillis: 4000 });
  c.on('error', () => {});
  await c.connect().catch((e) => { throw e.code === '28P01' || e.code === '28000' ? new Erreur(503, 'L’utilisateur millions_lecture n’est pas prêt. Sur le serveur : millions redemarrer sauvegarde') : e; });
  try {
    await c.query(ecriture ? 'begin' : 'begin read only');
    // Le mode étendu refuse plusieurs requêtes d'un coup : impossible de sortir de la lecture seule.
    const r = await parFlot(c, { text: sql, values: valeurs, queryMode: 'extended', types: { getTypeParser: () => (v) => v } }, 200);
    await c.query(ecriture ? 'commit' : 'rollback');
    const lignes = r.rows.map((l) => Object.fromEntries(l.map((v, i) => [r.fields[i].name, typeof v === 'string' ? v.slice(0, 2000) : v])));
    return { commande: r.command, total: r.rowCount, lignes };
  } catch (e) {
    if (!ecriture && e.code === '42501' && /^permission denied for (table|view|schema|materialized)/.test(e.message)) e.message += '. Les mots de passe, les jetons et les secrets ne se lisent pas ici. Pour les comptes, nommez les colonnes : id, email, created_at, last_sign_in_at, raw_user_meta_data';
    throw e;
  } finally { c.end().catch(() => {}); }
}
/** Toutes les tables avec leurs colonnes et leurs liens : la carte, et les mots proposés par l'éditeur. */
async function carte() {
  return (await bassin.query(`select n.nspname schema, c.relname nom, c.relrowsecurity rls, json_agg(json_build_object('nom',a.attname,'type',format_type(a.atttypid,a.atttypmod),
      'cle',coalesce(a.attnum=any(k.conkey),false),'vers',f.vers) order by a.attnum) colonnes
    from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
    left join pg_constraint k on k.conrelid=c.oid and k.contype='p'
    left join lateral (select json_build_object('schema',n2.nspname,'nom',c2.relname,'colonne',a2.attname) vers from pg_constraint x join pg_class c2 on c2.oid=x.confrelid join pg_namespace n2 on n2.oid=c2.relnamespace
      join pg_attribute a2 on a2.attrelid=c2.oid and a2.attnum=x.confkey[array_position(x.conkey,a.attnum)] where x.conrelid=c.oid and x.contype='f' and a.attnum=any(x.conkey) limit 1) f on true
    where c.relkind in ('r','p') and not c.relispartition and n.nspname not in (${INTERNES}) and n.nspname !~ '^pg_' group by 1,2,3 order by n.nspname='public' desc, 1, 2`)).rows;
}
async function decrire(schema, nom) {
  const { sql, ...t } = await structure(schema, nom);
  const index = (await bassin.query('select indexdef from pg_indexes where schemaname=$1 and tablename=$2', [schema, nom])).rows.map((x) => x.indexdef);
  const acces = (await bassin.query('select policyname nom, cmd action, roles::text roles, qual condition, with_check verification from pg_policies where schemaname=$1 and tablename=$2', [schema, nom])).rows;
  return { ...t, index, acces };
}
const transfert = creerTransfert({ dossier: conf.sauvegardes, stockage: conf.stockage, cle: conf.service, bassin, refuse });
const doublon = creerDoublon({ dossier: conf.sauvegardes, secret: conf.secret, transfert, refuse });
doublon.demarrer();
const commandes = creerCommandes({ dossier: conf.sauvegardes, lire: (sql, valeurs) => requeteUnique({ sql, valeurs, ecriture: false }), refuse });
const activite = creerActivite({ bassin, memoire, cpu: () => cpuPart, periode: Number(E.MILLIONS_ACTIVITE_MS) || 60000 });
const veille = creerVeille({ dossier: conf.sauvegardes, etat: async () => ({ ...await etat(), doublon: await doublon.resume() }), bassin, nom: conf.adresse || conf.nom, alerteUrl: E.MILLIONS_ALERTE_URL, battementUrl: E.MILLIONS_BATTEMENT_URL, periode: Number(E.MILLIONS_VEILLE_MS) || undefined });
veille.demarrer();

/* ---------- plan de la base et modèles ---------- */
async function plan() {
  const liste = await tables(); const un = (r) => r.rows[0].d;
  const [colonnes, liens, regles, fonctions, declencheurs, enumerations] = await Promise.all([
    bassin.query(`select coalesce(json_object_agg(t, c),'{}') d from (select n.nspname||'.'||c.relname t, json_agg(a.attname||' '||format_type(a.atttypid,a.atttypmod)||case when a.attnotnull then ' obligatoire' else '' end||coalesce(' = '||left(pg_get_expr(d.adbin,d.adrelid),120),'') order by a.attnum) c from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where c.relkind in ('r','p','v','m') and a.attnum>0 and not a.attisdropped and n.nspname not in (${INTERNES}) and n.nspname !~ '^pg_' group by 1) x`),
    bassin.query(`select coalesce(json_agg(k.conrelid::regclass::text||' : '||pg_get_constraintdef(k.oid) order by k.conrelid::regclass::text),'[]') d from pg_constraint k join pg_namespace n on n.oid=k.connamespace where k.contype in ('p','u','f') and n.nspname not in (${INTERNES}) and n.nspname !~ '^pg_'`),
    bassin.query("select coalesce(json_agg(json_build_object('table',schemaname||'.'||tablename,'regle',policyname,'action',cmd,'roles',roles::text,'condition',qual,'verification',with_check) order by tablename, policyname),'[]') d from pg_policies where schemaname not in ('auth','storage','realtime','cron')"),
    bassin.query(`select coalesce(json_agg(json_build_object('fonction',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')','rend',pg_get_function_result(p.oid),'droits_du_proprietaire',p.prosecdef) order by p.proname),'[]') d from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind in ('f','p') and n.nspname not in (${INTERNES}) and n.nspname !~ '^pg_' and not exists(select from pg_depend d where d.objid=p.oid and d.deptype='e')`),
    bassin.query(`select coalesce(json_agg(pg_get_triggerdef(t.oid) order by t.tgname),'[]') d from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname not in ('storage','realtime')`),
    bassin.query("select coalesce(json_object_agg(t, v),'{}') d from (select n.nspname||'.'||y.typname t, json_agg(e.enumlabel order by e.enumsortorder) v from pg_enum e join pg_type y on y.oid=e.enumtypid join pg_namespace n on n.oid=y.typnamespace where n.nspname='public' group by 1) x"),
  ]);
  return { tables: liste.map((t) => ({ table: `${t.schema}.${t.nom}`, lignes_environ: t.lignes, ouverte_a_l_api: t.api, protegee_par_ligne: t.rls, regles: t.regles })), colonnes: un(colonnes), contraintes: un(liens), regles_d_acces: un(regles), fonctions: un(fonctions), declencheurs: un(declencheurs), enumerations: un(enumerations) };
}
const MODELES = { commentaires: ['Commentaires', 'Sous un article, un modèle 3D, un produit. Réponses, modération et limite anti-spam', ['commentaires']], messages: ['Messages privés', 'À deux ou en groupe, avec le « lu ». Seuls les membres les voient', ['conversations', 'participants', 'messages_prives']], abonnements: ['Paiements et abonnements', 'Le livre de comptes, la formule de chacun et sa date de fin. Stripe le remplit, personne ne peut tricher', ['abonnements', 'paiements', 'evenements_paiement', 'clients_paiement', 'evenements_stripe']] };
async function modeles() {
  const la = new Set((await tables()).filter((t) => t.schema === 'public').map((t) => t.nom));
  return Promise.all(Object.entries(MODELES).map(async ([cle, [nom, texte, t]]) => ({ cle, nom, texte, tables: t, pose: t.every((x) => la.has(x)), sql: await fsp.readFile(path.join(ICI, 'modeles', `${cle}.sql`), 'utf8') })));
}
async function poserModele(cle) {
  const m = Object.hasOwn(MODELES, cle) ? (await modeles()).find((x) => x.cle === cle) : refuse(404, 'Modèle inconnu.');
  if (m.pose) refuse(409, 'Ce modèle est déjà en place.');
  const c = await bassin.connect();
  try { await c.query('begin'); await c.query(m.sql); await c.query("notify pgrst, 'reload schema'"); await c.query('commit'); } catch (e) { await c.query('rollback').catch(() => {}); if (e.code === '42P07') refuse(409, 'Une table du même nom existe déjà. Rien n’a été changé.'); throw e; } finally { c.release(); }
  return { ok: true };
}

/* ---------- ce qui permet de tout faire sans ouvrir le serveur ---------- */
/** Une fonction se lance-t-elle ? Une demande OPTIONS, que le navigateur envoie lui aussi, suffit à le savoir. */
async function essayerFonction(nom) {
  try {
    const r = await fetch(`${conf.fonctions}/${nom}`, { method: 'OPTIONS', headers: { origin: 'https://essai.invalid' }, signal: AbortSignal.timeout(30000) }); const t = await r.text();
    return /^(BOOT|WORKER)_/.test(r.headers.get('sb-error-code') || '') || /"BOOT_ERROR"/.test(t) ? { erreur: 'La fonction ne démarre pas : une faute dans le code ou un import introuvable.' } : { adresse: `${conf.adresse}/functions/v1/${nom}` };
  } catch { return { erreur: 'La fonction ne répond pas.' }; }
}
async function types(schemas) {
  const l = (schemas?.length ? schemas : ['public']).map((x) => (/^[\w-]{1,63}$/.test(x) ? x : refuse(400, 'Nom de schéma invalide.')));
  let r; try { r = await fetch(`${conf.meta}/generators/typescript?included_schemas=${l.join(',')}`, { signal: AbortSignal.timeout(30000) }); } catch { refuse(409, 'Les types sont fabriqués par un outil de Studio, qui n’est pas installé ici (--sans-studio).'); }
  const t = await r.text(); if (!r.ok) refuse(502, 'Les types n’ont pas pu être fabriqués.'); return t;
}
/** Tout ce qu'il faut pour brancher un site, sans aucun secret : la clé publique est faite pour être lue par les visiteurs. */
const brancher = () => ({
  adresse: conf.adresse, cle_publique: conf.clePublique, installer: 'npm install @supabase/supabase-js',
  code: `import { createClient } from '@supabase/supabase-js'\nexport const supabase = createClient('${conf.adresse}', '${conf.clePublique}')`,
  variables: { vite: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'], next: ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'] },
  si_le_site_utilise_deja_supabase: 'Changez seulement l’adresse et la clé : le reste du code ne bouge pas. Cherchez supabase.co et createClient dans le projet.',
  a_verifier: ['Chaque table lue par le site a la protection par ligne et ses règles (bilan le dit)', 'SITE_URL et ADDITIONAL_REDIRECT_URLS contiennent l’adresse du site (lire_reglages)', 'Les courriels sont réglés avant d’ouvrir les inscriptions', 'La clé secrète ne va jamais dans une page : seulement dans une fonction ou un serveur'],
});
const atelier = creerAtelier({ racine: E.MILLIONS_ATELIER || '/atelier', liste: E.MILLIONS_REGLAGES || '/reglages.tsv', fonctions: E.MILLIONS_FONCTIONS || '/fonctions', sauvegardes: conf.sauvegardes, essayer: essayerFonction, refuse });
const migrations = creerMigrations({ connexion, derniere: async () => (await listeSauvegardes())[0], sauvegarder: () => demanderSauvegarde(), parFlot, refuse });
async function creerSeau({ nom, publique, taille_max, types: t } = {}) {
  if (!/^[a-z0-9][a-z0-9._-]{1,62}$/.test(nom || '')) refuse(400, 'Le nom est en minuscules, sans espace : photos-de-profil');
  await interne(conf.stockage, '/bucket', { method: 'POST', body: JSON.stringify({ id: nom, name: nom, public: publique === true, ...(taille_max && { file_size_limit: taille_max }), ...(t?.length && { allowed_mime_types: t }) }) });
  return { ok: true, nom, public: publique === true, a_faire: 'Ajoutez les règles d’accès sur storage.objects par une migration : sans règle, seuls les fichiers d’un dossier public se lisent, et personne n’envoie.' };
}
const demanderSauvegarde = async () => { await fsp.writeFile(path.join(conf.sauvegardes, '.demande'), new Date().toISOString()); return { ok: true }; };
async function mcp(req, res) {
  if (!conf.mcp) refuse(404, 'L’accès MCP est coupé.');
  const o = req.headers.origin; if (o && (!URL.canParse(o) || new URL(o).host !== req.headers.host)) refuse(403, 'Demande refusée.');
  const ip = `mcp ${bloc(adresseDe(req))}`; // le bon jeton passe toujours : 64 caractères au hasard ne se devinent pas
  const donne = /^Bearer (.+)$/i.exec(req.headers.authorization || '')?.[1] || ''; const moi = egal(donne, conf.mcp) ? { nom: 'Claude', role: 'proprietaire', tout: conf.mcpEcrit } : await oauth.porteur(donne);
  // Sans accès, on dit où en demander un : claude.ai ouvre alors la page d'accord.
  if (!moi) { if (conf.console) res.setHeader('www-authenticate', `Bearer resource_metadata="${conf.console}/.well-known/oauth-protected-resource/mcp"`); if (donne) { freine(ip); note(ip); } refuse(401, 'Jeton MCP incorrect.'); }
  echecs.delete(ip);
  if (req.method !== 'POST') { res.setHeader('allow', 'POST'); refuse(405, 'Utilisez POST.'); }
  await repondreMcp(req, res, await corps(req), { etat, bilan: veille.bilan, plan, tables, decrire, requete: requeteUnique, sauvegarder: demanderSauvegarde, transfert: transfert.etat, doublon, commandes, atelier, migrations, types, brancher, modeles, poserModele, creerSeau, ecriture: moi.tout, atelierOuvert: RANG[moi.role] >= RANG.administrateur, agit: RANG[moi.role] >= RANG.editeur && (!moi.par || moi.tout), noter: (quoi) => equipe.noter(moi.par ? `${moi.par}, pour ${moi.nom}` : moi.nom, quoi), retour: async () => { const c = await etatContinu(); return c ? { possible_depuis: c.depuis && new Date(c.depuis).toISOString(), possible_jusque: c.jusque && new Date(c.jusque).toISOString(), marche: c.ok, ...(c.message && { message: c.message }), ...(c.avant && { base_gardee_du: new Date(c.avant).toISOString() }) } : { marche: false }; }, revenir: (q) => revenir(q, 50), projets: conf.deplus ? null : projets });
}

/* ---------- accord donné à claude.ai ou à une autre application ---------- */
const oauth = creerOauth({ adresse: conf.console, secret: conf.secret, equipe, refuse });
/** Les adresses fixées par la norme OAuth. Rend vrai si la demande était pour elles. */
async function routesOauth(req, res, url) {
  const rend = (code, d) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization, mcp-protocol-version' }); res.end(d ? JSON.stringify(d) : undefined); return true; };
  const p = url.pathname; if (!p.startsWith('/.well-known/') && !p.startsWith('/oauth/')) return false; if (!conf.mcp || !conf.console) return rend(404, { error: 'not_found' }); if (req.method === 'OPTIONS') return rend(204);
  if (req.method === 'GET' && ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'].includes(p)) return rend(200, oauth.fiche);
  if (req.method === 'GET' && p === '/.well-known/oauth-authorization-server') return rend(200, oauth.serveur);
  if (req.method !== 'POST') return rend(404, { error: 'not_found' });
  const lire = async () => { const m = []; let n = 0; for await (const x of req) { n += x.length; if (n > 20000) refuse(413, 'Demande trop grosse.'); m.push(x); } const t = Buffer.concat(m).toString(); if (!/json/.test(req.headers['content-type'] || '')) return Object.fromEntries(new URLSearchParams(t)); try { return JSON.parse(t) || {}; } catch { return {}; } };
  try {
    if (p === '/oauth/application') return rend(201, oauth.inscrire(await lire()));
    if (p === '/oauth/jeton') return rend(200, await oauth.jeton(await lire()));
    if (p === '/oauth/retirer') { await oauth.revoquer((await lire()).token); return rend(200, {}); }
  } catch (e) { if (e.oauth) return rend(e.code, { error: e.oauth, error_description: e.message }); throw e; }
  return rend(404, { error: 'not_found' });
}

/* ---------- projets de ce serveur ---------- */
const projets = {
  async liste() {
    const { texte } = await atelier.projets(); const jusqua = (x) => x.replace(/\/$/, '');
    return texte.split('\n').filter(Boolean).map((l) => { const [nom, adresse, mo, services, copie, libre] = l.split('\t'); return { nom, console: jusqua(adresse), memoire: Number(mo) * 1048576, services: Number(services), copieDe: copie || null, ...(libre && { libre: Number(libre) * 1048576 }) }; });
  },
  creer: ({ nom, copieDe, avecDonnees, domaine } = {}, secondes) => atelier.projet(secondes, 'creer', nomProjet(nom), copieDe ? nomProjet(copieDe) : '', avecDonnees === true ? '1' : '', /^[a-z0-9.-]{0,200}$/.test(domaine || '') ? domaine || '' : refuse(400, 'Nom de domaine invalide.')),
  changements: async (nom) => { const r = await atelier.projet(60, 'changements', nomProjet(nom)); return { changements: r.texte.split('\n').filter((l) => /^\d{4,} /.test(l)).map((l) => { const i = l.indexOf(' '); return { version: l.slice(0, i), nom: l.slice(i + 1) }; }) }; },
  publier: (nom, secondes) => atelier.projet(secondes, 'publier', nomProjet(nom)),
  retirer: (nom) => atelier.projet(0, 'retirer', nomProjet(nom)),
};
const nomProjet = (n) => (/^[a-z][a-z0-9-]{1,20}$/.test(n || '') ? n : refuse(400, 'Le nom d’un projet est court, en minuscules, sans espace : boutique'));

/* ---------- connexion d'entreprise (SAML) ---------- */
const sso = {
  async liste() { const d = await interne(conf.auth, '/admin/sso/providers').then((r) => r.d, (e) => { if (e.code === 404) return null; throw e; }); return { ouvert: !!d, fiche: `${conf.adresse}/auth/v1/sso/saml/metadata`, retour: `${conf.adresse}/auth/v1/sso/saml/acs`, entreprises: (d?.items || []).map((x) => ({ id: x.id, domaines: (x.domains || []).map((y) => y.domain), identite: x.saml?.entity_id ?? '', cree: x.created_at })) }; },
  async ajouter({ domaines, fiche } = {}) {
    const l = String(domaines || '').toLowerCase().split(/[\s,]+/).filter(Boolean); if (!l.length || l.length > 20 || !l.every((x) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(x))) refuse(400, 'Il faut le domaine des adresses de l’entreprise : exemple.fr');
    const f = String(fiche || '').trim(); const u = /^https:\/\/\S+$/.test(f); if (!u && !f.startsWith('<')) refuse(400, 'Il faut l’adresse https de la fiche donnée par l’entreprise, ou son contenu XML.');
    await interne(conf.auth, '/admin/sso/providers', { method: 'POST', body: JSON.stringify({ type: 'saml', domains: l, ...(u ? { metadata_url: f } : { metadata_xml: f }), attribute_mapping: { keys: { email: { names: ['email', 'mail', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress', 'urn:oid:0.9.2342.19200300.100.1.3'] }, full_name: { names: ['name', 'displayName', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'] } } } }) }); return { ok: true };
  },
  async retirer(id) { await interne(conf.auth, `/admin/sso/providers/${uuid(id)}`, { method: 'DELETE' }); return { ok: true }; },
};

/* ---------- comptes et fichiers ---------- */
const uuid = (v) => (/^[0-9a-f-]{36}$/i.test(v) ? v : refuse(400, 'Compte inconnu.'));
async function listeComptes(q) {
  const p = new URLSearchParams({ page: String(Number(q.get('page') || 0) + 1), per_page: '50' });
  if (q.get('texte')) p.set('filter', q.get('texte'));
  const { d, h } = await interne(conf.auth, `/admin/users?${p}`);
  return {
    total: Number(h.get('x-total-count')) || d.users.length,
    comptes: d.users.map((u) => ({ id: u.id, courriel: u.email || u.phone || 'Anonyme', cree: u.created_at, vu: u.last_sign_in_at || null, confirme: !!(u.email_confirmed_at || u.phone_confirmed_at), bloque: !!u.banned_until && new Date(u.banned_until) > new Date(), via: u.app_metadata?.provider || 'email' })),
  };
}
const seau = (v) => encodeURIComponent(v || refuse(400, 'Dossier manquant.'));
function chemin(v) {
  const p = String(v || '').split('/').filter(Boolean);
  if (!p.length || p.some((x) => x === '.' || x === '..')) refuse(400, 'Chemin invalide.');
  return p.map(encodeURIComponent).join('/');
}

/* ---------- qui peut quoi, et qui a fait quoi ---------- */
// Ce qui n'est pas écrit ici demande d'être administrateur.
const DROITS = new Map([
  ...['POST sortie', 'GET moi', 'POST moi', 'GET etat', 'GET activite', 'GET carte', 'GET structure', 'GET modeles', 'GET tables', 'POST requete', 'GET comptes', 'GET fichiers', 'GET sauvegardes', 'GET transfert', 'GET doublon', 'GET commandes', 'GET fonctions', 'GET migrations', 'GET branchement', 'GET accord', 'POST accord', 'DELETE accord'].map((x) => [x, RANG.lecteur]),
  ...['POST modeles', 'POST tables', 'PATCH tables', 'DELETE tables', 'POST acces', 'POST comptes', 'PATCH comptes', 'DELETE comptes', 'POST fichiers', 'DELETE fichiers', 'POST sauvegardes', 'DELETE commandes'].map((x) => [x, RANG.editeur]),
  ...['POST equipe', 'PATCH equipe', 'DELETE equipe'].map((x) => [x, RANG.proprietaire]),
]);
/** Télécharger une sauvegarde, c'est partir avec toute la base. Lancer une commande, c'est lire ; en ajouter une, non. */
const droit = (r, p) => (r === 'GET sauvegardes' && p[1] ? RANG.administrateur : r === 'POST commandes' ? (p[1] ? RANG.lecteur : RANG.editeur) : DROITS.get(r) ?? RANG.administrateur);
const MOT = { lecteur: 'Votre accès permet de regarder, pas de changer.', editeur: 'Cette action est réservée aux administrateurs.', administrateur: 'Cette action est réservée au propriétaire.' };
const EN = { lecteur: 'lecture', editeur: 'édition', administrateur: 'administration' };
function geste(r, p, d = {}, q, fait) {
  const ou = [p[1], p[2]].filter(Boolean).join('.');
  switch (r) {
    case 'POST requete': return d.ecriture ? `a lancé du SQL : ${sansCle(String(d.sql))}` : null;
    case 'POST tables': return `a ajouté une ligne dans ${ou}`; case 'PATCH tables': return `a modifié une ligne de ${ou}`; case 'DELETE tables': return `a supprimé une ligne de ${ou}`;
    case 'POST acces': return `a ${d.ouvrir === true ? 'ouvert' : 'fermé'} ${ou} à l’API`; case 'POST modeles': return `a posé le modèle ${p[1]}`;
    case 'POST comptes': return p[2] === 'lien' ? `a envoyé un lien à ${d.courriel}` : `a créé le compte ${d.courriel}`; case 'PATCH comptes': return `a ${d.bloque ? 'bloqué' : 'débloqué'} le compte ${p[1]}`; case 'DELETE comptes': return `a supprimé le compte ${p[1]}`;
    case 'POST fichiers': return p[1] ? `a envoyé ${q.get('chemin')} dans ${p[1]}` : `a créé l’espace ${d.nom}`; case 'DELETE fichiers': return `a supprimé ${q.get('chemin')} de ${p[1]}`;
    case 'GET sauvegardes': return p[1] ? `a téléchargé la sauvegarde ${p[1]}` : null; case 'POST sauvegardes': return 'a lancé une sauvegarde'; case 'POST retour': return d.quand === 'annuler' ? 'a repris la base d’avant le retour' : d.quand === 'oublier' ? 'a effacé la base d’avant le retour' : `a ramené la base au ${new Date(d.quand).toISOString()}`;
    case 'POST transfert': return 'a lancé un transfert depuis Supabase'; case 'POST doublon': return p[1] ? null : 'a commencé le doublon'; case 'DELETE doublon': return 'a arrêté le doublon'; case 'POST commandes': return p[1] ? null : `a ajouté la commande ${d.nom}`; case 'DELETE commandes': return `a retiré la commande ${p[1]}`;
    case 'POST reglages': return `a changé des réglages : ${Object.keys(d).join(', ')}`; case 'POST cles': return `a posé la clé ${d.nom}`; case 'DELETE cles': return `a retiré la clé ${p[1]}`; case 'POST redemarrer': return `a redémarré ${p[1]}`; case 'DELETE fonctions': return `a retiré la fonction ${p[1]}`;
    case 'POST branchement': return p[1] === 'mcp' ? 'a affiché le jeton de Claude' : 'a affiché la clé secrète'; case 'POST equipe': return `a invité ${d.nom}, en ${EN[d.role]}`; case 'PATCH equipe': return `a passé ${fait.nom} en ${EN[d.role]}`; case 'DELETE equipe': return `a retiré ${fait.nom} de l’équipe`;
    case 'POST accord': return p[1] === 'reponse' && d.oui ? `a branché une application${d.tout ? ', qui peut tout faire' : ', en lecture'}` : null; case 'DELETE accord': return 'a débranché une application'; case 'POST projets': return { creer: `a créé le projet ${d.nom}${d.copieDe ? `, copie de ${d.copieDe}` : ''}`, publier: `a publié les changements de ${d.nom}`, retirer: `a retiré le projet ${d.nom}` }[p[1]] ?? null;
    case 'POST entreprises': return `a branché l’entreprise ${d.domaines}`; case 'DELETE entreprises': return 'a débranché une entreprise'; default: return null;
  }
}

/* ---------- routes ---------- */
const J = JSON.stringify;
async function api(req, res, url) {
  const m = req.method; const q = url.searchParams;
  const p = url.pathname.slice(5).split('/').map(decodeURIComponent);
  const r = `${m} ${p[0]}`;
  if (m !== 'GET') {
    if (req.headers['x-millions'] !== '1') refuse(403, 'Demande refusée.');
    const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) refuse(403, 'Demande refusée.');
  }
  if (r === 'GET entree') return { equipe: await equipe.existe() };
  if (r === 'POST entree' || r === 'POST invitation') {
    const d = await corps(req, 2000); const ip = bloc(adresseDe(req)); const nom = String(d.nom || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 60);
    // Un compteur par compte visé : réussir à entrer chez soi n'efface pas les essais faits chez un autre. Et un pour tous les comptes ensemble.
    const vise = `${ip} ${r === 'POST invitation' ? 'lien' : nom ? `nom ${nom}` : 'serveur'}`; freine(vise); freine(ip, 20); note(vise); note(ip); // compté avant de vérifier : mille essais d'un coup ne passent pas
    let moi;
    if (r === 'POST invitation') { if (!d.motDePasse) { const vu = await equipe.voir(d.jeton); echecs.delete(vise); const e = echecs.get(ip); if (e) e.n--; return vu; } moi = await equipe.accepter(d); }
    else if (nom) moi = await equipe.entrer(d.nom, d.motDePasse ?? ''); else if (egal(d.motDePasse ?? '', conf.motDePasse)) moi = { id: '' };
    if (!moi) refuse(401, d.nom ? 'Nom ou mot de passe incorrect.' : 'Mot de passe incorrect.');
    echecs.delete(vise); const e = echecs.get(ip); if (e) e.n--; res.setHeader('set-cookie', biscuit(nouvelleSession(moi), DUREE)); return { ok: true };
  }
  const moi = await personne(req) || refuse(401, 'Session terminée.'); if (RANG[moi.role] < droit(r, p)) refuse(403, MOT[moi.role]); req.moi = moi;
  const d = await traite(req, res, { m, q, p, r, moi }); const g = geste(r, p, req.lu, q, d); if (g) equipe.noter(moi.nom, g);
  // Un code ou un réglage par défaut peut porter une clé écrite en clair : qui ne fait que regarder ne la voit pas.
  return d !== undefined && moi.role === 'lecteur' && p[0] !== 'branchement' ? JSON.parse(sansCle(J(d))) : d;
}
async function traite(req, res, { m, q, p, r, moi }) {
  switch (r) {
    case 'GET moi': return { ...moi, rang: RANG[moi.role], projets: !conf.deplus };
    case 'POST moi': { const x = await equipe.changerMotDePasse(moi.id, await corps(req, 2000)); res.setHeader('set-cookie', biscuit(nouvelleSession(x), DUREE)); return { ok: true }; }
    case 'GET equipe': return equipe.liste();
    case 'POST equipe': { const x = await equipe.inviter(await corps(req, 2000)); return { nom: x.nom, lien: `${conf.console || `${conf.https ? 'https' : 'http'}://${req.headers.host}`}/invitation#${x.jeton}` }; }
    case 'PATCH equipe': return equipe.changerRole(p[1], (await corps(req, 2000)).role);
    case 'DELETE equipe': return equipe.retirer(p[1]);
    case 'GET accord': return p[1] ? oauth.presenter(Object.fromEntries(q), moi) : { applications: await oauth.liste(moi) };
    case 'POST accord': { const d = await corps(req, 10000); return oauth.accorder(d.demande || {}, moi, d); }
    case 'DELETE accord': return await oauth.retirerAccord(p[1], moi) ? { ok: true } : refuse(404, 'Cette application n’est plus branchée.');
    case 'POST retour': return revenir((await corps(req, 2000)).quand);
    case 'GET projets': if (conf.deplus) refuse(409, 'Les projets se gèrent depuis la console du premier.'); return p[1] ? projets.changements(p[1]) : projets.liste();
    case 'POST projets': { if (conf.deplus) refuse(409, 'Les projets se gèrent depuis la console du premier.'); const d = await corps(req, 2000); return p[1] === 'creer' ? projets.creer(d) : p[1] === 'publier' ? projets.publier(d.nom) : p[1] === 'retirer' ? projets.retirer(d.nom) : refuse(404, 'Page inconnue.'); }
    case 'GET entreprises': return sso.liste();
    case 'POST entreprises': return sso.ajouter(await corps(req, 300000));
    case 'DELETE entreprises': return sso.retirer(p[1]);
    case 'POST sortie': res.setHeader('set-cookie', biscuit('', 0)); return { ok: true };
    case 'GET etat': return { ...await etat(), veille: veille.resume() };
    case 'GET activite': return activite.lire();
    case 'GET carte': return carte();
    case 'GET structure': return decrire(p[1], p[2]);
    case 'GET modeles': return modeles();
    case 'POST modeles': return poserModele(p[1]);
    case 'GET tables': return p[1] ? lignes(p[1], p[2], q) : tables();
    case 'POST tables': case 'PATCH tables': case 'DELETE tables': return ecrireLigne(m, p[1], p[2], await corps(req));
    case 'POST acces': return acces(p[1], p[2], (await corps(req)).ouvrir === true);
    case 'POST requete': return requete(await corps(req), moi.role === 'lecteur');
    case 'GET comptes': return listeComptes(q);
    case 'POST comptes': {
      const d = await corps(req);
      if (p[2] === 'lien') { await interne(conf.auth, '/recover', { method: 'POST', body: J({ email: d.courriel }) }); return { ok: true }; }
      await interne(conf.auth, '/admin/users', { method: 'POST', body: J({ email: d.courriel, password: d.motDePasse, email_confirm: true }) }); return { ok: true };
    }
    case 'PATCH comptes': await interne(conf.auth, `/admin/users/${uuid(p[1])}`, { method: 'PUT', body: J({ ban_duration: (await corps(req)).bloque ? '876000h' : 'none' }) }); return { ok: true };
    case 'DELETE comptes': await interne(conf.auth, `/admin/users/${uuid(p[1])}`, { method: 'DELETE', body: J({ should_soft_delete: false }) }); return { ok: true };
    case 'GET fichiers': {
      if (!p[1]) return (await interne(conf.stockage, '/bucket')).d.map((b) => ({ nom: b.name, id: b.id, public: b.public }));
      const prefixe = (q.get('dans') || '').replace(/^\/+|\/+$/g, '');
      const { d } = await interne(conf.stockage, `/object/list/${seau(p[1])}`, { method: 'POST', body: J({ prefix: prefixe ? `${prefixe}/` : '', limit: 500, offset: Math.max(0, Number(q.get('page')) || 0) * 500, sortBy: { column: 'name', order: 'asc' } }) });
      return { suite: d.length === 500, liste: d.filter((f) => f.name !== '.emptyFolderPlaceholder').map((f) => ({ nom: f.name, dossier: !f.id, taille: f.metadata?.size ?? null, type: f.metadata?.mimetype ?? null, date: f.updated_at })) };
    }
    case 'POST fichiers': {
      if (!p[1]) { const d = await corps(req); await interne(conf.stockage, '/bucket', { method: 'POST', body: J({ id: d.nom, name: d.nom, public: !!d.public }) }); return { ok: true }; }
      if (Number(req.headers['content-length'] || 0) > conf.tailleMax) refuse(413, 'Fichier trop gros.');
      await interne(conf.stockage, `/object/${seau(p[1])}/${chemin(q.get('chemin'))}`, { method: 'POST', body: Readable.toWeb(req), duplex: 'half', headers: { 'content-type': req.headers['content-type'] || 'application/octet-stream', 'cache-control': 'max-age=31536000', 'x-upsert': q.get('remplacer') === '1' ? 'true' : 'false' } });
      return { ok: true };
    }
    case 'DELETE fichiers': await interne(conf.stockage, `/object/${seau(p[1])}`, { method: 'DELETE', body: J({ prefixes: [decodeURIComponent(chemin(q.get('chemin')))] }) }); return { ok: true };
    case 'GET sauvegardes': {
      if (!p[1]) return etatSauvegarde();
      const f = (await listeSauvegardes()).find((x) => x.nom === p[1]) || refuse(404, 'Sauvegarde introuvable.');
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': f.taille, 'content-disposition': `attachment; filename="${f.nom}"` });
      fs.createReadStream(path.join(conf.sauvegardes, f.nom)).on('error', () => res.destroy()).pipe(res); return undefined;
    }
    case 'POST sauvegardes': return demanderSauvegarde();
    case 'GET transfert': return transfert.etat();
    case 'POST transfert': {
      const d = await corps(req, 20000); if ((await doublon.resume()).actif) refuse(409, 'Un doublon tourne déjà. Arrêtez-le d’abord.');
      const fait = await transfert.lancer(d); await doublon.oublier(); return fait;
    }
    case 'GET doublon': return doublon.resume();
    case 'POST doublon': return p[1] === 'maintenant' ? doublon.maintenant() : doublon.commencer(await corps(req, 20000));
    case 'DELETE doublon': return doublon.arreter();
    case 'GET commandes': return { mcp: !!conf.mcp, commandes: await commandes.liste() };
    case 'POST commandes': return p[1] ? commandes.lancer(p[1], (await corps(req)).valeur) : commandes.ajouter(await corps(req));
    case 'DELETE commandes': return commandes.retirer(p[1]);
    case 'GET reglages': return p[1] ? atelier.reponse(p[1]) : { ...await atelier.reglages(), retour: `${conf.adresse}/auth/v1/callback` };
    case 'POST reglages': return atelier.changer(await corps(req, 50000));
    case 'POST cles': { const d = await corps(req, 20000); return atelier.secret(String(d.nom || ''), String(d.valeur || '')); }
    case 'DELETE cles': return atelier.secret(String(p[1] || ''), null);
    case 'GET journaux': return p[1] ? atelier.journaux(p[1]) : { services: atelier.SERVICES };
    case 'POST redemarrer': return atelier.redemarrer(p[1]);
    case 'GET fonctions': return p[1] ? atelier.lireFonction(p[1]) : atelier.listeFonctions();
    case 'DELETE fonctions': return atelier.retirerFonction(p[1]);
    case 'GET migrations': return migrations.liste();
    case 'GET branchement': return { adresse: conf.adresse, console: conf.console, studio: conf.studio, clePublique: conf.clePublique, mcp: !!conf.mcp, mcpEcrit: conf.mcpEcrit };
    case 'POST branchement': return p[1] === 'mcp' ? { jeton: conf.mcp } : { cleSecrete: conf.cleSecrete };
    default: return refuse(404, 'Page inconnue.');
  }
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
async function fichierStatique(url, res) {
  let f = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname)));
  if (!f.startsWith(PUBLIC + path.sep) || !TYPES[path.extname(f)]) f = path.join(PUBLIC, 'index.html');
  try {
    const d = await fsp.readFile(f);
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)], 'cache-control': f.endsWith('.woff2') ? 'public, max-age=31536000' : 'no-cache' }); res.end(d);
  } catch { res.writeHead(404); res.end(); }
}
const ERREURS_PG = { 25006: 'Lecture seule : activez l’écriture pour lancer cette requête.', 57014: 'Requête trop longue, arrêtée.', 23505: 'Cette valeur existe déjà.', 23503: 'Une autre table dépend de cette ligne.', 23502: 'Une colonne obligatoire est vide.' };

const serveur = http.createServer(async (req, res) => {
  res.setHeader('content-security-policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('x-frame-options', 'DENY');
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/sante') { res.end('ok'); return; }
    if (url.pathname === '/mcp') { await mcp(req, res); return; }
    if (await routesOauth(req, res, url)) return;
    if (!url.pathname.startsWith('/api/')) { await fichierStatique(url, res); return; }
    const d = await api(req, res, url);
    if (d !== undefined) { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(J(d)); }
  } catch (e) {
    if (res.headersSent) { res.destroy(); return; }
    const estPg = typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code) && e.severity;
    const reseau = !estPg && !(e instanceof Erreur) && /ECONN|ENOTFOUND|timeout|terminated/i.test(`${e.code} ${e.message}`);
    const code = e instanceof Erreur ? e.code : estPg ? 400 : reseau ? 503 : e instanceof URIError ? 400 : 500;
    if (code === 500) console.error(e);
    const message = e instanceof Erreur ? e.message : estPg ? (ERREURS_PG[e.code] || e.message) : reseau ? 'La base de données ne répond pas.' : 'Erreur interne.';
    res.writeHead(code, { 'content-type': 'application/json', connection: 'close' }); res.end(J({ erreur: message, position: estPg ? Number(e.position) || null : null }));
  }
});
serveur.requestTimeout = 3600e3; // un gros fichier sur une petite connexion prend plus que les 5 minutes d'origine
serveur.listen(conf.port, () => console.log(`Console prête sur le port ${conf.port}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { serveur.close(); bassin.end().finally(() => process.exit(0)); });
