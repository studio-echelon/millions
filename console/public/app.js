import { diamant, marque, SERVICES } from './diamant.js';

/* ---------- petits outils ---------- */
const $ = (s, d = document) => d.querySelector(s);
function h(nom, props, ...enfants) {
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
function ic(nom) {
  const N = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(N, 'svg'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(N, 'use'); u.setAttribute('href', `/icones.svg#${nom}`); s.append(u); return s;
}
/** « Tout *roule* » : le mot entre étoiles passe en italique. */
const bel = (t) => t.split('*').map((x, i) => (i % 2 ? h('em', null, x) : x));
const bt = (texte, icone, onclick, classe = '', plus = {}) => h('button', { type: 'button', class: `bt ${classe}`, onclick, ...plus }, icone && ic(icone), texte);
const rond = (nom, icone, onclick, classe = 'gris') => h('button', { type: 'button', class: `bt rond ${classe}`, 'aria-label': nom, title: nom, onclick }, ic(icone));
const nb = (n, d = 0) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: d });
function poids(o) {
  if (o == null) return ['–', '']; const u = ['o', 'Ko', 'Mo', 'Go', 'To']; let i = 0;
  while (o >= 1000 && i < 4) { o /= 1000; i++; } return [nb(o, o < 10 && i ? 1 : 0), u[i]];
}
const poidsT = (o) => poids(o).join(' ').trim();
const quand = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'jamais');
function depuis(d) {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 2) return 'à l’instant'; if (m < 60) return `il y a ${m} min`;
  const t = Math.round(m / 60); return t < 36 ? `il y a ${t} h` : `il y a ${Math.round(t / 24)} jours`;
}
const calme = matchMedia('(prefers-reduced-motion:reduce)');
/** Fait compter un nombre jusqu'à sa valeur. Le texte juste est déjà en place si l'animation ne tourne pas. */
function compte(noeud, fin, ecrit, debut = 0) {
  noeud.textContent = ecrit(fin); if (calme.matches || document.hidden || fin === debut) return noeud;
  const t0 = performance.now(); const pas = (t) => { const x = Math.min(1, Math.max(0, (t - t0) / 700)); noeud.textContent = ecrit(debut + (fin - debut) * (1 - (1 - x) ** 4)); if (x < 1) requestAnimationFrame(pas); };
  noeud.textContent = ecrit(debut); requestAnimationFrame(pas); return noeud;
}
let minuterie;
function dire(t) { const m = $('#mot'); m.textContent = t; m.classList.add('la'); clearTimeout(minuterie); minuterie = setTimeout(() => m.classList.remove('la'), 3200); }
async function api(methode, chemin, corps) {
  const brut = corps instanceof File;
  const r = await fetch(`/api/${chemin}`, { method: methode, headers: { 'x-millions': '1', ...(corps && !brut ? { 'content-type': 'application/json' } : {}) }, body: corps ? (brut ? corps : JSON.stringify(corps)) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && chemin !== 'entree') { entree(); throw Object.assign(new Error('Session terminée.'), { muet: true }); }
  if (!r.ok) throw Object.assign(new Error(d.erreur || 'Le serveur ne répond pas.'), { position: d.position });
  return d;
}
const essaie = (f) => async (...a) => { try { return await f(...a); } catch (e) { if (!e.muet) dire(e.message); } };
const copie = (t) => essaie(async (e) => {
  const b = e?.currentTarget; await navigator.clipboard.writeText(t); dire('Copié'); const us = b?.querySelector('use'); if (!us || b.dataset.fait) return;
  const icone = us.getAttribute('href'); b.dataset.fait = '1'; us.setAttribute('href', '/icones.svg#check'); setTimeout(() => { us.setAttribute('href', icone); delete b.dataset.fait; }, 1600);
});
const u = encodeURIComponent;

/* ---------- fenêtres ---------- */
function fenetre(titre, contenu, { valider = 'Enregistrer', danger = false, action, extra } = {}) {
  const err = h('p', { class: 'erreur', hidden: true, role: 'alert' });
  const ok = h('button', { class: `bt ${danger ? 'danger' : 'noir'}` }, valider);
  const d = h('dialog', { 'aria-label': titre, onclose: () => d.remove() }, h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); ok.disabled = true; err.hidden = true;
      try { await action(new FormData(e.target)); d.close(); } catch (x) { if (x.muet) { d.close(); return; } err.textContent = x.message; err.hidden = false; } finally { ok.disabled = false; }
    },
  }, h('h2', null, titre), contenu, err, h('div', { class: 'boutons' }, extra?.(() => d.close()), h('button', { type: 'button', class: 'bt gris', onclick: () => d.close() }, 'Annuler'), ok)));
  document.body.append(d); d.showModal(); return d;
}
const confirme = (titre, texte, valider, action) => fenetre(titre, h('p', null, texte), { valider, danger: true, action });
const champ = (nom, etiquette, props = {}, note) => h('label', { class: 'c' }, h('span', null, etiquette, note && h('small', null, note)), h('input', { class: 'champ', name: nom, autocomplete: 'off', ...props }));

/* ---------- ossature ---------- */
const PAGES = [['', 'Vue d’ensemble', 'house', vue], ['tables', 'Tables', 'table-2', pageTables], ['requetes', 'Requêtes', 'square-terminal', requetes], ['comptes', 'Comptes', 'users', comptes], ['fichiers', 'Fichiers', 'folder', fichiers], ['sauvegardes', 'Sauvegardes', 'archive', sauvegardes], ['transfert', 'Transfert', 'download', transfert], ['branchement', 'Branchement', 'plug', branchement]];
let tic; let tour = 0;
function va() {
  clearInterval(tic); const n = ++tour;
  const [page, ...suite] = location.hash.slice(2).split('/').map(decodeURIComponent);
  const p = PAGES.find((x) => x[0] === page) || PAGES[0];
  let main = $('main');
  if (!main) {
    main = h('main');
    $('#app').replaceChildren(h('div', { class: 'cadre' }, h('nav', { 'aria-label': 'Pages' }, h('div', { class: 'logo' }, marque(), 'Millions'),
      PAGES.map(([c, nom, i]) => h('a', { href: `#/${c}`, 'data-p': c, 'aria-label': nom, title: nom }, ic(i), h('span', null, nom))),
      h('button', { type: 'button', class: 'bas', onclick: essaie(async () => { await api('POST', 'sortie'); entree(); }) }, ic('log-out'), 'Sortir')), main));
  }
  for (const a of document.querySelectorAll('nav a')) a.dataset.p === p[0] ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  document.title = `${p[1]} · Millions`;
  let neuf = true;
  const pose = (...x) => { if (n !== tour) return; main.replaceChildren(...x.flat().filter(Boolean)); if (!neuf) main.classList.remove('entre'); else { neuf = false; main.classList.remove('entre'); void main.offsetWidth; main.classList.add('entre'); } };
  p[3](pose, suite, () => n === tour).catch((e) => { if (!e.muet) pose(tete(p[1]), h('div', { class: 'erreur' }, e.message)); });
}
const tete = (titre, ...fin) => h('div', { class: 'tete' }, h('h1', null, titre), fin.length ? h('div', { class: 'fin' }, fin) : null);
const vide = (titre, texte) => h('div', { class: 'vide' }, h('h2', null, titre), h('p', null, texte));

function entree() {
  clearInterval(tic); tour++;
  const err = h('p', { class: 'erreur', hidden: true, role: 'alert' });
  $('#app').replaceChildren(h('div', { class: 'entree' },
    h('form', { onsubmit: async (e) => { e.preventDefault(); try { await api('POST', 'entree', { motDePasse: new FormData(e.target).get('m') }); $('#app').replaceChildren(); va(); } catch (x) { err.textContent = x.message; err.hidden = false; if (!calme.matches) $('.entree .champ').animate([0, -8, 8, -5, 5, 0].map((d) => ({ transform: `translateX(${d}px)` })), { duration: 360 }); } } },
      diamant(), h('h1', null, bel('Chez vous, *pas chez eux*')), h('p', null, 'Votre base, vos comptes et vos fichiers, sur votre serveur'), h('input', { class: 'champ', type: 'password', name: 'm', placeholder: 'Mot de passe', 'aria-label': 'Mot de passe', autocomplete: 'current-password', required: true, autofocus: true }), err, h('button', { class: 'bt noir' }, 'Ouvrir la console'))));
}

/* ---------- veille ---------- */
const GRAVITE = { urgent: ['triangle-alert', 'u'], attention: ['eye', 'a'], conseil: ['check', ''] };
function veille(v) {
  const l = v.problemes; const forts = l.filter((x) => x.gravite !== 'conseil').length;
  return h('section', { class: 'bloc veille' }, h('h2', null, l.length ? (forts ? `${forts} chose${forts > 1 ? 's' : ''} à régler` : `${l.length} conseil${l.length > 1 ? 's' : ''}`) : 'Rien à signaler'),
    h('p', { class: 'note' }, v.examine ? `Dernier passage ${depuis(new Date(v.examine))}. ${!v.alerte ? 'Personne n’est prévenu hors d’ici : ajoutez MILLIONS_ALERTE_URL dans le .env' : v.alerte.ok ? 'Les alertes partent aussi dehors' : 'La dernière alerte n’est pas partie : vérifiez MILLIONS_ALERTE_URL'}` : 'Premier passage dans quelques secondes'),
    l.map((x) => h('details', { class: `ligne ${GRAVITE[x.gravite][1]}`, 'data-cle': x.cle, open: ouvertes.has(x.cle), ontoggle: (e) => { e.target.open ? ouvertes.add(x.cle) : ouvertes.delete(x.cle); } }, h('summary', null, h('span', { class: 'type' }, ic(GRAVITE[x.gravite][0])), h('b', null, courbe(x.titre)), h('small', null, depuis(x.depuis))), h('p', null, courbe(x.detail)), h('code', null, x.remede))),
    v.journal.length > 0 && h('div', { class: 'journal' }, h('h3', null, 'Dernièrement'), v.journal.map((x) => h('div', null, h('small', null, quand(x.quand)), h('span', null, `${x.quoi === 'réglé' ? 'Réglé : ' : ''}${courbe(x.titre)}`)))));
}
const ouvertes = new Set(); const courbe = (t) => t.replaceAll("'", '’');

/* ---------- vue d'ensemble ---------- */
async function vue(pose, _, ici) {
  let avant = null; // valeurs déjà affichées : au rafraîchissement, seuls les nombres qui changent bougent
  const dessine = async () => {
    const e = await api('GET', 'etat'); if (!ici()) return;
    const bas = e.services.filter((s) => !s.ok); const [ent, dec] = e.cout.toFixed(2).split('.'); const a = avant || {}; const v2 = {};
    const phrase = bas.length > 1 ? `${bas.length} services *en panne*` : bas.length ? `${bas[0].nom} *en panne*` : e.alertes.length || e.veille.problemes.some((x) => x.gravite === 'urgent') ? 'À *surveiller*' : 'Tout *roule*';
    const forts = e.veille.problemes.filter((x) => x.gravite !== 'conseil').length;
    const sous = bas.length ? `${bas.map((s) => s.nom).join(', ')} ne ${bas.length > 1 ? 'répondent' : 'répond'} plus. Sur le serveur : sh run.sh restart` : e.alertes.length ? `${e.alertes.join('. ')}.` : `Les ${e.services.length} services répondent${forts ? `. ${forts} chose${forts > 1 ? 's' : ''} à régler plus bas` : ''}`;
    const glisse = (i, nom, x) => { v2[nom] = x; i.style.transform = `translateX(${(x - 1) * 100}%)`; if (!calme.matches && a[nom] !== x) i.animate([{ transform: `translateX(${((a[nom] ?? 0) - 1) * 100}%)` }, { transform: `translateX(${(x - 1) * 100}%)` }], { duration: 900, easing: 'cubic-bezier(.22,1,.36,1)' }); };
    const n1 = (nom, x, d = 0) => { v2[nom] = x; return compte(h('span', { class: 'n' }), x, (y) => nb(y, d), a[nom] ?? 0); };
    const m = (nom, part, texte) => h('div', { class: 'mesure' }, h('b', null, nom), (() => { const i = h('i'); const x = Math.max(0.03, Math.min(1, part)); glisse(i, nom, x); i.style.background = part > 0.85 ? '#c9291b' : ''; return h('div', { class: 'jauge' }, i); })(), h('span', null, texte));
    const surGo = (x) => `${poids(x.utilise)[0]} sur ${poidsT(x.total)}`;
    const g = (v, unite, nom) => h('div', null, h('div', { class: 'chiffre' }, v, unite && h('small', null, unite)), h('span', null, nom));
    const barre = h('i'); glisse(barre, 'Coût', Math.min(1, e.cout / e.budget));
    pose(h('div', { class: 'vue' },
      h('section', { class: 'scene' }, h('div', null, h('p', { class: 'hote' }, location.hostname), h('h1', { class: 'phrase' }, bel(phrase)), h('p', { class: 'sous' }, sous),
        h('div', { class: 'services' }, e.services.map((s) => h('span', { class: `service${s.ok ? '' : ' dort'}` }, ic(SERVICES[s.cle]), s.nom, !s.ok && ' en panne')))), diamant(Object.fromEntries(e.services.map((s) => [s.cle, s.ok])))),
      h('section', { class: 'bloc quatre' }, g(e.comptes == null ? '–' : n1('comptes', e.comptes), '', 'Comptes'), g(e.base ? n1('tables', e.base.tables) : '–', '', 'Tables'), g(...poids(e.base?.taille), 'Dans la base'), g(e.base ? nb(e.base.connexions) : '–', e.base ? `/ ${e.base.connexions_max}` : '', 'Connexions')),
      veille(e.veille), h('div', { class: 'cote' },
      h('section', { class: 'bloc cout' }, h('h2', null, 'Coût du mois'), e.cout ? [h('div', { class: 'chiffre' }, n1('prix', Number(ent)), h('sup', null, `,${dec} €`)), h('div', { class: 'jauge' }, barre), h('p', null, `sur ${nb(e.budget, 2)} € de budget`)] : h('p', null, 'Indiquez MILLIONS_COUT_MENSUEL dans le fichier .env')),
      h('section', { class: 'bloc charge' }, h('h2', null, 'Charge du serveur'), m('Mémoire', e.memoire.utilise / e.memoire.total, surGo(e.memoire)), m('Processeur', e.processeur.part, `${nb(e.processeur.part * 100)} % de ${e.processeur.coeurs} cœurs`), e.disque && m('Disque', e.disque.utilise / e.disque.total, surGo(e.disque))),
      h('section', { class: 'bloc sauv' }, h('h2', null, 'Dernière sauvegarde'), h('div', { class: 'chiffre' }, e.sauvegarde ? depuis(e.sauvegarde.date) : 'Aucune'), e.sauvegarde && h('p', null, `${poidsT(e.sauvegarde.taille)}, le ${quand(e.sauvegarde.date)}`), bt('Sauvegarder', 'archive', sauver)))));
    avant = v2;
  };
  await dessine(); tic = setInterval(() => dessine().catch(() => {}), 10000);
}
const sauver = essaie(async () => { await api('POST', 'sauvegardes'); dire('Sauvegarde lancée'); });

/* ---------- tables ---------- */
const NOUVELLE = `create table public.ma_table (
  id bigint generated always as identity primary key,
  nom text not null,
  cree_le timestamptz not null default now()
);
alter table public.ma_table enable row level security;`;
async function pageTables(pose, [schema, nom]) {
  const t = await api('GET', 'tables');
  const creer = bt('Nouvelle table', 'plus', () => { sessionStorage.sql = NOUVELLE; sessionStorage.ecriture = '1'; location.hash = '#/requetes'; }, 'noir');
  const modele = bt('Modèles', 'file', essaie(async () => {
    const l = await api('GET', 'modeles');
    const d = fenetre('Partir d’un modèle', h('div', { class: 'modeles' }, l.map((x) => h('section', null, h('h3', null, x.nom), h('p', null, x.texte), h('div', { class: 'boutons' },
      bt(x.pose ? 'En place' : 'Créer', x.pose ? 'check' : 'plus', essaie(async () => { await api('POST', `modeles/${x.cle}`); d.close(); dire(`${x.nom} : tables créées`); location.hash = `#/tables/public/${x.tables[0]}`; va(); }), x.pose ? 'gris' : 'noir'),
      bt('Voir le SQL', 'eye', () => { sessionStorage.sql = x.sql; d.close(); location.hash = '#/requetes'; }, 'gris'))))), { valider: 'Fermer', action: async () => {} });
    d.classList.add('large'); for (const [i, x] of l.entries()) if (x.pose) d.querySelectorAll('.modeles .bt:first-child')[i].disabled = true;
  }), 'gris');
  if (!t.length) { pose(tete('Tables', modele, creer), h('div', { class: 'bloc' }, vide('Pas encore de table', 'Créez la première, ou venez avec les vôtres, page Transfert'))); return; }
  const active = t.find((x) => x.schema === schema && x.nom === nom) || t[0];
  const zone = h('div', { class: 'bloc grille' });
  const menu = h('div', { class: 'bloc menu' }, t.map((x) => h('button', { type: 'button', 'aria-current': x === active ? 'true' : null, onclick: () => { location.hash = `#/tables/${u(x.schema)}/${u(x.nom)}`; } }, h('span', null, x.schema === 'public' ? x.nom : `${x.schema}.${x.nom}`), h('small', null, poidsT(x.taille)))));
  pose(tete('Tables', modele, creer), h('div', { class: 'deux' }, menu, zone));
  await grille(zone, active);
}
function etatAcces(t) {
  if (!t.api) return ['Fermée à l’API', 'lock', ''];
  if (!t.rls) return ['Ouverte à tous', 'lock-open', 'non'];
  return [t.regles ? `Protégée, ${t.regles} règle${t.regles > 1 ? 's' : ''}` : 'Protégée, sans règle', 'lock', 'ok'];
}
async function grille(zone, { schema, nom }) {
  const s = { page: 0, tri: '', sens: 'asc', colonne: '', texte: '' }; const base = `tables/${u(schema)}/${u(nom)}`;
  const charge = async () => {
    const t = await api('GET', `${base}?${new URLSearchParams(s)}`); s.colonne ||= (t.colonnes.find((c) => /text|char/.test(c.type)) || t.colonnes[0])?.nom || '';
    const [mot, icone, ton] = etatAcces(t); const cle = t.colonnes.some((c) => c.cle);
    const recharge = essaie(charge);
    const fiche = (l) => fenetre(l ? 'Modifier la ligne' : 'Ajouter une ligne', t.colonnes.filter((c) => !c.auto || l).map((c) => {
      const v = l ? l[t.colonnes.indexOf(c)] : null; const trop = v !== null && v.length > t.long;
      const facultatif = c.defaut ? `vide = ${c.defaut.slice(0, 32)}` : c.obligatoire ? '' : 'vide = null';
      if (c.type === 'boolean') return h('label', { class: 'c' }, h('span', null, c.nom, h('small', null, c.type)), h('select', { class: 'champ', name: c.nom }, [['', facultatif || 'choisir'], ['true', 'oui'], ['false', 'non']].map(([a, b]) => h('option', { value: a, selected: v === a }, b))));
      if (/json|text/.test(c.type) && !trop) return h('label', { class: 'c' }, h('span', null, c.nom, h('small', null, c.type)), h('textarea', { class: 'champ', name: c.nom, rows: '2', placeholder: facultatif }, v ?? ''));
      return champ(c.nom, c.nom, { value: trop ? 'Trop long : passez par les requêtes' : v ?? '', placeholder: facultatif, disabled: c.auto || trop }, c.type);
    }), {
      valider: l ? 'Enregistrer' : 'Ajouter',
      extra: (ferme) => l && rond('Supprimer la ligne', 'trash-2', () => { ferme(); confirme('Supprimer cette ligne ?', 'Elle disparaît tout de suite de la base.', 'Supprimer', async () => { await api('DELETE', base, { cle: cleDe(l) }); dire('Ligne supprimée'); await charge(); }); }),
      action: async (f) => {
        const valeurs = {};
        for (const c of t.colonnes) {
          if (!f.has(c.nom)) continue; const v = f.get(c.nom).replace(/\r\n/g, '\n'); const avant = l ? l[t.colonnes.indexOf(c)] : null;
          if (l ? v !== (avant ?? '') : v !== '') valeurs[c.nom] = v === '' && !(l && avant !== null && /text|char/.test(c.type) && c.obligatoire) ? null : v;
        }
        if (l && !Object.keys(valeurs).length) return;
        await api(l ? 'PATCH' : 'POST', base, { valeurs, cle: l && cleDe(l) }); dire(l ? 'Ligne modifiée' : 'Ligne ajoutée'); await charge();
      },
    });
    const cleDe = (l) => Object.fromEntries(t.colonnes.map((c, i) => [c, i]).filter(([c]) => c.cle).map(([c, i]) => [c.nom, l[i]]));
    const acces = () => (t.api
      ? confirme(`Fermer ${nom} à l’API ?`, 'Vos sites ne pourront plus lire ni écrire dans cette table. La clé secrète du serveur garde son accès.', 'Fermer', async () => { await api('POST', `acces/${u(schema)}/${u(nom)}`, { ouvrir: false }); await charge(); })
      : fenetre(`Ouvrir ${nom} à l’API ?`, h('p', null, 'La protection ligne par ligne est activée en même temps : tant que vous n’écrivez pas de règle, personne ne voit rien.'), { valider: 'Ouvrir', action: async () => { await api('POST', `acces/${u(schema)}/${u(nom)}`, { ouvrir: true }); await charge(); } }));
    const cherche = h('input', { class: 'champ', type: 'search', value: s.texte, placeholder: 'Chercher', 'aria-label': 'Chercher' });
    const max = Math.max(0, Math.ceil(t.total / t.par) - 1);
    zone.replaceChildren(
      h('div', { class: 'barre' }, h('h2', { class: 'nom' }, nom), h('button', { type: 'button', class: `puce ${ton}`, onclick: acces }, ic(icone), mot),
        h('form', { onsubmit: (e) => { e.preventDefault(); s.texte = cherche.value; s.page = 0; recharge(); } }, h('select', { class: 'champ', 'aria-label': 'Colonne', onchange: (e) => { s.colonne = e.target.value; } }, t.colonnes.map((c) => h('option', { value: c.nom, selected: c.nom === s.colonne }, c.nom))), cherche),
        bt('Ajouter', 'plus', () => fiche(null), 'gris')),
      h('div', { class: 'defile', tabindex: '0' }, h('table', null, h('thead', null, h('tr', null, t.colonnes.map((c) => h('th', { 'aria-sort': s.tri === c.nom ? (s.sens === 'asc' ? 'ascending' : 'descending') : null }, h('button', { type: 'button', onclick: () => { s.sens = s.tri === c.nom && s.sens === 'asc' ? 'desc' : 'asc'; s.tri = c.nom; s.page = 0; recharge(); } }, c.nom, h('small', null, c.type)))))),
        h('tbody', null, t.lignes.map((l) => h('tr', { class: cle ? 'clic' : '', tabindex: cle ? '0' : null, onclick: () => cle && fiche(l), onkeydown: (e) => { if (cle && e.key === 'Enter') fiche(l); } }, l.map((v, i) => h('td', { class: v === null ? 'nul' : /text|char/.test(t.colonnes[i].type) ? 't' : '' }, v === null ? 'null' : v.slice(0, 160))))))), !t.lignes.length && vide(s.texte ? 'Rien trouvé' : 'Table vide', s.texte ? 'Essayez une autre colonne' : 'Ajoutez une ligne pour commencer')),
      h('div', { class: 'pied' }, `${t.estime ? 'Environ ' : ''}${nb(t.total)} ligne${t.total > 1 ? 's' : ''}`, max > 0 && h('div', { class: 'fin' }, h('span', { class: 'puce' }, `${s.page + 1} / ${nb(max + 1)}`), h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page précédente', disabled: !s.page, onclick: () => { s.page--; recharge(); } }, ic('chevron-left')), h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page suivante', disabled: s.page >= max, onclick: () => { s.page++; recharge(); } }, ic('chevron-right')))));
  };
  await charge();
}

/* ---------- requêtes ---------- */
async function requetes(pose) {
  const zone = h('div', { class: 'resultat' });
  const texte = h('textarea', { spellcheck: 'false', placeholder: 'select * from public.ma_table limit 20;', 'aria-label': 'Requête SQL' }); texte.value = sessionStorage.sql || '';
  const ecrit = h('input', { type: 'checkbox', role: 'switch' }); ecrit.checked = sessionStorage.ecriture === '1'; delete sessionStorage.ecriture;
  const lancer = bt('Lancer', 'play', async () => {
    sessionStorage.sql = texte.value; lancer.disabled = true;
    try {
      const r = await api('POST', 'requete', { sql: texte.value, ecriture: ecrit.checked });
      zone.replaceChildren(h('div', { class: 'bloc grille' }, r.colonnes.length
        ? [h('div', { class: 'defile', tabindex: '0' }, h('table', null, h('thead', null, h('tr', null, r.colonnes.map((c) => h('th', null, h('span', null, c))))), h('tbody', null, r.lignes.map((l) => h('tr', null, l.map((v) => h('td', { class: v === null ? 'nul' : '' }, v === null ? 'null' : v.slice(0, 200)))))))), h('div', { class: 'pied' }, `${nb(r.total)} ligne${r.total > 1 ? 's' : ''} en ${r.ms} ms${r.total > r.lignes.length ? `, les ${r.lignes.length} premières sont affichées` : ''}`)]
        : h('div', { class: 'pied' }, ic('check'), `${r.commande || 'Fait'}${r.touchees != null ? `, ${nb(r.touchees)} ligne${r.touchees > 1 ? 's' : ''}` : ''} en ${r.ms} ms`)));
    } catch (e) {
      if (e.muet) return; zone.replaceChildren(h('div', { class: 'erreur', role: 'alert' }, e.message));
      if (e.position) { texte.focus(); texte.setSelectionRange(e.position - 1, e.position + 5); }
    } finally { lancer.disabled = false; }
  }, 'noir');
  texte.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); lancer.click(); } });
  pose(tete('Requêtes'), h('div', { class: 'console' }, texte, h('div', { class: 'barre' }, h('label', { class: 'bascule' }, ecrit, 'Autoriser l’écriture'), lancer)), zone);
  texte.focus();
}

/* ---------- comptes ---------- */
const figure = (courriel) => h('span', { class: 'initiale', 'aria-hidden': 'true' }, courriel?.[0] || '?');
async function comptes(pose, _, ici) {
  const s = { page: 0, texte: '' };
  const cherche = h('input', { class: 'champ', type: 'search', placeholder: 'Chercher un courriel', 'aria-label': 'Chercher un courriel' });
  const forme = h('form', { onsubmit: (e) => { e.preventDefault(); s.texte = cherche.value; s.page = 0; essaie(charge)(); } }, cherche); 
  const ajout = bt('Nouveau compte', 'plus', () => fenetre('Nouveau compte', [champ('courriel', 'Courriel', { type: 'email', required: true }), champ('motDePasse', 'Mot de passe', { type: 'password', required: true, minlength: '8', autocomplete: 'new-password' })], { valider: 'Créer', action: async (f) => { await api('POST', 'comptes', Object.fromEntries(f)); dire('Compte créé'); await charge(); } }), 'noir');
  const zone = h('div', { class: 'bloc liste' }); let pose1 = false;
  async function charge() {
    const r = await api('GET', `comptes?${new URLSearchParams(s)}`); if (!ici()) return;
    if (!pose1) { pose(tete('Comptes', forme, ajout), zone); pose1 = true; }
    const max = Math.ceil(r.total / 50) - 1;
    zone.replaceChildren(...(r.comptes.length ? r.comptes.map((c) => h('div', { class: 'ligne' }, figure(c.courriel), h('div', { class: 'qui' }, h('b', null, c.courriel), h('small', null, c.vu ? `Vu ${depuis(c.vu)}` : 'Jamais connecté')),
      c.bloque ? h('span', { class: 'puce non' }, 'Bloqué') : !c.confirme && h('span', { class: 'puce' }, 'À confirmer'), h('span', { class: 'puce' }, `Créé le ${new Date(c.cree).toLocaleDateString('fr-FR')}`),
      rond(c.bloque ? 'Débloquer' : 'Bloquer', c.bloque ? 'check' : 'ban', () => (c.bloque ? essaie(async () => { await api('PATCH', `comptes/${c.id}`, { bloque: false }); await charge(); })() : confirme(`Bloquer ${c.courriel} ?`, 'Cette personne ne pourra plus se connecter. Vous pourrez la débloquer.', 'Bloquer', async () => { await api('PATCH', `comptes/${c.id}`, { bloque: true }); await charge(); }))),
      rond('Supprimer', 'trash-2', () => confirme(`Supprimer ${c.courriel} ?`, 'Le compte est effacé pour de bon, sans retour possible.', 'Supprimer', async () => { await api('DELETE', `comptes/${c.id}`); dire('Compte supprimé'); await charge(); })))) : [vide(s.texte ? 'Personne à ce nom' : 'Aucun compte', s.texte ? 'Vérifiez l’orthographe du courriel' : 'Ils apparaissent ici dès la première inscription')]),
    ...(max > 0 ? [h('div', { class: 'pied' }, `${nb(r.total)} comptes`, h('div', { class: 'fin' }, h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page précédente', disabled: !s.page, onclick: () => { s.page--; essaie(charge)(); } }, ic('chevron-left')), h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page suivante', disabled: s.page >= max, onclick: () => { s.page++; essaie(charge)(); } }, ic('chevron-right'))))] : []));
  }
  await charge();
}

/* ---------- fichiers ---------- */
async function fichiers(pose, [seau, ...dossier], ici) {
  const seaux = await api('GET', 'fichiers');
  const nouveau = bt('Nouvel espace', 'folder-plus', () => fenetre('Nouvel espace', [champ('nom', 'Nom', { required: true, pattern: '[a-z0-9][a-z0-9_\\-]{1,60}', placeholder: 'modeles-3d', title: 'Minuscules, chiffres et tirets' }), h('label', { class: 'bascule' }, h('input', { type: 'checkbox', name: 'public', role: 'switch' }), 'Public : tout le monde peut voir les fichiers')], { valider: 'Créer', action: async (f) => { await api('POST', 'fichiers', { nom: f.get('nom'), public: f.has('public') }); location.hash = `#/fichiers/${u(f.get('nom'))}`; va(); } }), seaux.length ? '' : 'noir');
  if (!seaux.length) { pose(tete('Fichiers', nouveau), h('div', { class: 'bloc' }, vide('Aucun espace de rangement', 'Créez-en un pour vos images et vos modèles 3D'))); return; }
  const b = seaux.find((x) => x.nom === seau) || seaux[0]; const dans = dossier.join('/'); const lien = (d) => `#/fichiers/${[b.nom, ...d].map(u).join('/')}`;
  const { adresse } = await api('GET', 'branchement');
  const choix = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => envoie([...choix.files]) });
  const zone = h('div', { class: 'bloc liste', ondragover: (e) => { e.preventDefault(); zone.classList.add('depot'); }, ondragleave: () => zone.classList.remove('depot'), ondrop: (e) => { e.preventDefault(); zone.classList.remove('depot'); envoie([...e.dataTransfer.files]); } });
  const envoie = essaie(async (liste) => { for (const [i, f] of liste.entries()) { dire(`Envoi ${i + 1} sur ${liste.length} : ${f.name}`); await api('POST', `fichiers/${u(b.nom)}?chemin=${u([...dossier, f.name].join('/'))}`, f); } dire(`${liste.length} fichier${liste.length > 1 ? 's envoyés' : ' envoyé'}`); await charge(); });
  async function charge() {
    const l = await api('GET', `fichiers/${u(b.nom)}?dans=${u(dans)}`); if (!ici()) return;
    zone.replaceChildren(...[dossier.length > 0 && h('div', { class: 'fil' }, [b.nom, ...dossier].map((x, i) => [i > 0 && ic('chevron-right'), h('button', { type: 'button', onclick: () => { location.hash = lien(dossier.slice(0, i)); } }, x)])),
      ...(l.length ? l.map((f) => { const p = [...dossier, f.nom]; const pub = `${adresse}/storage/v1/object/public/${[b.nom, ...p].map(u).join('/')}`; return h('div', { class: 'ligne' }, h('span', { class: `type${f.dossier ? ' d' : ''}` }, ic(f.dossier ? 'folder' : 'file')),
        f.dossier ? h('button', { type: 'button', class: 'qui', onclick: () => { location.hash = lien(p); } }, h('b', null, f.nom), h('small', null, 'Dossier')) : h('div', { class: 'qui' }, h('b', null, f.nom), h('small', null, `${poidsT(f.taille)}, ${quand(f.date)}`)),
        !f.dossier && b.public && rond('Copier le lien', 'copy', copie(pub)), !f.dossier && rond('Supprimer', 'trash-2', () => confirme(`Supprimer ${f.nom} ?`, 'Le fichier est effacé pour de bon. Les pages qui l’utilisent ne le trouveront plus.', 'Supprimer', async () => { await api('DELETE', `fichiers/${u(b.nom)}?chemin=${u(p.join('/'))}`); dire('Fichier supprimé'); await charge(); }))); }) : [vide('Rien ici', 'Glissez vos fichiers dans ce cadre')])].filter(Boolean));
  }
  pose(tete('Fichiers', nouveau, bt('Envoyer', 'upload', () => choix.click(), 'noir')), choix, h('div', { class: 'seaux' }, seaux.map((x) => h('button', { type: 'button', class: 'bt', 'aria-current': x === b ? 'true' : null, onclick: () => { location.hash = `#/fichiers/${u(x.nom)}`; } }, ic(x.public ? 'lock-open' : 'lock'), x.nom))), zone);
  await charge();
}

/* ---------- sauvegardes ---------- */
async function sauvegardes(pose, _, ici) {
  const zone = h('div'); let avant = false;
  const go = bt('Sauvegarder maintenant', 'archive', essaie(async () => { await api('POST', 'sauvegardes'); await charge(); }), 'noir');
  async function charge() {
    const r = await api('GET', 'sauvegardes'); if (!ici()) return;
    go.disabled = r.enCours; if (avant && !r.enCours && !r.erreur) dire('Sauvegarde terminée'); avant = r.enCours;
    zone.replaceChildren(...[r.erreur && h('div', { class: 'erreur' }, r.erreur), h('div', { class: 'bloc liste' }, r.enCours && h('div', { class: 'ligne' }, h('span', { class: 'type d' }, ic('refresh-cw')), h('div', { class: 'qui' }, h('b', null, 'Sauvegarde en cours'), h('small', null, 'Vous pouvez quitter cette page'))),
      r.liste.map((s) => h('div', { class: 'ligne' }, h('span', { class: 'type' }, ic('archive')), h('div', { class: 'qui' }, h('b', null, quand(s.date)), h('small', null, `${poidsT(s.taille)}, ${depuis(s.date)}`)), h('a', { class: 'bt rond gris', href: `/api/sauvegardes/${u(s.nom)}`, download: s.nom, 'aria-label': 'Télécharger', title: 'Télécharger' }, ic('download')))), !r.liste.length && !r.enCours && vide('Aucune sauvegarde', 'La première part dans quelques minutes, ou tout de suite avec le bouton'))].filter(Boolean));
  }
  await charge(); pose(tete('Sauvegardes', go), zone); tic = setInterval(() => charge().catch(() => {}), 4000);
}

/* ---------- transfert ---------- */
const PAS = [['sauvegarde', 'Sauvegarde'], ['structure', 'Structure'], ['donnees', 'Données'], ['fichiers', 'Fichiers']];
async function transfert(pose, _, ici) {
  let montre = '';
  const formulaire = () => {
    const adresse = champ('adresse', 'Adresse du projet', { type: 'url', placeholder: 'https://xxxx.supabase.co' }); const err = h('p', { class: 'erreur', hidden: true, role: 'alert' }); const ok = h('button', { class: 'bt noir' }, ic('download'), 'Transférer');
    const base = champ('base', 'Adresse de la base', { type: 'password', required: true, placeholder: 'postgresql://postgres.xxxx:mot-de-passe@…', spellcheck: 'false', oninput: (e) => { const r = /postgres\.([a-z0-9]{15,25}):|@db\.([a-z0-9]{15,25})\.supabase/.exec(e.target.value); if (r) adresse.querySelector('input').value = `https://${r[1] || r[2]}.supabase.co`; } });
    return h('section', { class: 'bloc venir' }, h('form', { onsubmit: async (e) => { e.preventDefault(); ok.disabled = true; err.hidden = true; const f = new FormData(e.target); try { await api('POST', 'transfert', { base: f.get('base'), cle: f.get('cle'), adresse: f.get('adresse'), garder: f.has('garder') }); await charge(); } catch (x) { if (!x.muet) { err.textContent = x.message; err.hidden = false; } } finally { ok.disabled = false; } } },
      base, h('p', null, 'Dans Supabase : bouton Connect, puis Session pooler. Mettez votre mot de passe dedans'),
      champ('cle', 'Clé secrète', { type: 'password', placeholder: 'sb_secret_…' }), h('p', null, 'Pour copier aussi les fichiers. Dans Supabase : Project Settings, API Keys'), adresse,
      h('label', { class: 'bascule' }, h('input', { type: 'checkbox', name: 'garder', role: 'switch' }), 'Garder ma version si une ligne existe des deux côtés'), err, h('div', { class: 'boutons' }, ok)));
  };
  const avance = (e) => {
    const ou = e.etape === 'ok' ? 3 : e.etape === 'finition' ? 2 : Math.max(0, PAS.findIndex((x) => x[0] === e.etape)); const f = e.fichiers; const [fait, total] = ou === 3 ? [f?.fait || 0, f?.total || 0] : [e.fait || 0, e.total || 0];
    return h('section', { class: 'scene seul' }, diamant(), h('h1', { class: 'phrase' }, bel('Ça *arrive*')), h('p', { class: 'sous', role: 'status' }, ou === 2 && e.message ? `Table ${fait + 1} sur ${total} : ${e.message}` : ou === 3 ? `${nb(fait)} fichiers sur ${nb(total)}` : ['Votre base Millions est sauvegardée d’abord', 'Tables, règles et fonctions', 'On vérifie les compteurs'][ou]),
      h('div', { class: 'pas' }, PAS.map(([, nom], i) => h('div', { class: i > ou ? 'dort' : i === ou ? 'marche' : '' }, nom))), h('p', { class: 'sous' }, 'Vous pouvez quitter cette page. Supabase est seulement lu, rien n’y change'));
  };
  const bilan = (e) => {
    const lues = e.tables.reduce((a, t) => a + t.lues, 0); const soucis = e.tables.filter((t) => t.absentes || t.note); const f = e.fichiers || {}; const mauvais = e.etape === 'erreur';
    const pbF = f.etat === 'rate' ? `Fichiers non copiés : ${f.message}` : f.etat === 'coupe' ? 'Copie des fichiers interrompue, relancez le transfert' : f.rates?.length ? `${f.rates.length} fichiers ratés, relancez le transfert` : '';
    return [h('section', { class: `recu${mauvais || soucis.length || pbF ? ' reste' : ''}` }, h('h2', null, mauvais ? 'Transfert arrêté' : soucis.length || pbF ? 'Presque tout est là' : 'Tout est là'), h('p', null, mauvais ? e.message : `${nb(lues)} lignes dans ${nb(e.tables.length)} tables${f.etat === 'fini' ? `, ${nb(f.total)} fichiers` : ''}`)),
      pbF && h('div', { class: 'erreur' }, pbF, f.rates?.length ? h('pre', null, f.rates.slice(0, 20).join('\n')) : null),
      soucis.length > 0 && h('div', { class: 'bloc liste' }, soucis.map((t) => h('div', { class: 'ligne' }, h('span', { class: 'type d' }, ic('table-2')), h('div', { class: 'qui' }, h('b', null, t.nom), h('small', null, [t.note, t.absentes > 0 && `${nb(t.absentes)} lignes sur ${nb(t.lues)} n’ont pas pu entrer, une autre ligne d’ici a déjà cette valeur`].filter(Boolean).join('. ')))))),
      e.remarques?.length > 0 && h('div', { class: 'bloc' }, h('h2', null, 'À regarder'), h('pre', null, e.remarques.join('\n')))];
  };
  async function charge() {
    const e = await api('GET', 'transfert'); if (!ici()) return; const cle = e.enCours ? JSON.stringify(e) : `fini${e.etape}`; if (cle === montre) return; const neuf = !montre.startsWith('{') || !e.enCours; montre = cle;
    if (e.enCours) { const s = avance(e); if (!neuf) { $('.scene .sous').textContent = s.querySelector('.sous').textContent; if ($('.pas')?.innerText !== s.querySelector('.pas').innerText || $('.marche')?.textContent !== s.querySelector('.marche').textContent) $('.pas').replaceWith(s.querySelector('.pas')); return; } pose(tete('Transfert'), s); return; }
    pose(tete('Transfert'), e.etape && h('div', { class: 'pile bilan' }, bilan(e)), h('div', { class: 'etapes' }, formulaire(), h('div', { class: 'pile' }, h('section', { class: 'arrive' }, h('h2', null, bel(e.etape ? 'Encore *une fois ?*' : 'Venez *avec tout*')), h('p', null, e.etape ? 'Relancez quand vous voulez : seuls les ajouts et les changements arrivent, rien n’est doublé' : 'Tables, données, règles, fonctions SQL, comptes avec leurs mots de passe, et fichiers'), diamant()),
      h('section', { class: 'bloc' }, h('h2', null, 'Rien n’est supprimé'), h('p', null, 'Supabase est seulement lu. Ici, on ajoute et on met à jour. Une sauvegarde part avant de commencer'), h('h2', null, 'À refaire à la main'), h('p', null, 'Les Edge Functions, la connexion avec Google ou GitHub, les tâches planifiées et les secrets du Vault')))));
  }
  await charge(); tic = setInterval(() => charge().catch(() => {}), 1500);
}

/* ---------- branchement ---------- */
async function branchement(pose) {
  const b = await api('GET', 'branchement');
  const cle = (v) => h('div', { class: 'cle' }, h('code', null, v), rond('Copier', 'copy', copie(v), 'noir'));
  const code = `import { createClient } from '@supabase/supabase-js'

const millions = createClient(
  '${b.adresse}',
  '${b.clePublique}'
)

const { data } = await millions.from('ma_table').select()`;
  const secret = h('div', null, bt('Afficher la clé', 'eye', essaie(async () => { const r = await api('POST', 'branchement'); secret.replaceChildren(cle(r.cleSecrete)); }), 'noir'));
  const adresseMcp = `${location.origin}/mcp`; const commande = (j) => `claude mcp add --transport http millions ${adresseMcp} --header "Authorization: Bearer ${j}"`;
  const jeton = h('div', null, bt('Afficher la commande', 'eye', essaie(async () => { const r = await api('POST', 'branchement/mcp'); jeton.replaceChildren(cle(commande(r.jeton))); }), 'noir'));
  const claude = h('section', { class: 'claude' }, h('div', null, h('h2', null, bel('Votre IA sait tout, *avant vous*')), h('p', null, b.mcp ? `Branchez Claude : à chaque discussion, il lit d’abord le bilan du serveur et vous dit ce qui cloche, avec le remède. ${b.mcpEcrit ? 'Il peut lire et modifier la base.' : 'Il peut lire, jamais modifier.'} La commande contient un jeton : gardez-la pour vous` : 'L’accès est coupé. Ajoutez MILLIONS_MCP_JETON dans le fichier .env pour l’ouvrir'), b.mcp && jeton),
    h('div', { class: 'bulles', 'aria-hidden': 'true' }, h('div', { class: 'bulle moi' }, 'On en est où ?'), h('div', { class: 'reponse' }, marque(), h('div', { class: 'bulle' }, 'Tout tourne. Un point à régler : la table devis est ouverte à tout Internet. Je vous donne la correction ?'))));
  pose(tete('Branchement'), claude, h('div', { class: 'etapes' }, h('div', { class: 'pile' },
    h('section', { class: 'bloc' }, h('h2', null, 'Votre adresse'), h('p', null, 'À mettre à la place de l’ancienne adresse Supabase, partout dans vos sites'), cle(b.adresse), h('h2', null, 'Clé publique'), h('p', null, 'Elle peut aller dans le code de vos pages'), cle(b.clePublique)),
    h('section', { class: 'bloc' }, h('h2', null, 'Clé secrète'), h('p', null, 'Elle ouvre tout, sans aucune règle. Gardez-la sur un serveur, jamais dans une page'), secret)),
  h('div', { class: 'pile' }, b.studio && h('section', { class: 'bloc' }, h('h2', null, 'Studio'), h('p', null, 'Le tableau de bord de Supabase, sur votre serveur. Son nom et son mot de passe sont dans le fichier .env, lignes DASHBOARD_'), h('div', { class: 'boutons' }, h('a', { class: 'bt noir', href: b.studio, target: '_blank', rel: 'noopener' }, ic('table-2'), 'Ouvrir Studio'))), h('section', { class: 'bloc' }, h('h2', null, 'Dans votre code'), h('p', null, 'La bibliothèque reste la même : seules l’adresse et la clé changent'), h('pre', null, h('code', null, code)), h('div', { class: 'boutons' }, bt('Copier le code', 'copy', copie(code), 'gris'))))));
}

addEventListener('hashchange', va);
va();
