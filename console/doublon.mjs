// Le doublon : vos sites restent sur Supabase, Millions suit et prouve qu'il a la même chose.
// À chaque passage, serveur/transfert.sh ne prend que les lignes changées, puis compare les deux côtés.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { decoupe } from './transfert.mjs';

const RYTHMES = [15, 60, 360, 1440];

export function creerDoublon({ dossier, secret, transfert, refuse }) {
  const F = path.join(dossier, '.doublon.json'); const cle = crypto.createHmac('sha256', secret).update('doublon').digest();
  let m = null; let enCours = false; let occupe = false;
  // L'adresse contient le mot de passe de Supabase : elle est chiffrée avec MILLIONS_SECRET, qui n'est pas dans ce dossier.
  const ferme = (o) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', cle, iv); const t = Buffer.concat([c.update(JSON.stringify(o)), c.final()]); return [iv, c.getAuthTag(), t].map((x) => x.toString('base64')).join('.'); };
  const ouvre = (s) => { const [iv, tag, t] = s.split('.').map((x) => Buffer.from(x, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', cle, iv); d.setAuthTag(tag); return JSON.parse(Buffer.concat([d.update(t), d.final()])); };
  const lire = async () => { if (!m) { let lu; try { lu = JSON.parse(await fsp.readFile(F, 'utf8')); } catch { lu = {}; } m ??= lu; m.historique ||= []; } return m; };
  const garder = async () => { await fsp.writeFile(`${F}.neuf`, JSON.stringify(m), { mode: 0o600 }); await fsp.rename(`${F}.neuf`, F); };

  async function passage(d, neuf) {
    if (occupe) refuse(409, 'Un passage est déjà en cours.');
    occupe = true; const debut = new Date().toISOString();
    try {
      await transfert.lancer(d, { suivi: m.effacer ? 'copie' : 'doublon', neuf, fini: async (e) => { enCours = false; await note(debut, e); } });
      enCours = true;
    } finally { occupe = false; }
  }
  async function note(debut, e) {
    if (!m.actif) return; // arrêté pendant le passage
    const f = e.fichiers || {}; const ok = e.etape === 'ok'; const pbF = f.etat === 'coupe' ? 'La copie des fichiers a été interrompue' : f.etat === 'rate' ? f.message : f.rates?.length ? `${f.ratesEnTout ?? f.rates.length} fichiers n'ont pas pu être copiés` : '';
    const tables = ok ? e.tables : m.dernier?.tables || [];
    m.dernier = { debut, fin: new Date().toISOString(), ok, message: ok ? pbF : e.message, recues: ok ? tables.reduce((a, t) => a + t.recues, 0) : 0, fichiers: f.copies || 0, fichiersOk: pbF ? false : f.etat === 'fini' ? true : null, tables, remarques: e.remarques || [] };
    if (ok) m.dernierBon = debut;
    m.prochain = Date.now() + (ok ? m.minutes : Math.min(m.minutes, 15)) * 60000;
    m.historique = [{ quand: debut, ok, recues: m.dernier.recues, fichiers: m.dernier.fichiers, message: m.dernier.message || undefined }, ...m.historique].slice(0, 48);
    await garder();
  }

  async function commencer(d) {
    await lire(); if (m.actif) refuse(409, 'Un doublon tourne déjà. Arrêtez-le d’abord.');
    const minutes = Number(d.minutes) || 60; if (!RYTHMES.includes(minutes)) refuse(400, 'Rythme inconnu.');
    const acces = { base: d.base, cle: d.cle || '', adresse: d.adresse || '' }; const avant = m;
    m = { actif: true, depuis: new Date().toISOString(), minutes, effacer: d.effacer === true, chez: decoupe(d.base)?.ref || decoupe(d.base)?.hote, acces: ferme(acces), historique: [], prochain: Date.now() + minutes * 60000 };
    try { await passage(acces, true); } catch (e) { m = avant; throw e; }
    await garder(); return { ok: true };
  }
  async function maintenant() {
    await lire(); if (!m.actif) refuse(409, 'Aucun doublon n’est réglé. Il se règle dans la console, page Transfert.');
    await passage(ouvre(m.acces)); return { ok: true };
  }
  async function arreter() {
    await lire(); m = { historique: m.historique, dernier: m.dernier, dernierBon: m.dernierBon, actif: false }; await garder(); return { ok: true };
  }
  /** Un transfert simple vient de partir : son bilan compte, plus celui du doublon d'avant. */
  async function oublier() { await lire(); if (!m.actif && m.dernierBon) { m = { historique: [], actif: false }; await garder(); } }
  async function resume() {
    await lire(); if (!m.actif) return { actif: false, dernierBon: m.dernierBon || null };
    const { acces, ...reste } = m; const t = m.dernier?.tables || [];
    return { ...reste, prochain: new Date(m.prochain).toISOString(), enCours, identique: !!m.dernier?.ok && m.dernier.fichiersOk !== false && t.every((x) => !x.absentes && !x.note && !x.plus), fichiers_suivis: m.dernier ? m.dernier.fichiersOk !== null : undefined, gardees: t.reduce((a, x) => a + x.plus, 0) };
  }
  async function battre() {
    await lire(); if (!m.actif || enCours || Date.now() < m.prochain) return;
    const debut = new Date().toISOString();
    try { await passage(ouvre(m.acces)); } catch (e) { if (e.code !== 409) await note(debut, { etape: 'erreur', message: e.message }); }
  }
  const demarrer = () => { setInterval(() => battre().catch((e) => console.error('Doublon :', e.message)), Number(process.env.MILLIONS_DOUBLON_MS) || 20000).unref(); };
  return { commencer, maintenant, arreter, oublier, resume, demarrer };
}
