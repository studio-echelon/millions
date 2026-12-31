// Six personnages, un par service. Ils dorment en gris quand le service ne répond plus.
const N = 'http://www.w3.org/2000/svg';
const FORMES = {
  base: { c: ['#ff6a2a', '#d94d10'], o: [50, 57], d: 'M14 26C14 12 86 12 86 26V80C86 95 14 95 14 80Z',
    plus: '<path d="M14 26C14 40 86 40 86 26" fill="none" stroke="F" stroke-width="5"/><path d="M14 76C14 90 86 90 86 76" fill="none" stroke="F" stroke-width="5"/>' },
  comptes: { c: ['#ff62a5', '#d63a80'], o: [50, 44], d: 'M50 8A34 34 0 0 1 72 68L74 88Q74 95 67 95H33Q26 95 26 88L28 68A34 34 0 0 1 50 8Z',
    plus: '<path d="M38 82H62" stroke="F" stroke-width="6" stroke-linecap="round"/>' },
  api: { c: ['#2f6dff', '#1a4ccc'], o: [50, 55], d: 'M28 32V13A7 7 0 0 1 42 13V32H58V13A7 7 0 0 1 72 13V32H78Q88 32 88 42V58Q88 80 62 84V92Q62 97 57 97H43Q38 97 38 92V84Q12 80 12 58V42Q12 32 22 32Z', plus: '' },
  direct: { c: ['#ffc62e', '#dd9d00'], o: [51, 45], d: 'M58 5Q64 3 63 10L59 34H82Q91 34 85 42L46 94Q40 100 41 91L45 62H20Q11 62 16 54L46 12Q50 6 58 5Z', plus: '' },
  fichiers: { c: ['#c5f142', '#94bd16'], o: [50, 60], d: 'M10 26Q10 16 20 16H37Q42 16 45 20L50 27H80Q90 27 90 37V78Q90 88 80 88H20Q10 88 10 78Z',
    plus: '<path d="M11 40H89" stroke="F" stroke-width="5"/>' },
  fonctions: { c: ['#7a5cff', '#5636e0'], o: [50, 50], d: 'M41 10Q50 2 59 10L62 16L70 15Q82 16 84 28L84 35L89 40Q97 50 89 60L84 65V73Q82 84 70 85L62 84L59 90Q50 98 41 90L38 84L30 85Q18 84 16 73V65L11 60Q3 50 11 40L16 35V28Q18 16 30 15L38 16Z', plus: '' },
};
let n = 0;
export function perso(cle, eveille = true) {
  const f = FORMES[cle]; const [clair, fonce] = eveille ? f.c : ['#5c5c66', '#44444c']; const [x, y] = f.o;
  const yeux = eveille
    ? `<g class="yeux"><ellipse cx="${x - 11}" cy="${y}" rx="9" ry="11" fill="#fff"/><ellipse cx="${x + 11}" cy="${y}" rx="9" ry="11" fill="#fff"/><g class="regard"><ellipse class="p" cx="${x - 8}" cy="${y + 1}" rx="4.500" ry="6.500" fill="#111113"/><ellipse class="p" cx="${x + 14}" cy="${y + 1}" rx="4.500" ry="6.500" fill="#111113"/></g></g><path d="M${x - 5} ${y + 17}Q${x + 1} ${y + 23} ${x + 7} ${y + 17}" fill="none" stroke="#111113" stroke-width="3.500" stroke-linecap="round"/>`
    : `<path d="M${x - 18} ${y}Q${x - 11} ${y + 7} ${x - 4} ${y}M${x + 4} ${y}Q${x + 11} ${y + 7} ${x + 18} ${y}" fill="none" stroke="#111113" stroke-width="3.500" stroke-linecap="round"/><path d="M${x - 3} ${y + 17}H${x + 3}" stroke="#111113" stroke-width="3.500" stroke-linecap="round"/>`;
  const coupe = `c${++n}`; const s = document.createElementNS(N, 'svg'); s.setAttribute('viewBox', '-4 -4 108 108'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<g class="corps"><path d="${f.d}" fill="#fff" stroke="#fff" stroke-width="9" stroke-linejoin="round"/><path d="${f.d}" fill="${clair}"/><clipPath id="${coupe}"><path d="${f.d}"/></clipPath><g clip-path="url(#${coupe})">${f.plus.replaceAll('"F"', `"${fonce}"`)}</g>${yeux}</g>`;
  return s;
}
// Les yeux suivent le pointeur, et chacun cligne à son rythme.
const calme = matchMedia('(prefers-reduced-motion:reduce)');
const eveilles = () => [...document.querySelectorAll('.perso:not(.dort) svg')];
let image;
addEventListener('pointermove', (e) => {
  if (calme.matches || image || e.pointerType === 'touch') return;
  image = requestAnimationFrame(() => {
    image = 0;
    for (const s of eveilles()) {
      const b = s.getBoundingClientRect(); const dx = e.clientX - b.left - b.width / 2; const dy = e.clientY - b.top - b.height / 2; const d = Math.hypot(dx, dy) || 1; const f = Math.min(1, d / 160);
      s.querySelector('.regard')?.style.setProperty('transform', `translate(${(dx / d) * 4 * f - 1.5}px,${(dy / d) * 4 * f}px)`);
    }
  });
}, { passive: true });
setInterval(() => {
  if (calme.matches || document.hidden) return; const l = eveilles(); const y = l[Math.floor(Math.random() * l.length)]?.querySelector('.yeux');
  y?.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.08)', offset: 0.45 }, { transform: 'scaleY(1)' }], { duration: 190, easing: 'ease-in-out' });
}, 1300);
export const cles = Object.keys(FORMES);
