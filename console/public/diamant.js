// Millions : un diamant fait de milliers de points, un point par donnée. Il est coupé en six, une part par service ; la part d'un service en panne se détache et tombe.
export const SERVICES = { base: 'database', comptes: 'users', api: 'code', direct: 'zap', fichiers: 'folder', fonctions: 'square-terminal' };
export const ICONE = 'M24 12L33 34L3 40ZM32 10L70 14L60 34L41 35ZM78 15L97 43L68 36ZM5 47L34 42L45 87ZM41 42L61 41L51 95ZM68 43L94 50L57 88Z'; // le petit diamant, six pièces découpées à la main
const N = 'http://www.w3.org/2000/svg'; const PAS = 0.0265; const BORD = 0.013; const TAU = Math.PI * 2; const BAS = -0.86;
const moins = (a, b) => a.map((x, i) => x - b[i]); const fois = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const croix = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const unite = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const hasard = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

// la taille brillant : table, étoiles, bezels, demi-facettes, pavillon
function taille() {
  const p = (d, r, z) => [r * Math.cos(d * Math.PI / 180), r * Math.sin(d * Math.PI / 180), z]; const c = Math.cos(Math.PI / 8); const L = [];
  const zk = 0.33 - 0.33 * (0.79 * c - 0.56) / 0.44; const zq = -0.035 + (BAS + 0.035) * (1 - 0.3 * c);
  const T = (k) => p(45 * k, 0.56, 0.33); const K = (k) => p(45 * k + 22.5, 0.79, zk); const G = (k, z = 0) => p(22.5 * k, 1, z); const Q = (k) => p(45 * k + 22.5, 0.3, zq); const C = [0, 0, BAS];
  L.push([0, 1, 2, 3, 4, 5, 6, 7].map(T));
  for (let k = 0; k < 8; k++) L.push([T(k), K(k), T(k + 1)], [T(k), K(k - 1), G(2 * k), K(k)], [K(k), G(2 * k), G(2 * k + 1)], [K(k), G(2 * k + 1), G(2 * k + 2)], [G(2 * k, -0.035), Q(k - 1), C, Q(k)], [Q(k), G(2 * k + 1, -0.035), G(2 * k, -0.035)], [Q(k), G(2 * k + 2, -0.035), G(2 * k + 1, -0.035)]);
  return L.map((s, i) => {
    const m = s.reduce((a, q) => a.map((x, j) => x + q[j] / s.length), [0, 0, 0]); let n = unite(croix(moins(s[1], s[0]), moins(s[2], s[0]))); if (fois(n, moins(m, [0, 0, -0.1])) < 0) n = n.map((x) => -x);
    const u = unite(moins(s[1], s[0])); const v = croix(n, u); const P = s.map((q) => { const d = moins(q, m); return [fois(d, u), fois(d, v)]; }); const points = [];
    const aire = P.reduce((a, q, j) => { const r = P[(j + 1) % P.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0); const sens = Math.sign(aire);
    const dedans = (x, y) => P.every((q, j) => { const r = P[(j + 1) % P.length]; const e = [r[0] - q[0], r[1] - q[1]]; return sens * (e[0] * (y - q[1]) - e[1] * (x - q[0])) / Math.hypot(...e) > BORD; });
    for (let b = -40; b <= 40; b++) for (let a = -40; a <= 40; a++) { const x = (a + (b & 1) / 2) * PAS; const y = b * PAS * 0.866; if (dedans(x, y)) points.push(m.map((o, j) => o + u[j] * x + v[j] * y)); }
    return { points, n, h: hasard(i + 3), part: Math.floor(((Math.atan2(m[1], m[0]) + TAU) % TAU) / TAU * 6 - 1e-6 + 6) % 6 };
  });
}
let pierre; const cles = Object.keys(SERVICES); const PENTE = 0.27; const cp = Math.cos(PENTE); const sp = Math.sin(PENTE); const LUM = unite([-0.45, 0.55, 0.7]);
/** Les points à dessiner, x vers la droite et y vers le bas, pour un angle donné. `t` va de 0 (dispersé) à 1 (assemblé). */
export function facettes(angle, etats = {}, t = 1) {
  pierre ??= taille(); const ca = Math.cos(angle); const sa = Math.sin(angle); const sortie = [];
  const vue = ([x, y, z]) => { const X = x * ca - y * sa; const Y = x * sa + y * ca; return [X, z * cp + Y * sp, z * sp - Y * cp]; };
  for (const [i, f] of pierre.entries()) {
    const tombe = i > 0 && etats[cles[f.part]] === false; const n = vue(f.n); if (n[2] <= 0.02 && !tombe) continue;
    const e = 0.5 + 0.5 * Math.sin(fois(n, LUM) * 8 + f.h * 2.4); const r = tombe ? PAS * 0.3 : PAS * (0.13 + 0.36 * e * e) * (0.62 + 0.38 * n[2]); const p = [];
    for (const [j, q] of f.points.entries()) {
      if (tombe) { // le morceau tombé : un tas plat au pied de la pierre
        if (j % 2) continue; const a = (f.part + hasard(i * 99 + j)) / 6 * TAU; const d = 0.42 + 0.62 * hasard(i * 37 + j * 3); const [x, y] = vue([d * Math.cos(a), d * Math.sin(a), BAS]); p.push(x, -y, r); continue;
      }
      const [x, y] = vue(q); const lueur = i ? 0.86 + 0.14 * Math.sin(x * 7 + y * 4 + angle * 3) : 0.62 + 0.5 * Math.sin(x * 4.2 + angle * 4); const s = t < 1 ? (1 - Math.min(1, Math.max(0, t * 1.7 - 0.7 * hasard(i * 13 + j)))) ** 3 : 0;
      p.push(x + s * (hasard(i + j * 7) - 0.5) * 2.4, -y - s * (0.5 + 1.2 * hasard(i * 5 + j)), (i ? r : PAS * 0.27) * lueur * (1 - s * 0.7));
    }
    sortie.push({ genre: tombe ? 'rouge' : f.h > 0.8 ? 'bleu' : 'noir', points: p });
  }
  return sortie;
}
export const CADRE = [-1.12, -0.62, 2.24, 1.78]; let montre = false;
/** @param {Record<string, boolean>} etats service → en marche */
export function diamant(etats = {}) {
  const c = document.createElement('canvas'); c.className = 'diamant'; c.setAttribute('aria-hidden', 'true'); c.width = 1120; c.height = 890; const g = c.getContext('2d');
  const calme = matchMedia('(prefers-reduced-motion:reduce)').matches; const debut = performance.now(); const assemble = !calme && !montre; montre = true; let vu = false; let avant = 0;
  const trace = (h) => {
    const style = getComputedStyle(document.documentElement); const TEINTES = { noir: style.getPropertyValue('--encre'), bleu: style.getPropertyValue('--bleu'), rouge: style.getPropertyValue('--alerte') };
    const k = c.width / CADRE[2]; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.setTransform(k, 0, 0, k, -CADRE[0] * k, -CADRE[1] * k);
    for (const f of facettes(calme ? 0.2 : 0.2 + h / 9000, etats, assemble ? Math.min(1, (h - debut) / 1500) : 1)) { g.fillStyle = TEINTES[f.genre]; g.beginPath(); for (let i = 0; i < f.points.length; i += 3) { g.moveTo(f.points[i] + f.points[i + 2], f.points[i + 1]); g.arc(f.points[i], f.points[i + 1], f.points[i + 2], 0, TAU); } g.fill(); }
  };
  const boucle = (h) => { if (c.isConnected) vu = true; else if (vu || h - debut > 3000) return; if (h - avant > 30 && c.isConnected) { avant = h; trace(h); } requestAnimationFrame(boucle); }; // une trentaine d'images par seconde suffit
  trace(debut); if (!calme) requestAnimationFrame(boucle); return c;
}
export function marque() {
  const s = document.createElementNS(N, 'svg'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('class', 'marque'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<path d="${ICONE}" fill="currentColor"/>`; return s;
}
