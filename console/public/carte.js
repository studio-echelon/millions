// La carte des tables : chaque table est un bloc, chaque lien un trait. On glisse pour se déplacer, on zoome avec la molette ou les boutons.
import { h } from './outils.js';
import { ic } from './icones.js';

const N = 'http://www.w3.org/2000/svg'; const L = 248; const HAUT = 44; const RANG = 28; const MAX = 12; const cle = (s, n) => `${s}.${n}`;

/** Range les tables : celles qui ne dépendent de personne à gauche, puis celles qui les citent. */
export function range(tables) {
  const par = new Map(tables.map((t) => [cle(t.schema, t.nom), t])); const niveau = new Map();
  const liens = tables.flatMap((t) => t.colonnes.filter((c) => c.vers && par.has(cle(c.vers.schema, c.vers.nom))).map((c) => ({ de: cle(t.schema, t.nom), par: c.nom, a: cle(c.vers.schema, c.vers.nom), sur: c.vers.colonne })));
  const mesure = (k, vus = new Set()) => { if (niveau.has(k)) return niveau.get(k); if (vus.has(k)) return 0; vus.add(k); const n = Math.max(-1, ...liens.filter((l) => l.de === k && l.a !== k).map((l) => mesure(l.a, vus))) + 1; niveau.set(k, n); return n; };
  for (const k of par.keys()) mesure(k);
  const lie = new Set(liens.flatMap((l) => (l.de === l.a ? [] : [l.de, l.a]))); const haut = (t) => HAUT + Math.min(MAX, t.colonnes.length) * RANG + (t.colonnes.length > MAX ? RANG : 0) + 8; const place = new Map(); let x = 0;
  const etages = []; for (const k of par.keys()) if (lie.has(k)) (etages[niveau.get(k)] ??= []).push(k);
  for (const e of etages.filter(Boolean)) { // au plus près de la table citée, pour que les traits se croisent moins
    const vise = (k) => { const y = liens.filter((l) => l.de === k && place.has(l.a)).map((l) => place.get(l.a).y); return y.length ? y.reduce((a, b) => a + b) / y.length : 0; };
    let y = 0; let col = 0; e.sort((a, b) => vise(a) - vise(b)); for (const k of e) { const H = haut(par.get(k)); if (y > 0 && y + H > 1100) { y = 0; col++; } place.set(k, { x: x + col * (L + 40), y, H }); y += H + 40; } x += (col + 1) * (L + 40) + 72;
  }
  const seules = [...par.keys()].filter((k) => !lie.has(k)); const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(seules.length)))); const bas = Array(cols).fill(0);
  for (const k of seules) { const c = bas.indexOf(Math.min(...bas)); const H = haut(par.get(k)); place.set(k, { x: x + c * (L + 40), y: bas[c], H }); bas[c] += H + 40; }
  const P = [...place.values()]; return { par, liens, place, large: Math.max(L, ...P.map((p) => p.x + L)), haut: Math.max(100, ...P.map((p) => p.y + p.H)) };
}

export function carte(tables, ouvre) {
  const { par, liens, place, large, haut } = range(tables); const v = { x: 0, y: 0, k: 1 };
  const svg = document.createElementNS(N, 'svg'); svg.setAttribute('width', large); svg.setAttribute('height', haut); const traits = [];
  const yDe = (k, col) => { const t = par.get(k); const i = t.colonnes.findIndex((c) => c.nom === col); return place.get(k).y + HAUT + (Math.min(i < 0 ? 0 : i, MAX) + 0.5) * RANG; };
  for (const l of liens) {
    const a = place.get(l.de); const b = place.get(l.a); const y1 = yDe(l.de, l.par); const y2 = yDe(l.a, l.sur); const droite = a.x >= b.x + L; const x1 = droite ? a.x : a.x + L; const x2 = droite || a.x === b.x ? b.x + L : b.x; const d = Math.max(40, Math.abs(x1 - x2) / 2);
    const s1 = droite ? -d : d; const s2 = droite || a.x === b.x ? d : -d; const p = document.createElementNS(N, 'path'); p.setAttribute('d', `M${x1} ${y1}C${x1 + s1} ${y1} ${x2 + s2} ${y2} ${x2} ${y2}`); p.setAttribute('pathLength', '1'); svg.append(p); traits.push([l, p]);
  }
  const allume = (k) => { for (const [l, p] of traits) p.classList.toggle('vif', l.de === k || l.a === k); for (const b of plan.querySelectorAll('.noeud')) b.classList.toggle('loin', !!k && b.dataset.k !== k && !liens.some((l) => (l.de === k && l.a === b.dataset.k) || (l.a === k && l.de === b.dataset.k))); };
  const plan = h('div', { class: 'plan' }, svg, [...par].map(([k, t]) => {
    const b = h('button', { type: 'button', class: 'noeud', 'data-k': k, onclick: () => { if (!bouge) ouvre(t); }, onpointerenter: () => allume(k), onpointerleave: () => allume(null), onfocus: () => allume(k), onblur: () => allume(null) }, h('b', null, ic('table-2'), t.schema === 'public' ? t.nom : k),
      t.colonnes.slice(0, MAX).map((c) => h('span', { class: c.cle ? 'cle-p' : c.vers ? 'lien' : '' }, c.nom, h('small', null, c.type.replace('timestamp with time zone', 'timestamptz').replace('character varying', 'varchar')))), t.colonnes.length > MAX && h('span', { class: 'plus' }, `${t.colonnes.length - MAX} autres colonnes`));
    const p = place.get(k); b.style.transform = `translate(${p.x}px,${p.y}px)`; b.style.width = `${L}px`; b.style.height = `${p.H}px`; return b;
  }));
  const zone = h('div', { class: 'carte', tabindex: '0', 'aria-label': 'Carte des tables' }, plan, h('div', { class: 'zoom' }, [['Réduire', '–', () => zoome(0.8)], ['Tout voir', null, () => cadre(true)], ['Agrandir', '+', () => zoome(1.25)]].map(([n, t, f]) => h('button', { type: 'button', 'aria-label': n, title: n, onclick: f }, t || ic('schema')))));
  const pose = (doux) => { plan.classList.toggle('doux', !!doux); plan.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.k})`; };
  const zoome = (f, x = zone.clientWidth / 2, y = zone.clientHeight / 2, doux = true) => { const k = Math.min(1.6, Math.max(0.2, v.k * f)); v.x = x - (x - v.x) * k / v.k; v.y = y - (y - v.y) * k / v.k; v.k = k; pose(doux); };
  const cadre = (doux) => { const W = zone.clientWidth; const H = zone.clientHeight; if (!W) return; v.k = Math.min(1, Math.max(0.2, Math.min((W - 80) / large, (H - 80) / haut))); if (W < 700) v.k = Math.max(v.k, 0.62); v.x = Math.max(24, (W - large * v.k) / 2); v.y = Math.max(24, (H - haut * v.k) / 2); pose(doux); };
  let prise = null; let bouge = false; const doigts = new Map();
  zone.addEventListener('pointerdown', (e) => { if (e.target.closest('.zoom')) return; doigts.set(e.pointerId, e); bouge = false; prise = { x: e.clientX - v.x, y: e.clientY - v.y, x0: e.clientX, y0: e.clientY }; });
  zone.addEventListener('pointermove', (e) => {
    if (!prise || !doigts.has(e.pointerId)) return;
    if (doigts.size === 2) { const [a, b] = [...doigts.values()]; const avant = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); doigts.set(e.pointerId, e); const [c, d] = [...doigts.values()]; const r = zone.getBoundingClientRect(); bouge = true; zoome(Math.hypot(c.clientX - d.clientX, c.clientY - d.clientY) / avant, (c.clientX + d.clientX) / 2 - r.left, (c.clientY + d.clientY) / 2 - r.top, false); prise.x = e.clientX - v.x; prise.y = e.clientY - v.y; return; }
    if (!bouge && Math.hypot(e.clientX - prise.x0, e.clientY - prise.y0) < 5) return; if (!bouge) { bouge = true; zone.setPointerCapture(e.pointerId); zone.classList.add('prise'); } v.x = e.clientX - prise.x; v.y = e.clientY - prise.y; pose();
  });
  const lache = (e) => { doigts.delete(e.pointerId); if (!doigts.size) { prise = null; zone.classList.remove('prise'); setTimeout(() => { bouge = false; }); } }; zone.addEventListener('pointerup', lache); zone.addEventListener('pointercancel', lache);
  zone.addEventListener('wheel', (e) => { e.preventDefault(); const r = zone.getBoundingClientRect(); zoome(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top, false); }, { passive: false });
  requestAnimationFrame(() => cadre()); return zone;
}
