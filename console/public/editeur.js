// L'éditeur SQL : couleurs, numéros de ligne, propositions au clavier. Une zone de texte normale, avec sa copie colorée dessous.
import { h } from './outils.js';

const MOTS = 'select from where and or not in is null as on join left right inner outer full cross group by order having limit offset insert into values update set delete create table alter drop add column constraint primary key foreign references unique default check index view function trigger returns language begin commit rollback with union all distinct case when then else end exists between like ilike asc desc nulls first last returning enable row level security policy for to using grant revoke if generated always identity cascade explain analyze interval true false over partition lateral conflict do nothing'.split(' ');
const TYPES = 'bigint integer int smallint text varchar boolean uuid jsonb json numeric real timestamptz timestamp date time bytea serial float8 int4 int8'.split(' ');
const FONCTIONS = 'count sum avg min max now coalesce lower upper length round date_trunc extract json_agg jsonb_build_object array_agg string_agg row_number gen_random_uuid to_char greatest least nullif'.split(' ');
const mots = new Set(MOTS); const types = new Set(TYPES); const fonctions = new Set(FONCTIONS);
const JETONS = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*(?:'|$)|\$\$[\s\S]*?(?:\$\$|$))|("(?:[^"]|"")*(?:"|$))|(\b\d+(?:\.\d+)?\b)|([a-zA-Z_\u00c0-\u024f][\w\u00c0-\u024f]*)/g;

/** Découpe le texte en morceaux colorés. Rien ne passe par du HTML : chaque morceau est un vrai nœud de texte. */
export function colore(texte) {
  const sortie = []; let i = 0;
  for (const m of texte.matchAll(JETONS)) {
    if (m.index > i) sortie.push(texte.slice(i, m.index));
    const bas = m[5]?.toLowerCase(); const classe = m[1] ? 'c-note' : m[2] ? 'c-texte' : m[4] ? 'c-nombre' : m[5] ? (mots.has(bas) ? 'c-mot' : types.has(bas) ? 'c-type' : fonctions.has(bas) && texte[m.index + m[0].length] === '(' ? 'c-fonction' : '') : '';
    sortie.push(classe ? h('span', { class: classe }, m[0]) : m[0]); i = m.index + m[0].length;
  }
  sortie.push(texte.slice(i)); return sortie;
}

/** @param {{valeur: string, tables: () => {schema: string, nom: string, colonnes: {nom: string, type: string}[]}[], lancer: () => void}} o */
export function editeur({ valeur, tables, lancer }) {
  const texte = h('textarea', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', placeholder: 'select * from ma_table limit 20;', 'aria-label': 'Requête SQL', wrap: 'off' });
  const dessous = h('pre', { 'aria-hidden': 'true' }); const lignes = h('div', { class: 'numeros', 'aria-hidden': 'true' }); const liste = h('div', { class: 'propose', hidden: true, 'aria-hidden': 'true' });
  const corps = h('div', { class: 'texte' }, dessous, texte, liste); const e = h('div', { class: 'editeur' }, lignes, corps); let choix = []; let ici = 0; let debut = 0;
  const peins = () => {
    dessous.replaceChildren(...colore(texte.value), '\n'); const n = texte.value.split('\n').length;
    if (lignes.childElementCount !== n) lignes.replaceChildren(...Array.from({ length: n }, (_, i) => h('span', null, String(i + 1))));
    texte.style.height = 'auto'; const haut = Math.max(208, n * 22 + 40); texte.style.height = dessous.style.height = `${haut}px`;
  };
  const ferme = () => { liste.hidden = true; choix = []; };
  const montre = () => {
    const avant = texte.value.slice(0, texte.selectionStart); const m = /([\w\u00c0-\u024f]+\.)?([\w\u00c0-\u024f]*)$/.exec(avant); const mot = m[2].toLowerCase(); const point = m[1]?.slice(0, -1).toLowerCase();
    if ((!point && mot.length < 2) || texte.selectionStart !== texte.selectionEnd || /^\w/.test(texte.value.slice(texte.selectionStart))) { ferme(); return; }
    const t = tables(); const sql = texte.value.toLowerCase(); const cite = (x) => (/^[a-z_][a-z0-9_]*$/.test(x) ? x : `"${x.replaceAll('"', '""')}"`);
    let l;
    if (point) { // après un point : les colonnes de la table, ou de son petit nom
      const alias = new RegExp(`(?:from|join)\\s+(?:\\w+\\.)?(\\w+)\\s+(?:as\\s+)?${point}\\b`).exec(sql)?.[1]; const x = t.find((y) => y.nom.toLowerCase() === (alias || point)); if (!x) { ferme(); return; }
      l = x.colonnes.map((c) => ({ mot: cite(c.nom), note: c.type }));
    } else {
      const dans = t.filter((x) => new RegExp(`\\b${x.nom.toLowerCase().replace(/\W/g, '\\$&')}\\b`).test(sql)); const vues = new Set();
      l = [...t.map((x) => ({ mot: x.schema === 'public' ? cite(x.nom) : `${x.schema}.${cite(x.nom)}`, note: 'table' })), ...dans.flatMap((x) => x.colonnes.map((c) => ({ mot: cite(c.nom), note: x.nom }))).filter((c) => !vues.has(c.mot) && vues.add(c.mot)), ...FONCTIONS.map((x) => ({ mot: `${x}(`, note: 'fonction' })), ...MOTS.map((x) => ({ mot: x, note: '' })), ...TYPES.map((x) => ({ mot: x, note: 'type' }))];
    }
    choix = l.filter((x) => x.mot.toLowerCase().replace('"', '').startsWith(mot) && x.mot.toLowerCase() !== mot).slice(0, 7); if (!choix.length) { ferme(); return; }
    ici = 0; debut = texte.selectionStart - m[2].length; const ligne = avant.split('\n'); const large = 8.4;
    liste.replaceChildren(...choix.map((x, i) => h('button', { type: 'button', tabindex: '-1', class: i ? '' : 'la', onmousedown: (ev) => { ev.preventDefault(); ici = i; prend(); } }, x.mot, h('small', null, x.note))));
    liste.hidden = false; const x = 20 + (ligne.at(-1).length - m[2].length) * large - texte.scrollLeft; liste.style.transform = `translate(${Math.max(8, Math.min(x, corps.clientWidth - 276))}px, ${20 + ligne.length * 22 + 4}px)`;
  };
  const prend = () => { const c = choix[ici]; if (!c) return; const fin = texte.selectionStart; ferme(); texte.focus(); texte.setSelectionRange(debut, fin); ecris(c.mot); };
  const ecris = (t) => { if (!document.execCommand('insertText', false, t)) { texte.setRangeText(t, texte.selectionStart, texte.selectionEnd, 'end'); peins(); } ferme(); }; // execCommand garde le retour arrière du navigateur
  texte.addEventListener('input', () => { peins(); montre(); });
  texte.addEventListener('scroll', () => { dessous.scrollLeft = texte.scrollLeft; ferme(); });
  texte.addEventListener('blur', ferme); texte.addEventListener('click', ferme);
  texte.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); ferme(); lancer(); return; }
    if (!liste.hidden) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); ici = (ici + (ev.key === 'ArrowDown' ? 1 : choix.length - 1)) % choix.length; [...liste.children].forEach((b, i) => { b.className = i === ici ? 'la' : ''; }); return; }
      if (ev.key === 'Tab' || ev.key === 'Enter') { ev.preventDefault(); prend(); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); ferme(); }
    }
  });
  texte.value = valeur; peins();
  return { noeud: e, texte, mets: (v) => { texte.value = v; peins(); ferme(); texte.focus(); } };
}
