// L'équipe : qui ouvre la console, et jusqu'où. Le propriétaire entre avec le mot de passe du serveur, chaque autre personne avec le sien.
// Rien de lisible n'est gardé : mots de passe et liens d'invitation ne laissent que leur empreinte.
import crypto from 'node:crypto'; import fsp from 'node:fs/promises'; import path from 'node:path'; import { promisify } from 'node:util';
import { gardien } from './fichier.mjs';

const scrypt = promisify(crypto.scrypt); const J = 86400e3;
export const RANG = { lecteur: 1, editeur: 2, administrateur: 3, proprietaire: 4 };
const empreinte = (t) => crypto.createHash('sha256').update(t).digest('base64url');
const hacher = (mdp, sel) => scrypt(mdp.normalize('NFKC'), sel, 32, { N: 16384, r: 8, p: 1 });
const plat = (n) => String(n || '').normalize('NFKC').trim().replace(/\s+/g, ' ');

export function creerEquipe({ dossier, patron = '', refuse }) {
  const F = path.join(dossier, '.equipe.json'); let m = null;
  const garder = gardien(F, () => m);
  async function lire() {
    if (m) return m;
    // Un fichier illisible ne doit pas ouvrir la porte, ni faire disparaître l'équipe sans rien dire.
    try { m = JSON.parse(await fsp.readFile(F, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error('Équipe illisible, seul le propriétaire peut entrer :', e.message); m = {}; }
    m.membres ||= []; m.invitations ||= []; m.journal ||= []; m.accords ||= []; return m;
  }
  const qui = (x) => ({ id: x.id, nom: x.nom, role: x.role });
  const PATRON = { id: '', nom: 'Propriétaire', role: 'proprietaire' };
  const nomLibre = (nom) => { const n = plat(nom); if (!/^[\p{L}\p{N}][\p{L}\p{N} ._'’@+-]{1,59}$/u.test(n)) refuse(400, 'Le nom fait entre 2 et 60 caractères.'); if (/^propri[ée]taire$/i.test(n) || m.membres.some((x) => x.nom.toLowerCase() === n.toLowerCase())) refuse(409, 'Ce nom est déjà pris.'); return n; };
  const bonRole = (r) => (RANG[r] && r !== 'proprietaire' ? r : refuse(400, 'Rôle inconnu.'));

  /** Le même travail que la personne existe ou non : le temps de réponse ne dit pas qui fait partie de l'équipe. */
  async function entrer(nom, mdp) {
    await lire(); const x = m.membres.find((y) => y.nom.toLowerCase() === plat(nom).toLowerCase());
    const h = await hacher(String(mdp).slice(0, 200), Buffer.from(x?.sel || 'AAAAAAAAAAAAAAAAAAAAAA', 'base64url'));
    if (!x || !crypto.timingSafeEqual(h, Buffer.from(x.empreinte, 'base64url'))) return null;
    x.vu = new Date().toISOString(); await garder().catch(() => {}); return { ...qui(x), v: x.v };
  }
  /** La personne derrière une session. Retirée, ou mot de passe changé : sa session ne vaut plus rien, tout de suite. */
  async function membre(id, v) { await lire(); if (!id) return PATRON; const x = m.membres.find((y) => y.id === id); return x && x.v === v ? qui(x) : null; }
  /** Change avec le mot de passe : ce qui a été accordé avec l'ancien s'arrête là. */
  const version = async (id) => { await lire(); return id ? m.membres.find((y) => y.id === id)?.v ?? null : patron; };
  const actuel = async (id) => { await lire(); if (!id) return PATRON; const x = m.membres.find((y) => y.id === id); return x ? qui(x) : null; };

  async function inviter({ nom, role } = {}) {
    await lire(); const n = nomLibre(nom); bonRole(role); const maintenant = Date.now();
    m.invitations = m.invitations.filter((i) => i.jusque > maintenant && i.nom.toLowerCase() !== n.toLowerCase()); if (m.invitations.length >= 50 || m.membres.length >= 200) refuse(409, 'Trop d’invitations en attente.');
    const jeton = crypto.randomBytes(32).toString('base64url'); m.invitations.push({ id: crypto.randomBytes(9).toString('base64url'), nom: n, role, empreinte: empreinte(jeton), jusque: maintenant + 3 * J }); await garder(); return { jeton, nom: n };
  }
  const trouve = async (jeton) => { await lire(); const e = empreinte(String(jeton || '')); return m.invitations.find((i) => i.empreinte === e && i.jusque > Date.now()) || refuse(404, 'Ce lien ne marche plus. Demandez-en un autre.'); };
  const voir = async (jeton) => { const i = await trouve(jeton); return { nom: i.nom, role: i.role }; };
  async function accepter({ jeton, motDePasse } = {}) {
    const i = await trouve(jeton); if (String(motDePasse || '').length < 12) refuse(400, 'Le mot de passe fait au moins 12 caractères.');
    const nom = nomLibre(i.nom); m.invitations = m.invitations.filter((x) => x !== i); // avant toute attente : un lien ne sert qu'une fois
    const sel = crypto.randomBytes(16); const h = await hacher(String(motDePasse).slice(0, 200), sel); const quand = new Date().toISOString();
    const x = { id: crypto.randomBytes(9).toString('base64url'), nom, role: i.role, sel: sel.toString('base64url'), empreinte: h.toString('base64url'), v: 1, cree: quand, vu: quand };
    m.membres.push(x); noter(x.nom, 'a rejoint l’équipe'); await garder(); return { ...qui(x), v: 1 };
  }
  async function changerRole(id, role) { await lire(); const x = m.membres.find((y) => y.id === id) || refuse(404, 'Personne inconnue.'); x.role = bonRole(role); await garder(); return { nom: x.nom }; }
  async function retirer(id) {
    await lire(); const parti = [...m.membres, ...m.invitations].find((x) => x.id === id) || refuse(404, 'Personne inconnue.'); m.membres = m.membres.filter((x) => x.id !== id); m.invitations = m.invitations.filter((x) => x.id !== id); m.accords = m.accords.filter((a) => a.membre !== id);
    await garder(); return { nom: parti.nom };
  }
  async function changerMotDePasse(id, { ancien, nouveau } = {}) {
    await lire(); const x = m.membres.find((y) => y.id === id) || refuse(400, 'Le mot de passe du propriétaire se change sur le serveur : millions regler MILLIONS_MOT_DE_PASSE');
    if (!await entrer(x.nom, ancien)) refuse(403, 'L’ancien mot de passe n’est pas le bon.'); if (String(nouveau || '').length < 12) refuse(400, 'Le mot de passe fait au moins 12 caractères.');
    const sel = crypto.randomBytes(16); x.empreinte = (await hacher(String(nouveau).slice(0, 200), sel)).toString('base64url'); x.sel = sel.toString('base64url'); x.v++; m.accords = m.accords.filter((a) => a.membre !== x.id); await garder(); return { ...qui(x), v: x.v };
  }
  /** Le carnet : qui a fait quoi, les 500 derniers gestes. */
  let attente = null;
  function noter(nom, quoi) { if (!m) return; m.journal.unshift({ quand: new Date().toISOString(), qui: nom, quoi: String(quoi).replace(/\s+/g, ' ').slice(0, 220) }); m.journal = m.journal.slice(0, 500); attente ||= setTimeout(() => { attente = null; garder().catch((e) => console.error('Carnet non enregistré :', e.message)); }, 300); }
  const liste = async () => { await lire(); return { membres: m.membres.map((x) => ({ ...qui(x), cree: x.cree, vu: x.vu })), invitations: m.invitations.filter((i) => i.jusque > Date.now()).map(({ id, nom, role, jusque }) => ({ id, nom, role, jusque })), journal: m.journal.slice(0, 100) }; };
  return { lire, existe: async () => (await lire()).membres.length > 0, entrer, membre, version, actuel, inviter, voir, accepter, changerRole, retirer, changerMotDePasse, noter, liste, accords: async () => (await lire()).accords, remplacer: async (l) => { await lire(); m.accords = l; await garder(); } };
}
