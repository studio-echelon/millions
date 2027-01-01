// L'atelier : réglages, journaux, redémarrages et Edge Functions, sans ouvrir le serveur.
// La console n'a aucun accès à Docker. Elle pose une demande dans un dossier ; outils/ouvrier.sh la contrôle, l'exécute et répond.
import fsp from 'node:fs/promises'; import path from 'node:path'; import crypto from 'node:crypto';

const NOM = /^(_shared|[a-z][a-z0-9_-]{0,47})$/; const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const SERVICES = ['db', 'auth', 'rest', 'realtime', 'storage', 'imgproxy', 'functions', 'api-gw', 'supavisor', 'studio', 'meta', 'caddy', 'console', 'guichet', 'sauvegarde', 'continu'];

export function creerAtelier({ racine, liste, fonctions, sauvegardes, essayer, refuse }) {
  const D = path.join(racine, 'demandes'); const P = path.join(racine, 'reponses');
  async function reponse(id) {
    let t; try { t = await fsp.readFile(path.join(P, `${id}.reponse`), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { etat: 'attente' }; throw e; }
    const i = t.indexOf('\n'); return { etat: t.slice(0, i), texte: t.slice(i + 1).trimEnd() };
  }
  async function poser(...lignes) {
    if (lignes.some((l) => /[\r\n\0]/.test(l))) refuse(400, 'Une valeur tient sur une seule ligne.');
    const id = crypto.randomBytes(12).toString('hex'); const f = path.join(D, id);
    try { await fsp.writeFile(f, lignes.join('\n'), { mode: 0o600 }); await fsp.rename(f, `${f}.demande`); } catch (e) { if (['ENOENT', 'EACCES', 'EROFS'].includes(e.code)) refuse(409, 'Ce serveur n’est pas encore prêt pour ça. Mettez Millions à jour : sudo sh installer.sh'); throw e; }
    return id;
  }
  /** Attend la fin, ou rend la main après « secondes » avec ce qu'on sait. */
  async function demander(secondes, ...lignes) {
    const id = await poser(...lignes); let r; const fin = Date.now() + secondes * 1000;
    do { await pause(200); r = await reponse(id); } while ((r.etat === 'attente' || r.etat === 'encours') && Date.now() < fin);
    if (r.etat === 'attente') { await fsp.rm(path.join(D, `${id}.demande`), { force: true }); refuse(503, 'Le serveur n’a pas pris la demande. Sur le serveur : millions'); }
    if (r.etat === 'erreur') refuse(400, `${r.texte[0].toUpperCase()}${r.texte.slice(1)}.`.replace(/\.\.$/, '.'));
    return { id, ...r };
  }

  /* ---------- réglages ---------- */
  const connus = async () => (await fsp.readFile(liste, 'utf8')).split('\n').filter(Boolean).map((l) => { const [nom, genre, forme, groupe, titre, aide] = l.split('\t'); return { nom, genre, forme, groupe, titre, aide }; });
  async function reglages() {
    const { texte } = await demander(20, 'reglages'); const v = new Map(); const cles = [];
    for (const l of texte.split('\n')) { if (l.startsWith('secret:')) { cles.push(l.slice(7)); continue; } const i = l.indexOf('='); v.set(l.slice(0, i), l.slice(i + 1)); }
    return { reglages: (await connus()).map((r) => (r.genre === 'secret' ? { ...r, rempli: v.get(r.nom) === '1' } : { ...r, valeur: v.get(r.nom) ?? '' })), cles };
  }
  /** Contrôlé ici pour répondre vite, et une seconde fois par l'ouvrier, qui a le dernier mot. */
  async function changer(valeurs, { parClaude = false, secondes = 0 } = {}) {
    const l = new Map((await connus()).map((r) => [r.nom, r])); const e = Object.entries(valeurs || {}); if (!e.length) refuse(400, 'Rien à changer.');
    for (const [nom, v] of e) {
      const r = l.get(nom) || refuse(400, `Réglage inconnu : ${String(nom).slice(0, 60)}`);
      if (parClaude && r.genre === 'secret') refuse(403, `${r.titre} est un secret : il ne passe pas par la discussion. La personne le met elle-même dans la console, page Réglages.`);
      if (parClaude && r.genre === 'reserve') refuse(403, 'Seule la personne peut changer ce que Claude a le droit de faire, dans la console, page Réglages.');
      if (!new RegExp(`^(?:${r.forme})$`).test(String(v))) refuse(400, `${r.titre} : cette valeur n’est pas acceptée.${r.aide ? ` ${r.aide}.` : ''}`);
    }
    const lignes = ['regler', ...e.flatMap(([nom, v]) => [nom, String(v)])];
    return secondes ? demander(secondes, ...lignes) : { id: await poser(...lignes), etat: 'attente' };
  }

  /* ---------- journaux et services ---------- */
  const service = (s) => (SERVICES.includes(s) ? s : refuse(400, `Service inconnu. Choisissez parmi : ${SERVICES.join(', ')}`));
  const journaux = async (s) => ({ service: service(s), lignes: (await demander(30, 'journaux', service(s))).texte });
  const redemarrer = async (s, secondes) => (['console', 'caddy'].includes(service(s)) ? { id: await poser('redemarrer', s), etat: 'encours', texte: `${s} redémarre, la liaison se coupe quelques secondes` } : demander(secondes ?? 100, 'redemarrer', s));
  /* ---------- la base et les projets ---------- */
  const suivi = async (secondes, ...l) => (secondes ? demander(secondes, ...l) : { id: await poser(...l), etat: 'attente' });
  const revenir = (quand, secondes) => suivi(secondes, 'revenir', String(quand)); const projets = () => demander(40, 'projets'); const projet = (secondes, ...l) => suivi(secondes, 'projet', ...l);
  const secret = (nom, valeur) => (/^[A-Z][A-Z0-9_]{1,60}$/.test(nom) ? demander(100, ...(valeur === null ? ['oublier', nom] : ['secret', nom, String(valeur)])) : refuse(400, 'Le nom est en majuscules : MA_CLE'));

  /* ---------- Edge Functions ---------- */
  const bon = (n) => (NOM.test(n) && n !== 'main' ? n : refuse(400, 'Le nom d’une fonction est en minuscules, sans espace : envoyer-recu'));
  async function fichiersDe(dossier, base = '') {
    const l = []; for (const e of await fsp.readdir(path.join(dossier, base), { withFileTypes: true })) { const c = base ? `${base}/${e.name}` : e.name; if (e.isDirectory()) l.push(...await fichiersDe(dossier, c)); else if (e.isFile()) l.push(c); } return l;
  }
  async function listeFonctions() {
    let l; try { l = await fsp.readdir(fonctions, { withFileTypes: true }); } catch { return []; }
    return Promise.all(l.filter((e) => e.isDirectory() && e.name !== 'main' && NOM.test(e.name)).map(async (e) => ({ nom: e.name, fichiers: await fichiersDe(path.join(fonctions, e.name)), modifiee: (await fsp.stat(path.join(fonctions, e.name))).mtime })));
  }
  async function lireFonction(nom) {
    const d = path.join(fonctions, bon(nom)); let l; try { l = await fichiersDe(d); } catch { refuse(404, 'Cette fonction n’existe pas.'); }
    let reste = 200000; const fichiers = []; for (const c of l.slice(0, 50)) { const t = await fsp.readFile(path.join(d, c), 'utf8'); fichiers.push({ chemin: c, contenu: t.slice(0, reste) }); reste -= Math.min(reste, t.length); } return { nom, fichiers };
  }
  const garderAncienne = async (nom) => { const o = path.join(fonctions, nom); try { await fsp.access(o); } catch { return null; } const ou = `fonctions/${nom}-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}`; await fsp.cp(o, path.join(sauvegardes, ou), { recursive: true }); return ou; };
  const droits = (e) => (['EACCES', 'EPERM'].includes(e.code) ? refuse(409, 'Cette fonction a été posée à la main par root. Sur le serveur : millions appliquer') : Promise.reject(e));
  async function poserFonction({ nom, fichiers } = {}) {
    bon(nom); const d = path.join(fonctions, nom); let total = 0;
    if (!Array.isArray(fichiers) || !fichiers.length || fichiers.length > 100) refuse(400, 'Il faut entre 1 et 100 fichiers.');
    for (const f of fichiers) { total += String(f.contenu).length; if (!/^[\w.-]+(\/[\w.-]+){0,6}$/.test(f.chemin) || f.chemin.split('/').some((x) => /^\.+$/.test(x))) refuse(400, `Chemin refusé : ${String(f.chemin).slice(0, 80)}`); }
    if (fichiers.some((f) => String(f.contenu).includes('[clé masquée]'))) refuse(400, 'Ce code contient « [clé masquée] » : la clé écrite dans l’ancien code serait perdue. La personne la met dans la console, page Réglages, et le code la lit avec Deno.env.get.');
    if (total > 2e6) refuse(413, 'Deux mégaoctets au plus.'); if (nom !== '_shared' && !fichiers.some((f) => f.chemin === 'index.ts')) refuse(400, 'Il manque index.ts, le fichier de départ.');
    const neuf = `${d}.neuf`; let ancienne;
    try {
      await fsp.rm(neuf, { recursive: true, force: true });
      for (const f of fichiers) { const c = path.join(neuf, f.chemin); await fsp.mkdir(path.dirname(c), { recursive: true }); await fsp.writeFile(c, String(f.contenu)); }
      ancienne = await garderAncienne(nom); await fsp.rm(d, { recursive: true, force: true }); await fsp.rename(neuf, d);
    } catch (e) { await fsp.rm(neuf, { recursive: true, force: true }).catch(() => {}); return droits(e); }
    const r = await demander(100, 'redemarrer', 'functions'); const etat = nom === '_shared' ? null : await essayer(nom);
    return { ok: !etat?.erreur, nom, ...(ancienne && { version_precedente: `sauvegardes/${ancienne}` }), ...(etat?.erreur ? { ne_demarre_pas: etat.erreur, journaux: (await journaux('functions')).lignes.split('\n').slice(-25).join('\n') } : { adresse: etat?.adresse }), service: r.texte };
  }
  async function retirerFonction(nom) {
    const ancienne = await garderAncienne(bon(nom)) || refuse(404, 'Cette fonction n’existe pas.'); try { await fsp.rm(path.join(fonctions, nom), { recursive: true }); } catch (e) { return droits(e); }
    await demander(100, 'redemarrer', 'functions'); return { ok: true, gardee_dans: `sauvegardes/${ancienne}` };
  }
  return { SERVICES, reponse: (id) => (/^[a-f0-9]{24}$/.test(id) ? reponse(id) : refuse(400, 'Demande inconnue.')), reglages, changer, journaux, redemarrer, revenir, projets, projet, secret, listeFonctions, lireFonction, poserFonction, retirerFonction };
}
