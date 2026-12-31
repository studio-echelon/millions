export const $ = (s, d = document) => d.querySelector(s);
export function h(nom, props, ...enfants) {
  const e = document.createElement(nom);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...enfants.flat(9).filter((x) => x != null && x !== false));
  return e;
}
export const nb = (n, d = 0) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: d });
