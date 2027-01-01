// L'horloge du doublon, sans base : il repart seul, survit à un redémarrage, et prévient quand il prend du retard.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.MILLIONS_DOUBLON_MS = '30';
const { creerDoublon } = await import('../console/doublon.mjs'); const { creerVeille } = await import('../console/veille.mjs');
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'millions-doublon-')); const F = path.join(dossier, '.doublon.json'); const base = 'postgresql://postgres:tres-secret@db.abcdefghijklmnopqrst.supabase.co:5432/postgres';
const refuse = (code, m) => { throw Object.assign(new Error(m), { code }); }; const attends = (ms) => new Promise((r) => setTimeout(r, ms));
const faux = (tables = []) => { const t = { vus: [], panne: false, async lancer(d, o) { if (t.panne) refuse(400, 'Supabase est injoignable'); t.vus.push({ d, o }); setTimeout(() => o.fini({ etape: 'ok', tables, fichiers: { copies: 0 } }), 5); } }; return t; };
/** Une machine chargée prend du retard : on attend l'état voulu, pas une durée. */
const quand = async (f) => { for (let i = 0; i < 200; i++) { const x = await f(); if (x) return x; await attends(25); } return f(); };
const vieillir = () => { const m = JSON.parse(fs.readFileSync(F, 'utf8')); m.prochain = 1; fs.writeFileSync(F, JSON.stringify(m)); };

test('repart seul à l’heure dite, même après un redémarrage', async () => {
  const a = faux(); const d = creerDoublon({ dossier, secret: 's', transfert: a, refuse }); await d.commencer({ base, minutes: 15 }); await quand(async () => (await d.resume()).historique?.length === 1); assert.equal(a.vus[0].o.neuf, true); assert.ok(!fs.readFileSync(F, 'utf8').includes('tres-secret'));
  d.demarrer(); await attends(120); assert.equal(a.vus.length, 1, 'pas avant l’heure');
  vieillir(); const b = faux(); const e = creerDoublon({ dossier, secret: 's', transfert: b, refuse }); e.demarrer(); await quand(async () => (await e.resume()).historique.length === 2); await attends(120); assert.equal(b.vus.length, 1, 'une seule fois'); assert.equal(b.vus[0].d.base, base); assert.ok(!b.vus[0].o.neuf); const r = await e.resume(); assert.equal(r.historique.length, 2); assert.equal(r.acces, undefined); assert.ok(new Date(r.prochain) - Date.now() > 14 * 60000);
});
test('Supabase injoignable : noté, réessayé, jamais planté', async () => {
  vieillir(); const c = faux(); c.panne = true; const f = creerDoublon({ dossier, secret: 's', transfert: c, refuse }); f.demarrer(); await quand(async () => !(await f.resume()).dernier.ok); const r = await f.resume(); assert.equal(r.dernier.ok, false); assert.match(r.dernier.message, /injoignable/); assert.ok(r.actif); assert.ok(r.dernierBon);
  vieillir(); const n = r.historique.length; const g = creerDoublon({ dossier, secret: 'autre', transfert: faux(), refuse }); g.demarrer(); await quand(async () => (await g.resume()).historique.length > n); assert.equal((await g.resume()).dernier.ok, false, 'secret changé : une erreur, pas un arrêt du programme');
});
test('la veille prévient d’un retard et d’un écart', async () => {
  const etat = (doublon) => async () => ({ services: [], base: null, disque: null, memoire: { utilise: 1, total: 10 }, processeur: { part: 0, coeurs: 4 }, sauvegarde: { date: new Date() }, comptes: 0, doublon });
  const titres = async (d) => (await creerVeille({ dossier: fs.mkdtempSync(path.join(os.tmpdir(), 'millions-v-')), etat: etat(d), bassin: {}, nom: 'x', heures: 1 }).bilan()).problemes.map((p) => p.cle);
  const now = new Date().toISOString(); const vieux = new Date(Date.now() - 4 * 3600e3).toISOString(); const d = { actif: true, minutes: 60, depuis: vieux, dernierBon: now, dernier: { ok: true, tables: [] } };
  assert.ok(!(await titres(d)).some((c) => c.startsWith('doublon'))); assert.ok((await titres({ ...d, dernierBon: vieux })).includes('doublon')); assert.ok((await titres({ ...d, dernier: { ok: true, tables: [{ nom: 'a', absentes: 2 }] } })).includes('doublon-ecart')); assert.ok(!(await titres({ actif: false })).includes('doublon'));
});
