// La courbe d'activité : une mesure par minute, une seule courbe à la fois, la valeur exacte sous le doigt.
import { h, nb } from './outils.js';

const N = 'http://www.w3.org/2000/svg'; const W = 800; const H = 200;
const MESURES = { requetes: ['Requêtes', 'par minute', (x) => nb(x)], connexions: ['Connexions', 'ouvertes', (x) => nb(x)], processeur: ['Processeur', '', (x) => `${x} %`], memoire: ['Mémoire', '', (x) => `${x} %`] };
const rond = (x) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, x))); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= x); };
const heure = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const el = (n, a) => { const e = document.createElementNS(N, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };

let choisie = 'requetes';
export function activite() {
  let points = []; let suivi = null;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }); const valeur = h('div', { class: 'chiffre' }); const note = h('span', { class: 'note' }); const echelle = h('div', { class: 'echelle', 'aria-hidden': 'true' }); const temps = h('div', { class: 'temps', 'aria-hidden': 'true' }); const point = h('i', { class: 'point', hidden: true }); const fil = h('i', { class: 'fil-v', hidden: true });
  const zone = h('div', { class: 'trace' }, svg, fil, point); const choix = h('div', { class: 'onglets', role: 'group', 'aria-label': 'Mesure' }, Object.entries(MESURES).map(([k, m]) => h('button', { type: 'button', 'data-k': k, onclick: () => { choisie = k; dessine(true); } }, m[0])));
  const noeud = h('section', { class: 'bloc activite' }, h('div', { class: 'haut' }, h('div', null, valeur, note), choix), h('div', { class: 'graphe' }, echelle, zone), temps);
  let X = () => 0; let Y = () => 0;
  const dis = (p) => { const [, unite, f] = MESURES[choisie]; const v = p?.[choisie]; valeur.textContent = v == null ? '–' : f(v); note.textContent = !p ? 'La première mesure arrive dans une minute' : `${unite ? `${unite}, ` : ''}${suivi == null ? 'maintenant' : `à ${heure(p.t)}`}`; };
  function dessine(neuf) {
    for (const b of choix.children) b.setAttribute('aria-pressed', b.dataset.k === choisie); const p = points.filter((x) => x[choisie] != null); svg.replaceChildren(); suivi = null; point.hidden = fil.hidden = true; dis(p.at(-1));
    const pour = choisie === 'processeur' || choisie === 'memoire'; const max = pour ? 100 : rond(Math.max(4, ...p.map((x) => x[choisie])) * 1.1); echelle.replaceChildren(...[max, max / 2, 0].map((x) => h('span', null, nb(x, 1))));
    for (const y of [0, 0.5, 1]) svg.append(el('path', { class: 'grille-h', d: `M0 ${1 + y * (H - 2)}H${W}` }));
    if (p.length < 2) { temps.replaceChildren(); return; }
    const t0 = p[0].t; const t1 = p.at(-1).t; X = (x) => (x.t - t0) / (t1 - t0) * W; Y = (x) => H - 2 - x[choisie] / max * (H - 6);
    // au-delà de 400 points on garde le plus haut de chaque groupe : un pic ne disparaît jamais
    const pas = Math.ceil(p.length / 400); const q = pas < 2 ? p : Array.from({ length: Math.ceil(p.length / pas) }, (_, i) => p.slice(i * pas, (i + 1) * pas).reduce((a, b) => (b[choisie] > a[choisie] ? b : a)));
    const d = q.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(x).toFixed(1)}`).join(''); svg.append(el('path', { class: 'aire', d: `${d}L${X(q.at(-1)).toFixed(1)} ${H}L${X(q[0]).toFixed(1)} ${H}Z` }), el('path', { class: `ligne-c${neuf ? ' neuve' : ''}`, d }));
    temps.replaceChildren(...[0, 0.5, 1].map((x) => h('span', null, heure(t0 + x * (t1 - t0)))));
  }
  zone.addEventListener('pointermove', (e) => {
    const p = points.filter((x) => x[choisie] != null); if (p.length < 2) return; const r = zone.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * W; const c = p.reduce((a, b) => (Math.abs(X(b) - x) < Math.abs(X(a) - x) ? b : a)); suivi = c; dis(c);
    point.hidden = fil.hidden = false; const px = X(c) / W * r.width; point.style.transform = `translate(${px}px,${Y(c) / H * r.height}px)`; fil.style.transform = `translateX(${px}px)`;
  });
  zone.addEventListener('pointerleave', () => { suivi = null; point.hidden = fil.hidden = true; dis(points.filter((x) => x[choisie] != null).at(-1)); });
  dessine(); let premier = true;
  return { noeud, mets: (l) => { points = l; if (suivi == null) { dessine(premier && l.length > 1); if (l.length > 1) premier = false; } } };
}
