// Brancher claude.ai, ou une autre application, sans copier de jeton : elle demande, la personne dit oui ici, avec son propre accès.
// OAuth 2.1, comme le prévoit MCP : clé à usage unique (PKCE), accès d'une heure, renouvelé tant que la personne ne le retire pas.
import crypto from 'node:crypto';
import { RANG } from './equipe.mjs';

const H = 3600e3; const J = 24 * H;
const empreinte = (t) => crypto.createHash('sha256').update(t).digest('base64url');
const hasard = () => crypto.randomBytes(32).toString('base64url');
/** Où un accès peut repartir : ces pages-là, et pas tout le site. Une page inconnue qui demanderait l'accord se ferait remettre la base. vscode.dev n'y est pas, il renvoie plus loin. */
const MAISONS = { 'claude.ai': ['Claude', '/api/mcp/'], 'claude.com': ['Claude', '/api/mcp/'], 'chatgpt.com': ['ChatGPT', '/connector'] };
function retour(u) {
  if (typeof u !== 'string' || u.length > 300 || !URL.canParse(u)) return null; const x = new URL(u); if (x.hash || x.username || x.password) return null;
  const [nom, debut] = (Object.hasOwn(MAISONS, x.hostname) && MAISONS[x.hostname]) || []; if (x.protocol === 'https:' && !x.port && nom) return x.pathname.startsWith(debut) ? nom : null;
  return x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname) ? 'Une application de cet ordinateur' : null;
}
/** Une application de l'ordinateur change de port à chaque fois : on compare le reste. */
const pareil = (a, b) => { if (a === b) return true; const [x, y] = [new URL(a), new URL(b)]; return x.protocol === 'http:' && y.protocol === 'http:' && x.hostname === y.hostname && x.pathname === y.pathname && x.search === y.search; };

export function creerOauth({ adresse, secret, equipe, refuse }) {
  const codes = new Map(); const recents = new Map(); const sceau = (t) => crypto.createHmac('sha256', secret).update(`oauth ${t}`).digest('base64url');
  const juste = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());
  const ressource = `${adresse}/mcp`;
  const rate = (erreur, texte, code = 400) => Object.assign(new Error(texte), { oauth: erreur, code });

  const fiche = { resource: ressource, authorization_servers: [adresse], bearer_methods_supported: ['header'], scopes_supported: ['lire', 'tout'], resource_name: 'Millions' };
  const serveur = { issuer: adresse, authorization_endpoint: `${adresse}/autoriser`, token_endpoint: `${adresse}/oauth/jeton`, registration_endpoint: `${adresse}/oauth/application`, revocation_endpoint: `${adresse}/oauth/retirer`, response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'], scopes_supported: ['lire', 'tout'], authorization_response_iss_parameter_supported: true };

  /** Une application se présente. Rien n'est gardé : son identifiant porte lui-même ce qu'elle a dit, signé. Mille inscriptions ne remplissent rien. */
  function inscrire(d) {
    // VS Code en annonce plusieurs, sur cet ordinateur et ailleurs : on ne garde que les adresses permises, la demande devra revenir par l'une d'elles.
    const l = (Array.isArray(d.redirect_uris) ? d.redirect_uris : []).slice(0, 10).filter(retour).slice(0, 5); if (!l.length) throw rate('invalid_redirect_uri', 'Cette application n’est pas connue de Millions.');
    const nom = String(d.client_name || '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 60); const t = Buffer.from(JSON.stringify([nom, l])).toString('base64url'); const id = `${t}.${sceau(t)}`;
    return { client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: nom, redirect_uris: l, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
  }
  function application(id) { const [t, s] = String(id || '').split('.'); if (!s || !juste(s, sceau(t))) return null; const [nom, retours] = JSON.parse(Buffer.from(t, 'base64url')); return { nom, retours }; }
  /** Contrôle la demande. Rien ne repart vers une adresse qui n'a pas été vérifiée. */
  function demande(d) {
    const a = application(d.client_id) || refuse(400, 'Cette application n’est pas connue ici. Retirez la connexion chez elle, puis recommencez.');
    if (!retour(d.redirect_uri) || !a.retours.some((x) => pareil(x, d.redirect_uri))) refuse(400, 'L’adresse de retour n’est pas celle annoncée par l’application. Rien n’a été accordé.');
    if (d.response_type !== 'code' || d.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(d.code_challenge || '')) refuse(400, 'Cette application ne demande pas son accès de la bonne façon. Rien n’a été accordé.');
    if (d.resource && String(d.resource).replace(/\/$/, '') !== ressource && String(d.resource).replace(/\/$/, '') !== adresse) refuse(400, 'Cette demande vise un autre serveur. Rien n’a été accordé.'); return { ...a, maison: retour(d.redirect_uri) };
  }
  const peutTout = (role) => RANG[role] >= RANG.administrateur;
  const presenter = (d, moi) => { const a = demande(d); return { maison: a.maison, nom: a.nom, vers: new URL(d.redirect_uri).host, peutTout: peutTout(moi.role) }; };
  function accorder(d, moi, { oui, tout }) {
    demande(d); const u = new URL(d.redirect_uri); if (d.state != null) u.searchParams.set('state', String(d.state).slice(0, 2000)); u.searchParams.set('iss', adresse);
    if (!oui) { u.searchParams.set('error', 'access_denied'); return { vers: u.href }; }
    // Dix accords par heure suffisent à n'importe qui. Plus, ce serait noyer le carnet et pousser les autres dehors.
    const heure = Date.now() - H; const faits = (recents.get(moi.id) || []).filter((t) => t > heure); if (faits.length >= 10) refuse(429, 'Trop de connexions en une heure. Réessayez plus tard.'); recents.set(moi.id, [...faits, Date.now()]);
    const code = hasard(); for (const [k, c] of codes) if (c.jusque < Date.now()) codes.delete(k); if (codes.size > 500) refuse(429, 'Trop de demandes. Réessayez dans une minute.');
    codes.set(empreinte(code), { jusque: Date.now() + 60000, client: d.client_id, retour: d.redirect_uri, defi: d.code_challenge, membre: moi.id, tout: tout === true && peutTout(moi.role) }); u.searchParams.set('code', code); return { vers: u.href };
  }

  const acces = (a) => { const t = `${Date.now() + H}.${a.id}.${crypto.randomBytes(9).toString('base64url')}`; return `mo_${t}.${sceau(t)}`; };
  /** Le renouvellement porte l'accord et son tour : un ancien qui revient, même dix tours plus tard, se reconnaît. */
  const suite = (a) => { const t = `${a.id}.${a.tour}`; return `mr_${t}.${sceau(`suite ${t}`)}`; };
  const lisSuite = (t) => { const [, x, id, tour, c] = /^mr_(([\w-]+)\.(\d+))\.([\w-]+)$/.exec(String(t || '')) || []; return c && juste(c, sceau(`suite ${x}`)) ? { id, tour: Number(tour) } : null; };
  const rends = (a) => ({ access_token: acces(a), token_type: 'Bearer', expires_in: 3600, refresh_token: suite(a), scope: a.tout ? 'tout' : 'lire' });
  /** La personne de cet accord, si elle est toujours là et n'a pas changé de mot de passe depuis. */
  const valable = async (a) => (a.v === await equipe.version(a.membre) ? equipe.actuel(a.membre) : null);
  async function jeton(d) {
    if (d.grant_type === 'authorization_code') {
      const k = empreinte(String(d.code || '')); const c = codes.get(k); codes.delete(k); // un seul essai, bon ou mauvais
      if (!c || c.jusque < Date.now() || c.client !== d.client_id || c.retour !== d.redirect_uri || !/^[A-Za-z0-9._~-]{43,128}$/.test(d.code_verifier || '') || !juste(empreinte(d.code_verifier), c.defi)) throw rate('invalid_grant', 'Code refusé.');
      const app = application(d.client_id); const quand = new Date().toISOString();
      const a = { id: crypto.randomBytes(9).toString('base64url'), membre: c.membre, maison: retour(c.retour), nom: app.nom, client: empreinte(d.client_id), tout: c.tout, tour: 1, v: await equipe.version(c.membre), cree: quand, vu: quand, jusque: Date.now() + 90 * J };
      // Vingt accords par personne : ceux des autres ne sont jamais poussés dehors.
      const l = (await equipe.accords()).filter((x) => x.jusque > Date.now()); const siens = l.filter((x) => x.membre === a.membre).slice(-19); await equipe.remplacer([...l.filter((x) => x.membre !== a.membre || siens.includes(x)), a]); return rends(a);
    }
    if (d.grant_type !== 'refresh_token') throw rate('unsupported_grant_type', 'Demande inconnue.');
    const x = lisSuite(d.refresh_token); const l = await equipe.accords(); const a = x && l.find((y) => y.id === x.id && y.jusque > Date.now() && y.client === empreinte(String(d.client_id || '')));
    if (!a || !await valable(a)) throw rate('invalid_grant', 'Cet accès a été retiré.');
    // Un tour déjà servi qui revient : quelqu'un d'autre l'a. L'accès entier est coupé. Dans la minute, c'est une réponse perdue en route, et elle est redonnée.
    const redit = x.tour === a.tour - 1 && Date.now() - a.change < 60000; if (x.tour < a.tour && !redit) { await equipe.remplacer(l.filter((y) => y !== a)); throw rate('invalid_grant', 'Cet accès a été retiré.'); }
    // Plus loin que nous : l'équipe vient d'une copie un peu plus vieille (serveur refait). On repart de là.
    if (!redit) { a.tour = x.tour + 1; a.change = Date.now(); } a.vu = new Date().toISOString(); a.jusque = Date.now() + 90 * J; await equipe.remplacer(l); return rends(a);
  }
  /** Le porteur d'un accès, avec les droits qu'il a aujourd'hui, pas ceux du jour de l'accord. */
  async function porteur(t) {
    const x = /^mo_((\d+)\.([\w-]+)\.[\w-]+)\.([\w-]+)$/.exec(t || ''); if (!x || !juste(x[4], sceau(x[1])) || Number(x[2]) < Date.now()) return null;
    const a = (await equipe.accords()).find((y) => y.id === x[3]); const moi = a && await valable(a); return moi ? { ...moi, par: a.maison, tout: a.tout && peutTout(moi.role) } : null;
  }
  async function retirer(quel) { const l = await equipe.accords(); const r = l.filter((x) => !quel(x)); if (r.length === l.length) return false; await equipe.remplacer(r); return true; }
  const liste = async (moi) => Promise.all((await equipe.accords()).filter((a) => a.jusque > Date.now() && (a.membre === moi.id || moi.role === 'proprietaire')).map(async (a) => ({ id: a.id, maison: a.maison, nom: a.nom, tout: a.tout, cree: a.cree, vu: a.vu, qui: (await equipe.actuel(a.membre))?.nom ?? null })));
  return { fiche, serveur, ressource, inscrire, presenter, accorder, jeton, porteur, liste, retirerAccord: (id, moi) => retirer((a) => a.id === id && (a.membre === moi.id || moi.role === 'proprietaire')), revoquer: async (t) => { const x = /^mo_(\d+\.([\w-]+)\.[\w-]+)\.([\w-]+)$/.exec(String(t || '')); const id = lisSuite(t)?.id ?? (x && juste(x[3], sceau(x[1])) ? x[2] : null); return id ? retirer((a) => a.id === id) : false; } };
}
