// La marque : deux feuilles de hosta reliées, un H. En grand, la plante a six feuilles, une par service ; une feuille se fane quand son service tombe.
const N = 'http://www.w3.org/2000/svg';
export const MARQUE = 'M24 2C39 13.500 43.600 25 44 36.500C44.100 39.500 45.500 41 48 41H52C54.500 41 55.900 39.500 56 36.500C56.400 25 61 13.500 76 2C91 16 96 32 96 50C96 68 91 84 76 98C61 86.500 56.400 75 56 63.500C55.900 60.500 54.500 59 52 59H48C45.500 59 44.100 60.500 44 63.500C43.600 75 39 86.500 24 98C9 84 4 68 4 50C4 32 9 16 24 2Z';
export const SERVICES = { base: 'database', comptes: 'users', api: 'code', direct: 'zap', fichiers: 'folder', fonctions: 'square-terminal' };
export const cles = Object.keys(SERVICES);
// du fond vers l'avant : angle, hauteur, largeur, teintes bas et haut
const FEUILLES = {
  fichiers: [-68, 226, 47, '#0a4a3c', '#3f9f7c'], fonctions: [68, 226, 47, '#0b4f52', '#48a6a0'],
  api: [-40, 262, 53, '#11664f', '#74c79d'], direct: [40, 262, 53, '#14706a', '#8fd6bb'],
  base: [-13, 292, 57, '#2b9270', '#cdebb6'], comptes: [13, 292, 57, '#4aac88', '#eaf5bd'],
};
let n = 0;
/** @param {Record<string, boolean>} etats service → en marche */
export function plante(etats = {}) {
  const id = `f${++n}`; const s = document.createElementNS(N, 'svg'); s.setAttribute('viewBox', '0 0 560 340'); s.setAttribute('class', 'plante'); s.setAttribute('aria-hidden', 'true');
  let defs = ''; let corps = '';
  for (const [i, [cle, [angle, H, W, a, b]]] of Object.entries(FEUILLES).entries()) {
    const ok = etats[cle] !== false; const forme = `M0 0C${-W * 0.7} ${-H * 0.14} ${-W} ${-H * 0.34} ${-W} ${-H * 0.52}C${-W} ${-H * 0.74} ${-W * 0.5} ${-H * 0.9} 0 ${-H}C${W * 0.5} ${-H * 0.9} ${W} ${-H * 0.74} ${W} ${-H * 0.52}C${W} ${-H * 0.34} ${W * 0.7} ${-H * 0.14} 0 0Z`;
    defs += `<linearGradient id="${id}${i}" x1=".2" y1="1" x2=".75" y2="0"><stop offset="0" stop-color="${ok ? a : '#8b8b90'}"/><stop offset=".6" stop-color="${ok ? b : '#c9c9cd'}"/><stop offset="1" stop-color="${ok ? '#fbfde9' : '#ececef'}"/></linearGradient>`;
    const nervure = (x) => `M${x * 0.06} ${-H * 0.05}C${x} ${-H * 0.28} ${x * 1.05} ${-H * 0.66} ${x * 0.12} ${-H * 0.93}`;
    corps += `<g class="feuille${ok ? '' : ' fanee'}" data-a="${ok ? angle : angle * 1.18 + Math.sign(angle) * 9}"><path d="${forme}" fill="url(#${id}${i})" stroke="#fff" stroke-opacity=".8" stroke-width="1.500"/><path d="M0 -4V${-H * 0.95}${[-0.72, -0.4, 0.4, 0.72].map((k) => nervure(k * W)).join('')}" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="1.200"/></g>`;
  }
  s.innerHTML = `<defs>${defs}</defs>${corps}`;
  for (const [i, f] of s.querySelectorAll('.feuille').entries()) { f.style.setProperty('--a', `${f.dataset.a}deg`); f.style.setProperty('--i', i); } // posé ici : la page interdit les styles écrits dans le HTML
  return s;
}
export function marque() {
  const s = document.createElementNS(N, 'svg'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('class', 'marque'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<path d="${MARQUE}" fill="currentColor"/>`; return s;
}
