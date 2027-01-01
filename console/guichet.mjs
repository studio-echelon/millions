// Le guichet : une petite porte devant la base. Il regroupe les messages qui arrivent au même moment, les écrit en une fois,
// et ne répond « reçu » qu'une fois la base sûre de les avoir. Il enregistre aussi les paiements annoncés par Stripe.
import http from 'node:http'; import crypto from 'node:crypto'; import pg from 'pg';

const E = process.env; const n = (v, d) => (Number(v) > 0 ? Number(v) : d);
const PAQUET = 1000; const EN_VOL = 3; const FILE_MAX = n(E.MILLIONS_GUICHET_FILE, 50000); const POIDS_MAX = 48e6; const ATTENTE_MAX = 40000;
const PAR_SECONDE = n(E.MILLIONS_GUICHET_PAR_SECONDE, 20); const RAFALE = PAR_SECONDE * 5;
const STRIPE = { cle: E.STRIPE_CLE_SECRETE || '', secrets: (E.STRIPE_SECRET_WEBHOOK || '').split(',').map((x) => x.trim()).filter(Boolean), url: E.MILLIONS_STRIPE_URL || 'https://api.stripe.com', retour: E.MILLIONS_PAIEMENT_RETOUR || '',
  prix: new Map((E.MILLIONS_PAIEMENT_PRIX || '').split(',').map((x) => x.trim().split(':')).filter((x) => x[0])) }; // price_123:pro,price_456:equipe
const ACCES = { host: E.POSTGRES_HOST || 'db', port: Number(E.POSTGRES_PORT || 5432), user: E.MILLIONS_GUICHET_USER || 'authenticator', password: E.POSTGRES_PASSWORD, database: E.POSTGRES_DB || 'postgres', options: '-c role=service_role', application_name: 'millions-guichet', connectionTimeoutMillis: 3000, statement_timeout: 15000, query_timeout: 20000, keepAlive: true };
const bassin = new pg.Pool({ ...ACCES, max: EN_VOL + 2 }); // les messages
const caisse = new pg.Pool({ ...ACCES, max: 3, connectionTimeoutMillis: 10000 }); // les paiements à part : Stripe lent ne ralentit pas les messages
for (const b of [bassin, caisse]) { b.on('error', () => {}); b.on('connect', (c) => c.on('error', () => {})); } // sans cela, une coupure en pleine transaction arrêterait tout le programme
class Refus extends Error { constructor(code, message, plus = {}) { super(message); this.code = code; this.plus = plus; } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dort = (ms) => new Promise((r) => setTimeout(r, ms));
function cleNeuve() { const b = crypto.randomBytes(16); b.writeUIntBE(Date.now(), 0, 6); b[6] = (b[6] & 15) | 112; b[8] = (b[8] & 63) | 128; const h = b.toString('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; }

/* ---------- qui parle ---------- */
const cles = []; if (E.JWT_SECRET) cles.push({ alg: 'HS256', cle: Buffer.from(E.JWT_SECRET) });
try { for (const k of JSON.parse(E.JWT_JWKS || '{"keys":[]}').keys) { if (k.kty === 'EC' && k.crv === 'P-256') cles.push({ alg: 'ES256', kid: k.kid, cle: crypto.createPublicKey({ key: k, format: 'jwk' }) }); else if (k.kty === 'oct') cles.push({ alg: 'HS256', kid: k.kid, cle: Buffer.from(k.k, 'base64url') }); } } catch (e) { console.error('JWT_JWKS illisible :', e.message); }
if (!cles.length) { console.error('JWT_SECRET ou JWT_JWKS est obligatoire.'); process.exit(1); }
const connus = new Map();
function personne(req) {
  const jeton = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(req.headers.authorization || '')?.[1]; if (!jeton) throw new Refus(401, 'Connexion nécessaire');
  let c = connus.get(jeton);
  if (!c) {
    const [a, b, s] = jeton.split('.'); let tete; try { tete = JSON.parse(Buffer.from(a, 'base64url')); c = JSON.parse(Buffer.from(b, 'base64url')); } catch { throw new Refus(401, 'Jeton illisible'); }
    const sig = Buffer.from(s, 'base64url'); const corps = `${a}.${b}`;
    const bon = cles.some((k) => k.alg === tete.alg && (k.alg === 'HS256' ? (() => { const v = crypto.createHmac('sha256', k.cle).update(corps).digest(); return v.length === sig.length && crypto.timingSafeEqual(v, sig); })() : crypto.verify('sha256', Buffer.from(corps), { key: k.cle, dsaEncoding: 'ieee-p1363' }, sig)));
    if (!bon) throw new Refus(401, 'Jeton refusé'); if (connus.size > 20000) connus.clear(); connus.set(jeton, c);
  }
  const t = Date.now() / 1000; if (typeof c.exp !== 'number' || c.exp < t || (c.nbf && c.nbf > t + 30)) { connus.delete(jeton); throw new Refus(401, 'Jeton expiré'); }
  if (c.role !== 'authenticated' || !UUID.test(c.sub || '')) throw new Refus(403, 'Il faut un compte'); return c;
}
const seaux = new Map(); // chacun a droit à une rafale, puis à un rythme
function mesure(qui, combien) {
  const t = Date.now(); const s = seaux.get(qui) || { r: RAFALE, t }; s.r = Math.min(RAFALE, s.r + ((t - s.t) / 1000) * PAR_SECONDE); s.t = t; seaux.set(qui, s);
  if (s.r < combien) throw new Refus(429, 'Trop de messages, attendez un peu', { 'retry-after': Math.ceil((combien - s.r) / PAR_SECONDE) }); s.r -= combien;
}
setInterval(() => { const t = Date.now(); for (const [k, s] of seaux) if (t - s.t > 30000) seaux.delete(k); }, 15000).unref();

/* ---------- messages ---------- */
let file = []; let poids = 0; let enVol = 0; let panneJusqua = 0; let ferme = false; let ecrits = 0; let paquets = 0;
const passager = (e) => !e.code || /^(08|28|53|57|40)/.test(e.code) || /^E[A-Z]+$/.test(e.code) || ['25006', '55P03'].includes(e.code); // la base reviendra : on garde le message et on réessaie
const absorbe = async (l) => (await bassin.query({ name: 'absorber', text: 'select rang, id, refus from prive.absorber($1::uuid[], $2::uuid[], $3::uuid[], $4::text[])', values: [l.map((m) => m.cle), l.map((m) => m.conversation), l.map((m) => m.auteur), l.map((m) => m.texte)] })).rows;
const rend = (m, r) => { if (m.fini) return; m.fini = true; poids -= m.texte.length; m.ok(r); };
async function ecris(l) {
  let rows; try { rows = await absorbe(l); } catch (e) {
    if (passager(e)) { if (!panneJusqua) console.error('Base indisponible, messages gardés en attente :', e.message); panneJusqua = Date.now() + 400; file = l.filter((m) => !m.fini).concat(file); return; }
    if (['42P01', '42883', '3F000', '42501'].includes(e.code)) { for (const m of l) rend(m, { code: 501, message: 'Le modèle Messages privés n’est pas posé' }); return; }
    if (l.length === 1) { console.error('Message refusé par la base :', e.code); rend(l[0], { code: 400, message: 'Message refusé' }); return; }
    const k = l.length >> 1; await ecris(l.slice(0, k)); await ecris(l.slice(k)); return; // un seul message fautif ne bloque pas les autres
  }
  panneJusqua = 0; paquets++; const encore = [];
  for (const r of rows) { const m = l[r.rang - 1]; if (r.refus) rend(m, { code: 403, message: 'Vous n’êtes pas dans cette conversation' }); else if (r.id) { ecrits++; rend(m, { code: 201, id: Number(r.id), cle: m.cle }); } else encore.push(m); } // même clé en cours d'écriture ailleurs : on relit
  file = encore.concat(file);
}
function pousse() {
  const t = Date.now(); if (panneJusqua > t) { setTimeout(pousse, panneJusqua - t + 5); return; }
  const max = panneJusqua ? 1 : EN_VOL; // après une panne, un seul essai à la fois
  while (enVol < max && file.length) { const l = file.splice(0, PAQUET).filter((m) => !m.fini); if (!l.length) continue; enVol++; ecris(l).finally(() => { enVol--; pousse(); }); }
}
let prevu = false; const bientot = () => { if (!prevu) { prevu = true; setImmediate(() => { prevu = false; pousse(); }); } };
setInterval(() => { const t = Date.now(); for (const m of file) { if (t - m.t > ATTENTE_MAX) rend(m, { code: 503, message: 'La base ne répond pas. Renvoyez avec la même clé, il n’y aura pas de doublon', cle: m.cle }); else break; } file = file.filter((m) => !m.fini); }, 1000).unref();
async function messages(c, corps) {
  const lot = Array.isArray(corps); const l = lot ? corps : [corps]; if (!l.length || l.length > 100) throw new Refus(400, 'De 1 à 100 messages');
  for (const m of l) if (!m || typeof m !== 'object' || !UUID.test(m.conversation) || typeof m.texte !== 'string' || !m.texte.trim() || m.texte.length > 8000 || /\0/.test(m.texte) || (m.cle != null && !UUID.test(m.cle))) throw new Refus(400, 'Il faut conversation, texte (8 000 caractères au plus) et, si vous voulez, cle (un UUID)');
  if (ferme || file.length + l.length > FILE_MAX || poids > POIDS_MAX) throw new Refus(503, 'Trop de monde, réessayez', { 'retry-after': 2 }); mesure(c.sub, l.length);
  const r = await Promise.all(l.map((m) => new Promise((ok) => { poids += m.texte.length; file.push({ conversation: m.conversation, texte: m.texte, cle: (m.cle || cleNeuve()).toLowerCase(), auteur: c.sub, t: Date.now(), ok }); bientot(); })));
  if (lot) return [r.every((x) => x.code === 201) ? 201 : 207, r]; const { code, ...reste } = r[0]; return [code, reste];
}

/* ---------- paiements ---------- */
const ETAT = { trialing: 'essai', active: 'actif', past_due: 'impaye', unpaid: 'impaye', incomplete: 'impaye', paused: 'impaye', canceled: 'annule', incomplete_expired: 'annule' };
const ref = (x) => (typeof x === 'string' ? x : x?.id) || null; const date = (s) => new Date(s * 1000).toISOString();
async function stripe(chemin, corps, unique) {
  if (!STRIPE.cle) throw new Refus(501, 'Les paiements ne sont pas branchés');
  const r = await fetch(`${STRIPE.url}/v1/${chemin}`, { method: corps ? 'POST' : 'GET', headers: { authorization: `Bearer ${STRIPE.cle}`, ...(corps ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...(unique ? { 'idempotency-key': unique } : {}) }, body: corps && new URLSearchParams(corps), signal: AbortSignal.timeout(12000) });
  const d = await r.json().catch(() => ({})); if (!r.ok) { console.error('Stripe refuse :', r.status, d.error?.code || d.error?.type || ''); throw new Refus(502, 'Le service de paiement a refusé'); } return d;
}
function signatureBonne(brut, entete) {
  const p = String(entete || '').split(',').map((x) => x.split('=')); const t = p.find((x) => x[0] === 't')?.[1]; if (!/^\d+$/.test(t || '') || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const v = p.filter((x) => x[0] === 'v1' && /^[0-9a-f]{64}$/.test(x[1] || '')).map((x) => Buffer.from(x[1], 'hex'));
  return STRIPE.secrets.some((s) => { const a = crypto.createHmac('sha256', s).update(`${t}.`).update(brut).digest(); return v.some((b) => crypto.timingSafeEqual(a, b)); });
}
/** Range un événement. Rend faux si on ne sait pas encore à qui il appartient : il attend dans evenements_stripe. */
async function range(c, e) {
  const o = e.data.object; const client = o.object === 'customer' ? o.id : ref(o.customer);
  const dit = o.metadata?.compte || o.client_reference_id; let compte = UUID.test(dit || '') ? dit.toLowerCase() : null;
  if (compte && !(await c.query('select prive.compte_existe($1) la', [compte])).rows[0].la) compte = null;
  if (client && compte) await c.query('insert into public.clients_paiement(client, compte) values($1,$2) on conflict (client) do nothing', [client, compte]);
  if (client) compte = (await c.query('select compte from public.clients_paiement where client=$1', [client])).rows[0]?.compte || compte;
  const ligne = async (id, sens, montant, devise, statut) => { if (!compte) return false; await c.query(`insert into public.paiements as p (id, compte, sens, montant, devise, statut, evenement_le, essai) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict (id) do update set montant=excluded.montant, statut=excluded.statut, evenement_le=excluded.evenement_le where p.evenement_le <= excluded.evenement_le and not (p.statut='paye' and excluded.statut='echoue')`, [id, compte, sens, montant, devise, statut, date(e.created), !e.livemode]); return true; };
  switch (e.type) {
    case 'checkout.session.completed': case 'checkout.session.async_payment_succeeded':
      if (o.mode !== 'payment' || o.payment_status === 'unpaid') return !!compte; return ligne(o.id, 'recu', o.amount_total, o.currency, 'paye'); // un abonnement est compté par sa facture
    case 'checkout.session.async_payment_failed': return ligne(o.id, 'recu', o.amount_total, o.currency, 'echoue');
    case 'invoice.paid': return o.amount_paid > 0 ? ligne(o.id, 'recu', o.amount_paid, o.currency, 'paye') : true;
    case 'invoice.payment_failed': return ligne(o.id, 'recu', o.amount_due, o.currency, 'echoue');
    case 'charge.refunded': return ligne(`${o.id}:rendu`, 'rendu', -o.amount_refunded, o.currency, 'paye');
    case 'charge.dispute.funds_withdrawn': case 'charge.dispute.funds_reinstated': {
      const ch = ref(o.charge); if (!compte && STRIPE.cle && ch) { const cl = ref((await stripe(`charges/${encodeURIComponent(ch)}`)).customer); compte = cl && (await c.query('select compte from public.clients_paiement where client=$1', [cl])).rows[0]?.compte; }
      const rendu = e.type.endsWith('reinstated'); return ligne(rendu ? `${o.id}:retour` : o.id, 'litige', rendu ? o.amount : -o.amount, o.currency, 'paye'); }
    case 'customer.subscription.created': case 'customer.subscription.updated': case 'customer.subscription.deleted': case 'customer.subscription.paused': case 'customer.subscription.resumed': {
      if (!compte) return false; let s = o; let quand = e.created * 1000 + (e.type.endsWith('created') ? 0 : e.type.endsWith('deleted') ? 2 : 1);
      if (STRIPE.cle) { s = await stripe(`subscriptions/${encodeURIComponent(o.id)}`); quand = Date.now(); } // l'ordre d'arrivée n'est pas garanti : on demande l'état du moment
      const fin = Math.max(0, ...(s.items?.data || []).map((x) => x.current_period_end || 0), s.current_period_end || 0) || s.ended_at || e.created; const prix = s.items?.data?.[0]?.price?.id;
      await c.query('select public.noter_paiement($1,$2,$3,$4,$5,$6,$7)', [e.id, compte, STRIPE.prix.get(prix) || s.metadata?.formule || prix || 'inconnue', ETAT[s.status] || 'impaye', date(s.status === 'canceled' ? s.ended_at || fin : fin), o.id, new Date(quand).toISOString()]); return true; }
    default: return true;
  }
}
async function evenement(req, brut) {
  if (!STRIPE.secrets.length) throw new Refus(501, 'Les paiements ne sont pas branchés'); if (!signatureBonne(brut, req.headers['stripe-signature'])) throw new Refus(400, 'Signature refusée');
  return traite(JSON.parse(brut));
}
async function traite(e) {
  const o = e.data?.object; if (!e.id || !o) throw new Refus(400, 'Événement illisible'); const client = o.object === 'customer' ? o.id : ref(o.customer); const c = await caisse.connect();
  try {
    await c.query('begin'); await c.query('select pg_advisory_xact_lock(hashtextextended($1,7))', [client || e.id]); // un client à la fois, dans l'ordre
    const deja = (await c.query(`insert into public.evenements_stripe as v (id, type, client, contenu, cree_le) values($1,$2,$3,$4,$5) on conflict (id) do update set recu_le=v.recu_le returning traite_le`, [e.id, e.type, client, e, date(e.created)])).rows[0].traite_le;
    if (!deja) {
      if (await range(c, e)) await c.query('update public.evenements_stripe set traite_le=now() where id=$1', [e.id]);
      if (client) for (const v of (await c.query(`select id, contenu from public.evenements_stripe where client=$1 and traite_le is null and id<>$2 and exists(select from public.clients_paiement where client=$1) order by cree_le, id`, [client, e.id])).rows) if (await range(c, v.contenu)) await c.query('update public.evenements_stripe set traite_le=now() where id=$1', [v.id]); // on sait enfin à qui ils sont
    }
    await c.query('commit'); return [200, { recu: true }];
  } catch (x) { await c.query('rollback').catch(() => {}); if (x instanceof Refus) throw x; console.error('Paiement non rangé, Stripe le renverra :', x.code || '', x.message); throw new Refus(503, 'À renvoyer'); } finally { c.release(); }
}
// Rattrapage : après une panne ou une sauvegarde remise en place, on redemande à Stripe ce qui manque (il garde 30 jours).
const TYPES = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'invoice.paid', 'invoice.payment_failed', 'charge.refunded', 'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed'];
let remonte = false; // au premier rattrapage, les 30 jours entiers : un paiement arrivé entre-temps ne cache pas un trou plus ancien
async function rattrape() {
  const der = remonte && (await caisse.query('select extract(epoch from max(cree_le))::float8 t from public.evenements_stripe')).rows[0].t; const mois = Date.now() / 1000 - 30 * 86400; const depuis = Math.floor(Math.max(mois, der ? der - 3 * 86400 : 0)); const manque = []; let apres = '';
  for (;;) {
    const p = new URLSearchParams([['limit', '100'], ['created[gte]', String(depuis)], ...TYPES.map((t) => ['types[]', t]), ...(apres ? [['starting_after', apres]] : [])]); const l = await stripe(`events?${p}`); if (!l.data.length) break;
    const la = new Set((await caisse.query('select id from public.evenements_stripe where id = any($1)', [l.data.map((e) => e.id)])).rows.map((x) => x.id)); manque.push(...l.data.filter((e) => !la.has(e.id))); if (!l.has_more) break; apres = l.data.at(-1).id;
  }
  remonte = true; let faits = 0; for (const e of manque.reverse()) await traite(e).then(() => { faits++; }, () => {}); // un événement fautif n'arrête pas les autres
  if (manque.length) console.log(`${faits} événement(s) de paiement rattrapé(s) sur ${manque.length}`);
}
if (STRIPE.cle) { let court = false; const va = async () => { if (court) return; court = true; await rattrape().catch((e) => { if (e.code !== '42P01') console.error('Rattrapage des paiements remis à plus tard :', e.message); }); court = false; }; setTimeout(va, n(E.MILLIONS_RATTRAPAGE_MS, 20000)).unref(); setInterval(va, 3600e3).unref(); }
async function payer(c, d) {
  mesure(c.sub, 10); const prix = d?.prix; if (!STRIPE.prix.has(prix)) throw new Refus(400, 'Prix inconnu'); if (!/^https?:\/\//.test(STRIPE.retour)) throw new Refus(501, 'MILLIONS_PAIEMENT_RETOUR n’est pas réglé');
  const p = await stripe(`prices/${encodeURIComponent(prix)}`); const abo = p.type === 'recurring';
  if (abo && (await caisse.query("select 1 from public.abonnements where compte=$1 and statut in ('essai','actif','impaye') and fin_le>now()", [c.sub])).rowCount) throw new Refus(409, 'Vous avez déjà un abonnement');
  const client = (await caisse.query('select client from public.clients_paiement where compte=$1 order by depuis desc limit 1', [c.sub])).rows[0]?.client; const u = new URL(STRIPE.retour); const bon = new URL(u); bon.searchParams.set('paiement', 'fait'); const non = new URL(u); non.searchParams.set('paiement', 'annule');
  const s = await stripe('checkout/sessions', { mode: abo ? 'subscription' : 'payment', 'line_items[0][price]': prix, 'line_items[0][quantity]': '1', client_reference_id: c.sub, 'metadata[compte]': c.sub, [abo ? 'subscription_data[metadata][compte]' : 'payment_intent_data[metadata][compte]']: c.sub, success_url: String(bon), cancel_url: String(non), ...(client ? { customer: client } : { ...(c.email ? { customer_email: c.email } : {}), ...(abo ? {} : { customer_creation: 'always' }) }) }, `millions-${c.sub}-${prix}-${client || 0}-${Math.floor(Date.now() / 600000)}`); // deux clics, une seule page
  return [200, { url: s.url }];
}
async function gerer(c) {
  mesure(c.sub, 10); const client = (await caisse.query('select client from public.clients_paiement where compte=$1 order by depuis desc limit 1', [c.sub])).rows[0]?.client; if (!client) throw new Refus(404, 'Aucun paiement pour ce compte');
  return [200, { url: (await stripe('billing_portal/sessions', { customer: client, ...(STRIPE.retour ? { return_url: STRIPE.retour } : {}) })).url }];
}

/* ---------- porte ---------- */
let enMain = 0; // octets reçus et pas encore traités, toutes demandes confondues : au-delà, on refuse au lieu de manquer de mémoire
const parts = new Map(); const PART = 8e6; // et personne n'en prend plus qu'une part : des envois qui traînent ne ferment pas la porte aux autres
async function lis(req, max, qui) {
  const l = []; let t = 0; const ajoute = (k) => { const p = (parts.get(qui) || 0) + k; if (p > 0) parts.set(qui, p); else parts.delete(qui); return p; };
  try { for await (const x of req) { t += x.length; enMain += x.length; if (ajoute(x.length) > PART) throw new Refus(429, 'Trop d’envois en même temps', { 'retry-after': 5, connection: 'close' }); if (t > max) throw new Refus(413, 'Trop lourd'); if (enMain > 64e6) throw new Refus(503, 'Trop de monde, réessayez', { 'retry-after': 2, connection: 'close' }); l.push(x); } return Buffer.concat(l); } finally { enMain -= t; ajoute(-t); }
}
const vivante = () => Promise.race([bassin.query('select 1').then(() => true, () => false), dort(2000).then(() => false)]);
const ENTETES = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const serveur = http.createServer(async (req, res) => {
  const rep = (code, d, plus) => { if (!res.headersSent) { res.writeHead(code, { ...ENTETES, ...plus }); res.end(d === undefined ? '' : JSON.stringify(d)); } };
  try {
    const p = req.url.split('?')[0].replace(/^\/millions\/v1\//, '');
    if (req.method === 'OPTIONS') return rep(204, undefined, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info', 'access-control-max-age': '86400' });
    if (req.method === 'GET' && req.url === '/sante') return rep(200, { attente: file.length, ecrits, paquets, base: !panneJusqua && await vivante() });
    if (req.method !== 'POST') throw new Refus(404, 'Rien ici');
    const json = async (c, max) => { const b = await lis(req, max, c.sub); let d; try { d = JSON.parse(b); } catch { throw new Refus(400, 'JSON illisible'); } return [c, d]; }; let r;
    // On sait qui parle avant de lire ce qu'il envoie.
    if (p === 'messages') r = await messages(...await json(personne(req), 4e6)); else if (p === 'payer') r = await payer(...await json(personne(req), 4000)); else if (p === 'gerer') r = await gerer(personne(req));
    else if (p === 'stripe') r = await evenement(req, await lis(req, 1e6, 'stripe')); else throw new Refus(404, 'Rien ici');
    rep(...r);
  } catch (e) { if (!(e instanceof Refus)) console.error('Guichet :', e.code || '', e.message); rep(e instanceof Refus ? e.code : 503, { message: e instanceof Refus ? e.message : 'Réessayez' }, e instanceof Refus ? { ...e.plus, ...(e.code === 413 ? { connection: 'close' } : {}) } : {}); }
});
serveur.keepAliveTimeout = 65000; serveur.requestTimeout = 30000; // un envoi qui n'en finit pas est coupé
 serveur.listen({ port: Number(E.PORT || 4001), host: '0.0.0.0', backlog: 4096 }, () => console.log('Guichet ouvert'));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => { if (ferme) return; ferme = true; serveur.close(); const t = Date.now(); while ((file.length || enVol) && Date.now() - t < 9000) await dort(20); await dort(50); process.exit(0); }); // on finit d'écrire avant de partir
