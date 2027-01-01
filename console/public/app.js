import { diamant, marque, SERVICES } from './diamant.js';
import { $, h, nb } from './outils.js';
import { ic, pose as change } from './icones.js';
import { editeur } from './editeur.js';
import { carte } from './carte.js';
import { activite } from './courbe.js';

/* ---------- petits outils ---------- */
/** « Tout *roule* » : le mot entre étoiles passe en gris. */
const bel = (t) => t.split('*').map((x, i) => (i % 2 ? h('em', null, x) : x));
const bt = (texte, icone, onclick, classe = '', plus = {}) => h('button', { type: 'button', class: `bt ${classe}`, onclick, ...plus }, icone && ic(icone), texte);
const rond = (nom, icone, onclick, classe = 'gris') => h('button', { type: 'button', class: `bt rond ${classe}`, 'aria-label': nom, title: nom, onclick }, ic(icone));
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
function dire(t) { const m = $('#mot'); if (m.showPopover) { if (m.matches(':popover-open')) m.hidePopover(); m.showPopover(); } /* au-dessus des fenêtres ouvertes */ m.textContent = t; m.classList.add('la'); clearTimeout(minuterie); minuterie = setTimeout(() => m.classList.remove('la'), 3200); }
async function api(methode, chemin, corps) {
  const brut = corps instanceof File;
  const r = await fetch(`/api/${chemin}`, { signal: brut ? undefined : AbortSignal.timeout(60000), method: methode, headers: { 'x-millions': '1', ...(corps && !brut ? { 'content-type': 'application/json' } : {}) }, body: corps ? (brut ? corps : JSON.stringify(corps)) : undefined }).catch(() => { throw new Error('Le serveur ne répond pas.'); });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && !['entree', 'invitation'].includes(chemin)) { entree(); throw Object.assign(new Error('Session terminée.'), { muet: true }); }
  if (!r.ok) throw Object.assign(new Error(d.erreur || 'Le serveur ne répond pas.'), { position: d.position });
  return d;
}
const essaie = (f) => async (...a) => { try { return await f(...a); } catch (e) { if (!e.muet) dire(e.message); } };
const copie = (t) => essaie(async (e) => {
  const b = e?.currentTarget; await navigator.clipboard.writeText(t); dire('Copié'); const s = b?.querySelector('.i'); if (!s || b.dataset.fait) return;
  const icone = /i-([\w-]+)/.exec(s.getAttribute('class'))[1]; b.dataset.fait = '1'; change(s, 'check'); setTimeout(() => { change(s, icone); delete b.dataset.fait; }, 1600);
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
/** Fiche ouverte sur le côté : la table reste visible derrière. */
const tiroir = (...a) => { const d = fenetre(...a); d.classList.add('tiroir'); return d; };
const confirme = (titre, texte, valider, action) => fenetre(titre, h('p', null, texte), { valider, danger: true, action });
const champ = (nom, etiquette, props = {}, note) => h('label', { class: 'c' }, h('span', null, etiquette, note && h('small', null, note)), h('input', { class: 'champ', name: nom, autocomplete: 'off', ...props }));

/* ---------- ossature ---------- */
const PAGES = [['', 'Vue d’ensemble', 'house', vue], ['tables', 'Tables', 'table-2', pageTables], ['schema', 'Schéma', 'schema', pageSchema], ['requetes', 'Requêtes', 'square-terminal', requetes], ['comptes', 'Comptes', 'users', comptes], ['fichiers', 'Fichiers', 'folder', fichiers], ['sauvegardes', 'Sauvegardes', 'archive', sauvegardes], ['transfert', 'Transfert', 'download', transfert, 3], ['commandes', 'Commandes', 'star', pageCommandes], ['branchement', 'Branchement', 'plug', branchement], ['projets', 'Projets', 'projets', pageProjets, 3], ['equipe', 'Équipe', 'equipe', pageEquipe, 3], ['reglages', 'Réglages', 'reglages', pageReglages, 3]];
/** La personne qui regarde, et jusqu'où vont ses droits. Le serveur refuse de toute façon : ici, on ne montre que ce qui sert. */
let moi = null; const peut = (n) => (moi?.rang ?? 0) >= n; const si = (n, x) => (peut(n) ? x : null);
const mesPages = () => PAGES.filter((x) => peut(x[4] ?? 1) && (x[0] !== 'projets' || moi.projets));
let tic; let tour = 0;
async function va() {
  clearInterval(tic); const n = ++tour; if (location.pathname === '/invitation') { await invitation(); return; }
  if (!moi) { try { moi = await api('GET', 'moi'); } catch (e) { if (!e.muet) { await new Promise((ok) => { setTimeout(ok, 2000); }); if (n === tour) va(); } return; } if (n !== tour) return; }
  if (location.pathname === '/autoriser') { await accord(); return; }
  const [page, ...suite] = location.hash.slice(2).split('/').map(decodeURIComponent);
  const p = mesPages().find((x) => x[0] === page) || PAGES[0];
  let main = $('main');
  if (!main) {
    main = h('main');
    $('#app').replaceChildren(h('div', { class: 'cadre' }, h('nav', { 'aria-label': 'Pages' }, h('div', { class: 'logo' }, marque(), 'Millions'), h('button', { type: 'button', class: 'chercher', onclick: palette, 'aria-label': 'Chercher partout' }, ic('search'), h('span', null, 'Chercher'), h('kbd', null, TOUCHE)), h('i', { class: 'curseur', 'aria-hidden': 'true' }),
      mesPages().map(([c, nom, i]) => h('a', { href: `#/${c}`, 'data-p': c, 'aria-label': nom, title: nom }, ic(i), h('span', null, nom))),
      h('button', { type: 'button', class: 'bas theme', onclick: bascule }, ic(sombre() ? 'sun' : 'moon'), h('span', null, sombre() ? 'Clair' : 'Sombre')),
      moi.id && h('button', { type: 'button', class: 'moi', onclick: monAcces, title: 'Votre accès' }, ic('users'), h('span', null, moi.nom)),
      h('button', { type: 'button', class: 'sortie', onclick: essaie(async () => { await api('POST', 'sortie'); entree(); }) }, ic('log-out'), 'Sortir')), main));
  }
  for (const a of document.querySelectorAll('nav a')) a.dataset.p === p[0] ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  document.title = `${p[1]} · Millions`; glisseur();
  let neuf = true; const attente = setTimeout(() => { if (n === tour && neuf) main.replaceChildren(h('div', { class: 'tete' }, h('h1', null, p[1])), squelette()); }, 160); // seulement si le serveur tarde
  const pose = (...x) => { if (n !== tour) return; clearTimeout(attente); garde(main, () => main.replaceChildren(...x.flat().filter(Boolean))); if (!neuf) main.classList.remove('entre'); else { neuf = false; main.classList.remove('entre'); void main.offsetWidth; main.classList.add('entre'); } };
  p[3](pose, suite, () => n === tour).catch((e) => { if (!e.muet) pose(tete(p[1]), h('div', { class: 'erreur' }, e.message)); });
}
/** Redessine une zone sans faire perdre sa place à qui s'y promène au clavier. */
const FOYERS = 'a,button,input,select,textarea,summary,[tabindex]';
function garde(zone, f) {
  const a = document.activeElement; const pareils = () => [...zone.querySelectorAll(FOYERS)].filter((x) => x.tagName === a.tagName && x.className === a.className); const dit = (x) => x.getAttribute('aria-label') || x.closest('[data-cle]')?.dataset.cle || x.textContent;
  const i = a && zone.contains(a) ? pareils().indexOf(a) : -1; f();
  if (i >= 0 && !zone.contains(document.activeElement)) { const l = pareils(); (l.find((x) => dit(x) === dit(a)) || l[i])?.focus({ preventScroll: true }); }
}
/** Quelqu'un est en train de sélectionner du texte ici : on ne lui retire pas sous la main. */
const lit = () => { const s = getSelection(); return !!s && !s.isCollapsed && !!$('main')?.contains(s.anchorNode); };
const squelette = () => h('div', { class: 'bloc squelette', 'aria-hidden': 'true' }, [62, 88, 74, 91, 68, 80].map((x) => { const i = h('i'); i.style.width = `${x}%`; return i; }));
/** Le fond clair de la page choisie glisse d'un lien à l'autre. */
function glisseur() { const a = $('nav a[aria-current]'); const c = $('.curseur'); if (!a || !c) return; const neuf = !c.style.width; if (neuf) c.style.transition = 'none'; c.style.width = `${a.offsetWidth}px`; c.style.height = `${a.offsetHeight}px`; c.style.transform = `translate(${a.offsetLeft}px,${a.offsetTop}px)`; if (neuf) { void c.offsetWidth; c.style.transition = ''; } }
addEventListener('resize', glisseur);
const sombre = () => document.documentElement.dataset.theme === 'sombre';
function bascule() {
  const f = () => { const s = !sombre(); document.documentElement.dataset.theme = s ? 'sombre' : 'clair'; localStorage.setItem('theme', s ? 'sombre' : 'clair'); const b = $('.theme'); if (b) { change($('.i', b), s ? 'sun' : 'moon'); $('span', b).textContent = s ? 'Clair' : 'Sombre'; } };
  if (document.startViewTransition && !calme.matches) document.startViewTransition(f); else f();
}

/* ---------- chercher partout ---------- */
const TOUCHE = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'; let connues = null;
const apprends = async () => { connues = await api('GET', 'carte'); return connues; };
const plat = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function palette() {
  if ($('dialog.palette') || $('.entree')) return; const va2 = (x) => () => { location.hash = x; };
  const pages = mesPages().map(([c, nom, i]) => [nom, 'Page', i, va2(`#/${c}`)]);
  const actions = [peut(2) && ['Nouvelle table', 'Créer', 'plus', () => nouvelleTable()], ['Nouvelle requête', 'Créer', 'square-terminal', () => { retiens(sessionStorage.sql); sessionStorage.sql = ''; location.hash = '#/requetes'; if ($('.editeur')) va(); }], peut(2) && ['Sauvegarder maintenant', 'Agir', 'archive', sauver], moi.id && ['Changer mon mot de passe', 'Agir', 'lock', monAcces], [sombre() ? 'Passer en clair' : 'Passer en sombre', 'Agir', sombre() ? 'sun' : 'moon', bascule], ['Copier l’adresse du serveur', 'Agir', 'copy', essaie(async () => { const b = await api('GET', 'branchement'); await navigator.clipboard.writeText(b.adresse); dire('Adresse copiée'); })], ['Sortir', 'Agir', 'log-out', essaie(async () => { await api('POST', 'sortie'); entree(); })]].filter(Boolean);
  const tables = () => (connues || []).flatMap((t) => [[t.schema === 'public' ? t.nom : `${t.schema}.${t.nom}`, 'Table', 'table-2', va2(`#/tables/${u(t.schema)}/${u(t.nom)}`)]]);
  const colonnes = () => (connues || []).flatMap((t) => t.colonnes.map((c) => [c.nom, `Colonne de ${t.nom}`, 'columns', va2(`#/tables/${u(t.schema)}/${u(t.nom)}`)]));
  let vus = []; let ici = 0; const liste = h('div', { class: 'trouves', role: 'listbox' }); const lance = (x) => { d.close(); x[3](); };
  const champ2 = h('input', { type: 'text', placeholder: 'Une page, une table, une colonne, une action', 'aria-label': 'Chercher partout', autocomplete: 'off', spellcheck: 'false', oninput: () => { ici = 0; trie(); } });
  const marqueLa = () => [...liste.querySelectorAll('button')].forEach((b, i) => { b.setAttribute('aria-selected', i === ici); if (i === ici) b.scrollIntoView({ block: 'nearest' }); });
  const trie = () => {
    const q = plat(champ2.value.trim()); const note = (x) => { const n = plat(x[0]); return n === q ? 0 : n.startsWith(q) ? 1 : n.split(/[\s_.-]/).some((m) => m.startsWith(q)) ? 2 : n.includes(q) ? 3 : 9; };
    vus = q ? [...pages, ...tables(), ...actions, ...colonnes()].map((x, i) => [note(x), i, x]).filter((x) => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 9).map((x) => x[2]) : matchMedia('(max-width:760px)').matches ? [...pages, ...actions] : [...actions.slice(0, 3), ...tables().slice(0, 5), ...pages.slice(0, 4)];
    liste.replaceChildren(...(vus.length ? vus.map((x, i) => h('button', { type: 'button', role: 'option', onclick: () => lance(x), onfocus: () => { if (ici !== i) { ici = i; marqueLa(); } }, onpointermove: () => { if (ici !== i) { ici = i; marqueLa(); } } }, ic(x[2]), h('b', null, x[0]), h('small', null, x[1]))) : [h('p', null, 'Rien à ce nom')])); marqueLa();
  };
  const d = h('dialog', { class: 'palette', 'aria-label': 'Chercher partout', onclose: () => d.remove(), onclick: (e) => { if (e.target === d) d.close(); }, onkeydown: (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ici = (ici + (e.key === 'ArrowDown' ? 1 : vus.length - 1)) % Math.max(1, vus.length); marqueLa(); } else if (e.key === 'Enter' && vus[ici]) { e.preventDefault(); lance(vus[ici]); } } }, h('label', null, ic('search'), champ2, h('kbd', null, 'Échap')), liste);
  document.body.append(d); d.showModal(); trie(); apprends().then(trie, () => {});
}
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); const p = $('dialog.palette'); if (p) p.close(); else if (!$('dialog[open]')) palette(); } });
const tete = (titre, ...fin) => h('div', { class: 'tete' }, h('h1', null, titre), fin.length ? h('div', { class: 'fin' }, fin) : null);
const vide = (titre, texte) => h('div', { class: 'vide' }, h('h2', null, titre), h('p', null, texte));

async function entree() {
  clearInterval(tic); tour++; dernier = null; connues = null; moi = null; for (const d of document.querySelectorAll('dialog')) d.remove();
  const err = h('p', { class: 'erreur', hidden: true, role: 'alert' }); const nom = h('input', { class: 'champ', type: 'text', name: 'n', placeholder: 'Nom, vide pour le propriétaire', 'aria-label': 'Votre nom. Le propriétaire le laisse vide', autocomplete: 'username', hidden: true }); api('GET', 'entree').then((r) => { nom.hidden = !r.equipe; }, () => {});
  $('#app').replaceChildren(h('div', { class: 'entree' },
    h('form', { onsubmit: async (e) => { e.preventDefault(); try { await api('POST', 'entree', { nom: nom.value, motDePasse: new FormData(e.target).get('m') }); $('#app').replaceChildren(); va(); } catch (x) { err.textContent = x.message; err.hidden = false; if (!calme.matches) $('.entree .champ[type=password]').animate([0, -8, 8, -5, 5, 0].map((d) => ({ transform: `translateX(${d}px)` })), { duration: 360 }); } } },
      diamant(), h('h1', null, bel('Chez vous, *pas chez eux*')), h('p', null, location.pathname === '/autoriser' ? 'Entrez d’abord, puis vous direz oui ou non' : 'Votre base, vos comptes et vos fichiers, sur votre serveur'), nom, h('input', { class: 'champ', type: 'password', name: 'm', placeholder: 'Mot de passe', 'aria-label': 'Mot de passe', autocomplete: 'current-password', required: true, autofocus: true }), err, h('button', { class: 'bt noir' }, 'Ouvrir la console'))));
}

/* ---------- veille ---------- */
const GRAVITE = { urgent: ['triangle-alert', 'u'], attention: ['eye', 'a'], conseil: ['check', ''] };
function veille(v) {
  const l = v.problemes; const forts = l.filter((x) => x.gravite !== 'conseil').length;
  return h('section', { class: 'bloc veille' }, h('h2', null, l.length ? (forts ? `${forts} chose${forts > 1 ? 's' : ''} à régler` : `${l.length} conseil${l.length > 1 ? 's' : ''}`) : 'Rien à signaler'),
    h('p', { class: 'note' }, v.examine ? `Dernier passage ${depuis(new Date(v.examine))}. ${!v.alerte ? 'Personne n’est prévenu hors d’ici : ajoutez MILLIONS_ALERTE_URL avec « millions reglages »' : v.alerte.ok ? 'Les alertes partent aussi dehors' : 'La dernière alerte n’est pas partie : vérifiez MILLIONS_ALERTE_URL'}` : 'Premier passage dans quelques secondes'),
    l.map((x) => h('details', { class: `ligne ${GRAVITE[x.gravite][1]}`, 'data-cle': x.cle, open: ouvertes.has(x.cle), ontoggle: (e) => { e.target.open ? ouvertes.add(x.cle) : ouvertes.delete(x.cle); } }, h('summary', null, h('span', { class: 'type' }, ic(GRAVITE[x.gravite][0])), h('b', null, courbe(x.titre)), h('small', null, depuis(x.depuis))), h('p', null, courbe(x.detail)), h('code', null, x.remede))),
    v.journal.length > 0 && h('div', { class: 'journal' }, h('h3', null, 'Dernièrement'), v.journal.map((x) => h('div', null, h('small', null, quand(x.quand)), h('span', null, `${x.quoi === 'réglé' ? 'Réglé : ' : ''}${courbe(x.titre)}`)))));
}
const ouvertes = new Set(); const courbe = (t) => t.replaceAll("'", '’');

/* ---------- vue d'ensemble ---------- */
let dernier = null; // le dernier état reçu s'affiche tout de suite au retour sur la page, puis s'actualise
async function vue(pose, _, ici) {
  const courbe24 = activite(); const mesure = () => api('GET', 'activite').then((r) => { if (ici()) courbe24.mets(r.points); }, () => {});
  let pierre = null; let etatPierre = ''; const taille = (etats) => { const x = JSON.stringify(etats); if (x !== etatPierre) { etatPierre = x; pierre = diamant(etats); } return pierre; };
  let avant = null; // valeurs déjà affichées : au rafraîchissement, seuls les nombres qui changent bougent
  const dessine = async (e) => {
    if (!e) { e = await api('GET', 'etat'); dernier = e; } if (!ici()) return;
    const bas = e.services.filter((s) => !s.ok); const [ent, dec] = e.cout.toFixed(2).split('.'); const a = avant || {}; const v2 = {};
    const phrase = bas.length > 1 ? `${bas.length} services *en panne*` : bas.length ? `${bas[0].nom} *en panne*` : e.alertes.length || e.veille.problemes.some((x) => x.gravite === 'urgent') ? 'À *surveiller*' : 'Tout *roule*';
    const forts = e.veille.problemes.filter((x) => x.gravite !== 'conseil').length;
    const sous = bas.length ? `${bas.map((s) => s.nom).join(', ')} ne ${bas.length > 1 ? 'répondent' : 'répond'} plus. Sur le serveur, tapez : millions` : e.alertes.length ? `${e.alertes.join('. ')}.` : `Les ${e.services.length} services répondent${forts ? `. ${forts} chose${forts > 1 ? 's' : ''} à régler plus bas` : ''}`;
    const glisse = (i, nom, x) => { v2[nom] = x; i.style.transform = `translateX(${(x - 1) * 100}%)`; if (!calme.matches && a[nom] !== x) i.animate([{ transform: `translateX(${((a[nom] ?? 0) - 1) * 100}%)` }, { transform: `translateX(${(x - 1) * 100}%)` }], { duration: 900, easing: 'cubic-bezier(.22,1,.36,1)' }); };
    const n1 = (nom, x, d = 0) => { v2[nom] = x; return compte(h('span', { class: 'n' }), x, (y) => nb(y, d), a[nom] ?? 0); };
    const m = (nom, part, texte) => h('div', { class: 'mesure' }, h('b', null, nom), (() => { const i = h('i'); const x = Math.max(0.03, Math.min(1, part)); glisse(i, nom, x); i.style.background = part > 0.85 ? '#c9291b' : ''; return h('div', { class: 'jauge' }, i); })(), h('span', null, texte));
    const surGo = (x) => `${poids(x.utilise)[0]} sur ${poidsT(x.total)}`;
    const g = (v, unite, nom) => h('div', null, h('div', { class: 'chiffre' }, v, unite && h('small', null, unite)), h('span', null, nom));
    const barre = h('i'); glisse(barre, 'Coût', Math.min(1, e.cout / e.budget));
    const foyer = document.activeElement;
    pose(h('div', { class: 'vue' },
      h('section', { class: 'scene' }, h('div', null, h('p', { class: 'hote' }, location.hostname), h('h1', { class: 'phrase' }, bel(phrase)), h('p', { class: 'sous' }, sous),
        h('div', { class: 'services' }, e.services.map((s) => h('span', { class: `service${s.ok ? '' : ' dort'}` }, ic(SERVICES[s.cle]), s.nom, !s.ok && ' en panne')))), taille(Object.fromEntries(e.services.map((s) => [s.cle, s.ok])))),
      h('section', { class: 'bloc quatre' }, g(e.comptes == null ? '–' : n1('comptes', e.comptes), '', 'Comptes'), g(e.base ? n1('tables', e.base.tables) : '–', '', 'Tables'), g(...poids(e.base?.taille), 'Dans la base'), g(e.base ? nb(e.base.connexions) : '–', e.base ? `/ ${e.base.connexions_max}` : '', 'Connexions')),
      courbe24.noeud, veille(e.veille), h('div', { class: 'cote' },
      h('section', { class: 'bloc cout' }, h('h2', null, 'Coût du mois'), e.cout ? [h('div', { class: 'chiffre' }, n1('prix', Number(ent)), h('sup', null, `,${dec} €`)), h('div', { class: 'jauge' }, barre), h('p', null, `sur ${nb(e.budget, 2)} € de budget`)] : h('p', null, 'Sur le serveur : millions regler MILLIONS_COUT_MENSUEL 17.64')),
      h('section', { class: 'bloc charge' }, h('h2', null, 'Charge du serveur'), m('Mémoire', e.memoire.utilise / e.memoire.total, surGo(e.memoire)), m('Processeur', e.processeur.part, `${nb(e.processeur.part * 100)} % de ${e.processeur.coeurs} cœurs`), e.disque && m('Disque', e.disque.utilise / e.disque.total, surGo(e.disque))),
      h('section', { class: 'bloc sauv' }, h('h2', null, 'Dernière sauvegarde'), h('div', { class: 'chiffre' }, e.sauvegarde ? depuis(e.sauvegarde.date) : 'Aucune'), e.sauvegarde && h('p', null, `${poidsT(e.sauvegarde.taille)}, le ${quand(e.sauvegarde.date)}`), si(2, bt('Sauvegarder', 'archive', sauver))))));
    if (foyer?.isConnected && foyer !== document.activeElement && courbe24.noeud.contains(foyer)) foyer.focus({ preventScroll: true }); // la courbe est la même d'un dessin à l'autre
    avant = v2;
  };
  if (dernier) await dessine(dernier); mesure(); await dessine(); if (!ici()) return; let rates = 0; let bonne = Date.now();
  tic = setInterval(() => {
    if (lit()) return; mesure();
    dessine().then(() => { rates = 0; bonne = Date.now(); }, (e) => {
      if (e.muet || !ici() || ++rates < 2) return; // un raté isolé ne veut rien dire
      avant = null; $('.scene').classList.add('muette'); $('.scene .phrase').replaceChildren(...bel('Plus de *réponse*')); $('.scene .sous').textContent = `Le serveur s’est tu, ou votre connexion est coupée. Dernières nouvelles ${depuis(bonne)}, nouvel essai toutes les 10 secondes`;
    });
  }, 10000);
}
const sauver = essaie(async () => { await api('POST', 'sauvegardes'); dire('Sauvegarde lancée'); });

/* ---------- tables ---------- */
const guill = (x) => `"${x.replaceAll('"', '""')}"`;
function csv(nom, colonnes, lignes) {
  // Excel lance ce qui commence par = + - @ : une apostrophe devant, sauf pour un nombre ou un téléphone.
  const sur = (v) => (/^[=+\-@\t\r]/.test(v) && !/^[+-]?[\d\s.,eE+-]+$/.test(v) ? `'${v}` : v);
  const c = (x) => { const v = x === null ? '' : sur(String(x)); return /[",;\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; }; const a = h('a', { download: `${nom}.csv` });
  a.href = URL.createObjectURL(new Blob(['\ufeff', [colonnes, ...lignes].map((l) => l.map(c).join(',')).join('\r\n')], { type: 'text/csv' })); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const GENRES = [['text', 'Texte'], ['bigint', 'Nombre entier'], ['numeric', 'Nombre à virgule'], ['boolean', 'Oui ou non'], ['timestamptz', 'Date et heure'], ['date', 'Date'], ['jsonb', 'JSON'], ['uuid references auth.users(id) on delete cascade', 'Un compte']];
/** Créer une table sans écrire de SQL. Le SQL reste visible : c'est lui qui part. */
async function nouvelleTable() {
  await apprends().catch(() => {}); const l = [{ nom: 'nom', genre: 'text', oblige: true }];
  const liens = (connues || []).flatMap((t) => { const k = t.colonnes.filter((c) => c.cle); return k.length === 1 ? [[`${k[0].type} references ${guill(t.schema)}.${guill(t.nom)}(${guill(k[0].nom)}) on delete cascade`, `Lien vers ${t.nom}`]] : []; });
  const nom = h('input', { class: 'champ', name: 'nom', required: true, placeholder: 'factures', autocomplete: 'off', spellcheck: 'false', maxlength: '60', oninput: () => ecris() }); const date = h('input', { type: 'checkbox', role: 'switch', checked: true, onchange: () => ecris() }); const ouvre = h('input', { type: 'checkbox', role: 'switch', onchange: () => ecris() });
  const zone = h('div', { class: 'colonnes' }); const apercu = h('pre', { tabindex: '0' });
  const sql = () => { const T = `public.${guill(nom.value.trim() || 'ma_table')}`; const c = l.filter((x) => x.nom.trim()).map((x) => `  ${guill(x.nom.trim())} ${x.genre}${x.oblige ? ' not null' : ''}`); return `create table ${T} (\n${['  id bigint generated always as identity primary key', ...c, date.checked && '  cree_le timestamptz not null default now()'].filter(Boolean).join(',\n')}\n);\nalter table ${T} enable row level security;`; };
  const ecris = () => { apercu.textContent = sql(); };
  const peins = (foyer) => { zone.replaceChildren(...l.map((x, i) => h('div', { class: 'col' }, h('input', { class: 'champ', value: x.nom, placeholder: 'nom_de_colonne', 'aria-label': 'Nom de la colonne', spellcheck: 'false', autocomplete: 'off', maxlength: '60', oninput: (e) => { x.nom = e.target.value; ecris(); } }), h('select', { class: 'champ', 'aria-label': 'Genre', onchange: (e) => { x.genre = e.target.value; ecris(); } }, [...GENRES, ...liens].map(([v, n]) => h('option', { value: v, selected: v === x.genre }, n))), h('label', { class: 'coche' }, h('input', { type: 'checkbox', checked: x.oblige, onchange: (e) => { x.oblige = e.target.checked; ecris(); } }), 'Obligatoire'), rond('Retirer', 'x', () => { l.splice(i, 1); peins(); })))); if (foyer) zone.lastChild?.querySelector('input').focus(); ecris(); };
  const d = tiroir('Nouvelle table', [h('label', { class: 'c' }, h('span', null, 'Nom'), nom), h('div', { class: 'c' }, h('b', null, 'Colonnes'), h('p', { class: 'aide' }, 'Un numéro unique est ajouté tout seul'), zone, bt('Ajouter une colonne', 'plus', () => { l.push({ nom: '', genre: 'text', oblige: false }); peins(true); }, 'gris')),
    h('label', { class: 'bascule' }, date, 'Noter la date de création'), h('label', { class: 'bascule' }, ouvre, 'Ouvrir à l’API, protégée tant qu’il n’y a pas de règle'), h('details', { class: 'voir' }, h('summary', null, 'Voir le SQL'), apercu)], {
    valider: 'Créer', action: async () => {
      const n = nom.value.trim(); const noms = ['id', ...(date.checked ? ['cree_le'] : []), ...l.map((x) => x.nom.trim()).filter(Boolean)]; const double = noms.find((x, i) => noms.indexOf(x) !== i); if (double) throw new Error(`Deux colonnes s’appellent « ${double} »`);
      await api('POST', 'requete', { sql: sql(), ecriture: true }); if (ouvre.checked) await api('POST', `acces/public/${u(n)}`, { ouvrir: true }); dire(`Table ${n} créée`); const vers = `#/tables/public/${u(n)}`; if (location.hash === vers) va(); else location.hash = vers;
    } });
  d.classList.add('large'); peins(); nom.focus();
}
async function pageSchema(pose) {
  const t = await apprends(); const liens = t.reduce((a, x) => a + x.colonnes.filter((c) => c.vers && t.some((y) => y.schema === c.vers.schema && y.nom === c.vers.nom)).length, 0);
  if (!t.length) { pose(tete('Schéma'), h('div', { class: 'bloc' }, vide('Pas encore de table', 'La carte se dessine toute seule dès la première'))); return; }
  pose(tete('Schéma', h('span', { class: 'puce' }, `${nb(t.length)} table${t.length > 1 ? 's' : ''}, ${nb(liens)} lien${liens > 1 ? 's' : ''}`), bt('Nouvelle table', 'plus', () => nouvelleTable(), 'noir')), carte(t, (x) => { location.hash = `#/tables/${u(x.schema)}/${u(x.nom)}`; }));
}
async function pageTables(pose, [schema, nom]) {
  const t = await api('GET', 'tables');
  const creer = si(2, bt('Nouvelle table', 'plus', () => nouvelleTable(), 'noir')); apprends().catch(() => {});
  const modele = si(2, bt('Modèles', 'file', essaie(async () => {
    const l = await api('GET', 'modeles');
    const d = fenetre('Partir d’un modèle', h('div', { class: 'modeles' }, l.map((x) => h('section', null, h('h3', null, x.nom), h('p', null, x.texte), h('div', { class: 'boutons' },
      bt(x.pose ? 'En place' : 'Créer', x.pose ? 'check' : 'plus', essaie(async () => { await api('POST', `modeles/${x.cle}`); d.close(); dire(`${x.nom} : tables créées`); location.hash = `#/tables/public/${x.tables[0]}`; va(); }), x.pose ? 'gris' : 'noir'),
      bt('Voir le SQL', 'eye', () => { retiens(sessionStorage.sql); sessionStorage.sql = x.sql; d.close(); location.hash = '#/requetes'; }, 'gris'))))), { valider: 'Fermer', action: async () => {} });
    d.classList.add('large'); for (const [i, x] of l.entries()) if (x.pose) d.querySelectorAll('.modeles .bt:first-child')[i].disabled = true;
  }), 'gris'));
  if (!t.length) { pose(tete('Tables', modele, creer), h('div', { class: 'bloc' }, vide('Pas encore de table', 'Créez la première, ou venez avec les vôtres, page Transfert'))); return; }
  const active = t.find((x) => x.schema === schema && x.nom === nom) || t[0];
  const zone = h('div', { class: 'bloc grille' });
  const menu = h('div', { class: 'bloc menu' }, t.map((x) => h('button', { type: 'button', 'aria-current': x === active ? 'true' : null, onclick: () => { location.hash = `#/tables/${u(x.schema)}/${u(x.nom)}`; } }, h('span', null, x.schema === 'public' ? x.nom : `${x.schema}.${x.nom}`), h('small', null, poidsT(x.taille)))));
  pose(tete('Tables', modele, creer), h('div', { class: 'deux' }, menu, zone));
  const la = $('[aria-current]', menu); menu.scrollTo({ left: la.offsetLeft - menu.offsetLeft - 60, top: la.offsetTop - menu.offsetTop - 80 });
  await grille(zone, active).catch((e) => { if (!e.muet) zone.replaceChildren(h('div', { class: 'erreur' }, e.message)); }); // une table illisible ne cache pas les autres
}
function etatAcces(t) {
  if (!t.api) return ['Fermée à l’API', 'lock', ''];
  if (!t.rls) return ['Ouverte à tous', 'lock-open', 'non'];
  return [t.regles ? `Protégée, ${t.regles} règle${t.regles > 1 ? 's' : ''}` : 'Protégée, sans règle', 'lock', 'ok'];
}
async function grille(zone, { schema, nom }) {
  const s = { page: 0, tri: '', sens: 'asc', colonne: '', texte: '' }; const base = `tables/${u(schema)}/${u(nom)}`; let vueStructure = false; zone.replaceChildren(squelette());
  const charge = async () => {
    const t = await api('GET', `${base}?${new URLSearchParams(s)}`); if (!t.lignes.length && s.page > 0) { s.page = Math.max(0, Math.min(s.page, Math.ceil(t.total / t.par)) - 1); return charge(); } // la dernière ligne de la dernière page vient d'être supprimée
    s.colonne ||= (t.colonnes.find((c) => /text|char/.test(c.type)) || t.colonnes[0])?.nom || '';
    const [mot, icone, ton] = etatAcces(t); const cle = peut(2) && t.colonnes.some((c) => c.cle);
    const recharge = essaie(charge);
    const fiche = (l) => { const d = tiroir(l ? 'Modifier la ligne' : 'Ajouter une ligne', t.colonnes.filter((c) => !c.auto || l).map((c) => {
      const v = l ? l[t.colonnes.indexOf(c)] : null; const trop = v !== null && v.length > t.long;
      const facultatif = l ? (c.obligatoire ? '' : 'vide = null') : c.defaut ? `vide = ${c.defaut.slice(0, 32)}` : c.obligatoire ? '' : 'vide = null';
      if (c.type === 'boolean') return h('label', { class: 'c' }, h('span', null, c.nom, h('small', null, c.type)), h('select', { class: 'champ', name: c.nom }, [['', facultatif || 'choisir'], ['true', 'oui'], ['false', 'non']].map(([a, b]) => h('option', { value: a, selected: v === a }, b))));
      if (/json|text|char/.test(c.type) && !trop) return h('label', { class: 'c' }, h('span', null, c.nom, h('small', null, c.type)), h('textarea', { class: 'champ', name: c.nom, rows: '2', placeholder: facultatif }, v ?? ''));
      return champ(c.nom, c.nom, { value: trop ? 'Trop long : passez par les requêtes' : v ?? '', placeholder: facultatif, disabled: c.auto || trop }, c.type);
    }), {
      valider: l ? 'Enregistrer' : 'Ajouter',
      extra: (ferme) => l && rond('Supprimer la ligne', 'trash-2', () => { ferme(); confirme('Supprimer cette ligne ?', 'Elle disparaît tout de suite de la base.', 'Supprimer', async () => { await api('DELETE', base, { cle: cleDe(l) }); dire('Ligne supprimée'); await charge(); }); }),
      action: async (f) => {
        const valeurs = {};
        for (const c of t.colonnes) {
          if (!f.has(c.nom)) continue; const v = d.querySelector('form').elements.namedItem(c.nom).value; const avant = l ? l[t.colonnes.indexOf(c)] : null;
          if (l ? v !== depart[c.nom] : v !== '') valeurs[c.nom] = v === '' && !(l && avant !== null && /text|char/.test(c.type) && c.obligatoire) ? null : v;
        }
        if (l && !Object.keys(valeurs).length) return;
        await api(l ? 'PATCH' : 'POST', base, { valeurs, cle: l && cleDe(l) }); dire(l ? 'Ligne modifiée' : 'Ligne ajoutée'); await charge();
      },
    });
    // Seuls les champs touchés partent : le navigateur réécrit les retours à la ligne, sans qu'on ait rien changé.
    const depart = Object.fromEntries([...d.querySelector('form').elements].filter((x) => x.name).map((x) => [x.name, x.value])); return d; };
    const cleDe = (l) => Object.fromEntries(t.colonnes.map((c, i) => [c, i]).filter(([c]) => c.cle).map(([c, i]) => [c.nom, l[i]]));
    const acces = () => (!peut(2) ? dire('Votre accès permet de regarder, pas de changer') : t.api
      ? confirme(`Fermer ${nom} à l’API ?`, 'Vos sites ne pourront plus lire ni écrire dans cette table. La clé secrète du serveur garde son accès.', 'Fermer', async () => { await api('POST', `acces/${u(schema)}/${u(nom)}`, { ouvrir: false }); await charge(); })
      : fenetre(`Ouvrir ${nom} à l’API ?`, h('p', null, 'La protection ligne par ligne est activée en même temps : tant que vous n’écrivez pas de règle, personne ne voit rien.'), { valider: 'Ouvrir', action: async () => { await api('POST', `acces/${u(schema)}/${u(nom)}`, { ouvrir: true }); await charge(); } }));
    const onglets = () => h('div', { class: 'onglets page', role: 'group', 'aria-label': 'Affichage' }, [['Données', false], ['Structure', true]].map(([mot2, x]) => h('button', { type: 'button', 'aria-pressed': String(vueStructure === x), onclick: () => { vueStructure = x; recharge(); } }, mot2)));
    const exporte = essaie(async () => {
      const fige = { ...s }; const tout = []; const pages = Math.min(200, Math.ceil(t.total / t.par)); // dix mille lignes au plus : au-delà, une sauvegarde est faite pour ça
      for (let i = 0; i < pages; i++) { if (i % 5 === 0 && pages > 5) dire(`Export : ${nb(i * t.par)} lignes sur ${nb(t.total)}`); tout.push(...(await api('GET', `${base}?${new URLSearchParams({ ...fige, page: i })}`)).lignes); }
      const coupes = tout.some((l) => l.some((v) => v !== null && v.length > t.long)); csv(nom, t.colonnes.map((c) => c.nom), tout);
      dire(`${nb(tout.length)} lignes exportées${t.total > tout.length ? ` sur ${nb(t.total)}` : ''}${coupes ? `. Les textes de plus de ${nb(t.long)} caractères sont coupés` : ''}`);
    });
    if (vueStructure) {
      const d = await api('GET', `structure/${u(schema)}/${u(nom)}`);
      zone.replaceChildren(h('div', { class: 'barre' }, h('h2', { class: 'nom' }, nom), h('button', { type: 'button', class: `puce ${ton}`, onclick: acces }, ic(icone), mot)), onglets(), h('div', { class: 'structure' },
        h('section', null, h('h3', null, 'Colonnes'), d.colonnes.map((c) => h('div', { class: 'ligne' }, h('b', null, c.nom), h('code', null, c.type), c.cle && h('span', { class: 'puce ok' }, 'Clé'), c.obligatoire && !c.cle && h('span', { class: 'puce' }, 'Obligatoire'), c.defaut && h('small', null, `par défaut ${c.defaut}`)))),
        h('section', null, h('h3', null, 'Règles d’accès'), d.acces.length ? d.acces.map((r) => h('div', { class: 'regle' }, h('b', null, r.nom), h('small', null, `${{ SELECT: 'Lire', INSERT: 'Ajouter', UPDATE: 'Modifier', DELETE: 'Supprimer', ALL: 'Tout' }[r.action] || r.action}, pour ${r.roles.replace(/[{}]/g, '').replaceAll(',', ', ')}`), (r.condition || r.verification) && h('code', null, r.condition || r.verification))) : h('p', null, t.rls ? 'Aucune : personne ne voit rien depuis l’API' : t.api ? 'La protection est coupée : tout Internet peut lire cette table' : 'Aucune, et la table est fermée à l’API : seul votre serveur y accède')),
        h('section', null, h('h3', null, 'Index'), d.index.length ? d.index.map((x) => h('code', null, x)) : h('p', null, 'Aucun'))));
      return;
    }
    const cherche = h('input', { class: 'champ', type: 'search', value: s.texte, placeholder: 'Chercher', 'aria-label': 'Chercher' });
    const max = Math.max(0, Math.ceil(t.total / t.par) - 1);
    zone.replaceChildren(
      h('div', { class: 'barre' }, h('h2', { class: 'nom' }, nom), h('button', { type: 'button', class: `puce ${ton}`, onclick: acces }, ic(icone), mot),
        h('form', { onsubmit: (e) => { e.preventDefault(); s.texte = cherche.value; s.page = 0; recharge(); } }, h('select', { class: 'champ', 'aria-label': 'Colonne', onchange: (e) => { s.colonne = e.target.value; } }, t.colonnes.map((c) => h('option', { value: c.nom, selected: c.nom === s.colonne }, c.nom))), cherche),
        rond('Exporter en CSV', 'download', exporte), si(2, bt('Ajouter', 'plus', () => fiche(null), 'gris'))), onglets(),
      h('div', { class: 'defile', tabindex: '0' }, h('table', null, h('thead', null, h('tr', null, t.colonnes.map((c) => h('th', { 'aria-sort': s.tri === c.nom ? (s.sens === 'asc' ? 'ascending' : 'descending') : null }, h('button', { type: 'button', onclick: () => { s.sens = s.tri === c.nom && s.sens === 'asc' ? 'desc' : 'asc'; s.tri = c.nom; s.page = 0; recharge(); } }, c.nom, h('small', null, c.type)))))),
        h('tbody', null, t.lignes.map((l) => h('tr', { class: cle ? 'clic' : '', tabindex: cle ? '0' : null, onclick: () => cle && fiche(l), onkeydown: (e) => { if (cle && e.key === 'Enter') fiche(l); } }, l.map((v, i) => h('td', { class: v === null ? 'nul' : /text|char/.test(t.colonnes[i].type) ? 't' : '' }, v === null ? 'null' : v.slice(0, 160))))))), !t.lignes.length && vide(s.texte ? 'Rien trouvé' : 'Table vide', s.texte ? 'Essayez une autre colonne' : 'Ajoutez une ligne pour commencer')),
      h('div', { class: 'pied' }, `${t.estime ? 'Environ ' : ''}${nb(t.total)} ligne${t.total > 1 ? 's' : ''}`, max > 0 && h('div', { class: 'fin' }, h('span', { class: 'puce' }, `${s.page + 1} / ${nb(max + 1)}`), h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page précédente', disabled: !s.page, onclick: () => { s.page--; recharge(); } }, ic('chevron-left')), h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page suivante', disabled: s.page >= max, onclick: () => { s.page++; recharge(); } }, ic('chevron-right')))));
  };
  await charge();
}

/* ---------- requêtes ---------- */
const PRETES = [
  ['Tables les plus lourdes', "select relname as table_, pg_size_pretty(pg_total_relation_size(relid)) as taille, n_live_tup as lignes\nfrom pg_stat_user_tables\norder by pg_total_relation_size(relid) desc\nlimit 20;"],
  ['Ce qui tourne en ce moment', "select pid, state, now() - query_start as depuis, left(query, 120) as requete\nfrom pg_stat_activity\nwhere state <> 'idle' and pid <> pg_backend_pid()\norder by query_start;"],
  ['Index jamais utilisés', "select relname as table_, indexrelname as index_, pg_size_pretty(pg_relation_size(indexrelid)) as taille\nfrom pg_stat_user_indexes\nwhere idx_scan = 0\norder by pg_relation_size(indexrelid) desc;"],
  ['Tables lues sans index', "select relname as table_, seq_scan as lectures_completes, idx_scan as par_index, n_live_tup as lignes\nfrom pg_stat_user_tables\nwhere seq_scan > coalesce(idx_scan, 0)\norder by seq_tup_read desc\nlimit 20;"],
];
const recentes = () => { try { return JSON.parse(localStorage.getItem('requetes') || '[]'); } catch { return []; } };
const retiens = (sql) => { if (sql?.trim()) localStorage.setItem('requetes', JSON.stringify([sql, ...recentes().filter((x) => x !== sql)].slice(0, 15))); };
async function requetes(pose) {
  const zone = h('div', { class: 'resultat' }); if (!connues) apprends().catch(() => {});
  const ecrit = h('input', { type: 'checkbox', role: 'switch' }); ecrit.checked = sessionStorage.ecriture === '1'; delete sessionStorage.ecriture;
  const resultat = (r) => {
    if (!r.colonnes.length) return h('div', { class: 'pied' }, ic('check'), `${r.commande || 'Fait'}${r.touchees != null ? `, ${nb(r.touchees)} ligne${r.touchees > 1 ? 's' : ''}` : ''} en ${r.ms} ms`);
    const nombre = r.colonnes.map((_, i) => r.lignes.length > 0 && r.lignes.every((l) => l[i] === null || /^-?\d+(\.\d+)?$/.test(l[i])) && r.lignes.some((l) => l[i] !== null)); const quoi = nombre.lastIndexOf(true); const qui = nombre.indexOf(false); const dessinable = quoi >= 0 && qui >= 0 && r.lignes.length > 1 && r.lignes.length <= 60 && r.lignes.every((l) => Number(l[quoi]) >= 0);
    const tableau = () => h('div', { class: 'defile', tabindex: '0' }, h('table', null, h('thead', null, h('tr', null, r.colonnes.map((c) => h('th', null, h('span', null, c))))), h('tbody', null, r.lignes.map((l) => h('tr', null, l.map((v) => h('td', { class: v === null ? 'nul' : '' }, v === null ? 'null' : v.slice(0, 200))))))));
    const barres = () => { const max = Math.max(...r.lignes.map((l) => Number(l[quoi]))) || 1; return h('div', { class: 'barres' }, r.lignes.map((l) => { const i = h('i'); i.style.transform = `scaleX(${Number(l[quoi]) / max})`; return h('div', null, h('span', null, l[qui] ?? 'null'), h('div', null, i), h('b', null, nb(l[quoi] ?? 0, 2))); })); };
    const corps = h('div', null, tableau()); const vues = h('div', { class: 'onglets', role: 'group', 'aria-label': 'Affichage' }, [['Tableau', tableau], ['Barres', barres]].map(([n, f], i) => h('button', { type: 'button', 'aria-pressed': String(!i), onclick: (e) => { for (const b of vues.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); corps.replaceChildren(f()); } }, n)));
    return [corps, h('div', { class: 'pied' }, `${nb(r.total)} ligne${r.total > 1 ? 's' : ''} en ${r.ms} ms${r.total > r.lignes.length ? `, les ${r.lignes.length} premières sont affichées` : ''}`, h('div', { class: 'fin' }, dessinable && vues, r.lignes.length > 0 && rond('Exporter en CSV', 'download', () => { csv('resultat', r.colonnes, r.lignes); if (r.total > r.lignes.length) dire(`Les ${r.lignes.length} premières lignes sont exportées`); })))];
  };
  const lancer = bt('Lancer', 'play', async () => {
    const t = ed.texte; const choisi = t.selectionStart !== t.selectionEnd ? t.value.slice(t.selectionStart, t.selectionEnd) : ''; const sql = choisi.trim() ? choisi : t.value; sessionStorage.sql = t.value; if (!sql.trim()) { t.focus(); return; } lancer.disabled = true;
    const decalage = choisi.trim() ? t.selectionStart : 0; const patience = setTimeout(() => zone.replaceChildren(squelette()), 200);
    try {
      const r = await api('POST', 'requete', { sql, ecriture: ecrit.checked }); clearTimeout(patience); zone.replaceChildren(h('div', { class: 'bloc grille' }, resultat(r))); if (r.commande && !/SELECT/.test(r.commande)) apprends().catch(() => {});
      retiens(sql); liste();
    } catch (e) {
      clearTimeout(patience); if (e.muet) return; zone.replaceChildren(h('div', { class: 'erreur', role: 'alert' }, e.message));
      if (e.position) { t.focus(); t.setSelectionRange(decalage + e.position - 1, decalage + e.position + 5); }
    } finally { lancer.disabled = false; }
  }, 'noir');
  lancer.append(h('kbd', null, TOUCHE.replace('K', '↵')));
  const ed = editeur({ valeur: sessionStorage.sql || '', tables: () => connues || [], lancer: () => lancer.click() }); ed.texte.addEventListener('input', () => { sessionStorage.sql = ed.texte.value; }); const cote = h('aside', { class: 'bloc menu pretes' });
  const liste = () => { const r = recentes(); cote.replaceChildren(...[h('h3', null, 'Prêtes à lancer'), PRETES.map(([n, q]) => h('button', { type: 'button', onclick: () => ed.mets(q) }, ic('star'), h('span', null, n))), r.length > 0 && h('h3', null, 'Récentes', rond('Oublier les requêtes récentes', 'trash-2', () => { localStorage.removeItem('requetes'); liste(); }, 'nu')), r.map((q) => h('button', { type: 'button', title: q.slice(0, 400), onclick: () => ed.mets(q) }, ic('clock'), h('span', { class: 'mono' }, q.replace(/\s+/g, ' ').slice(0, 80))))].flat().filter(Boolean)); };
  liste(); pose(tete('Requêtes'), h('div', { class: 'deux sql' }, cote, h('div', null, h('div', { class: 'console' }, ed.noeud, h('div', { class: 'barre' }, h('label', { class: 'bascule' }, ecrit, 'Autoriser l’écriture'), lancer)), zone)));
  ed.texte.focus();
}

/* ---------- comptes ---------- */
const figure = (courriel) => h('span', { class: 'initiale', 'aria-hidden': 'true' }, courriel?.[0] || '?');
async function comptes(pose, _, ici) {
  const s = { page: 0, texte: '' };
  const cherche = h('input', { class: 'champ', type: 'search', placeholder: 'Chercher un courriel', 'aria-label': 'Chercher un courriel' });
  const forme = h('form', { onsubmit: (e) => { e.preventDefault(); s.texte = cherche.value; s.page = 0; essaie(charge)(); } }, cherche); 
  const ajout = si(2, bt('Nouveau compte', 'plus', () => fenetre('Nouveau compte', [champ('courriel', 'Courriel', { type: 'email', required: true }), champ('motDePasse', 'Mot de passe', { type: 'password', required: true, minlength: '8', autocomplete: 'new-password' })], { valider: 'Créer', action: async (f) => { await api('POST', 'comptes', Object.fromEntries(f)); dire('Compte créé'); await charge(); } }), 'noir'));
  const zone = h('div', { class: 'bloc liste' }); let pose1 = false;
  async function charge() {
    const r = await api('GET', `comptes?${new URLSearchParams(s)}`); if (!ici()) return;
    if (!pose1) { pose(tete('Comptes', forme, ajout), zone); pose1 = true; }
    const max = Math.ceil(r.total / 50) - 1;
    zone.replaceChildren(...(r.comptes.length ? r.comptes.map((c) => h('div', { class: 'ligne' }, figure(c.courriel), h('div', { class: 'qui' }, h('b', null, c.courriel), h('small', null, c.vu ? `Vu ${depuis(c.vu)}` : 'Jamais connecté')),
      c.bloque ? h('span', { class: 'puce non' }, 'Bloqué') : !c.confirme && h('span', { class: 'puce' }, 'À confirmer'), h('span', { class: 'puce' }, `Créé le ${new Date(c.cree).toLocaleDateString('fr-FR')}`),
      peut(2) && rond(c.bloque ? 'Débloquer' : 'Bloquer', c.bloque ? 'check' : 'ban', () => (c.bloque ? essaie(async () => { await api('PATCH', `comptes/${c.id}`, { bloque: false }); await charge(); })() : confirme(`Bloquer ${c.courriel} ?`, 'Cette personne ne pourra plus se connecter. Vous pourrez la débloquer.', 'Bloquer', async () => { await api('PATCH', `comptes/${c.id}`, { bloque: true }); await charge(); }))),
      rond('Supprimer', 'trash-2', () => confirme(`Supprimer ${c.courriel} ?`, 'Le compte est effacé pour de bon, sans retour possible.', 'Supprimer', async () => { await api('DELETE', `comptes/${c.id}`); dire('Compte supprimé'); await charge(); })))) : [vide(s.texte ? 'Personne à ce nom' : 'Aucun compte', s.texte ? 'Vérifiez l’orthographe du courriel' : 'Ils apparaissent ici dès la première inscription')]),
    ...(max > 0 ? [h('div', { class: 'pied' }, `${nb(r.total)} comptes`, h('div', { class: 'fin' }, h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page précédente', disabled: !s.page, onclick: () => { s.page--; essaie(charge)(); } }, ic('chevron-left')), h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page suivante', disabled: s.page >= max, onclick: () => { s.page++; essaie(charge)(); } }, ic('chevron-right'))))] : []));
  }
  await charge();
}

/* ---------- fichiers ---------- */
async function fichiers(pose, [seau, ...dossier], ici) {
  const seaux = await api('GET', 'fichiers');
  const nouveau = si(2, bt('Nouvel espace', 'folder-plus', () => fenetre('Nouvel espace', [champ('nom', 'Nom', { required: true, pattern: '[a-z0-9][a-z0-9_\\-]{1,60}', placeholder: 'modeles-3d', title: 'Minuscules, chiffres et tirets' }), h('label', { class: 'bascule' }, h('input', { type: 'checkbox', name: 'public', role: 'switch' }), 'Public : tout le monde peut voir les fichiers')], { valider: 'Créer', action: async (f) => { await api('POST', 'fichiers', { nom: f.get('nom'), public: f.has('public') }); location.hash = `#/fichiers/${u(f.get('nom'))}`; va(); } }), seaux.length ? '' : 'noir'));
  if (!seaux.length) { pose(tete('Fichiers', nouveau), h('div', { class: 'bloc' }, vide('Aucun espace de rangement', 'Créez-en un pour vos images et vos modèles 3D'))); return; }
  const b = seaux.find((x) => x.nom === seau) || seaux[0]; const dans = dossier.join('/'); const lien = (d) => `#/fichiers/${[b.nom, ...d].map(u).join('/')}`;
  const { adresse } = await api('GET', 'branchement');
  const choix = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => envoie([...choix.files]) });
  const zone = h('div', { class: 'bloc liste', ondragover: (e) => { e.preventDefault(); zone.classList.add('depot'); }, ondragleave: () => zone.classList.remove('depot'), ondrop: (e) => { e.preventDefault(); zone.classList.remove('depot'); envoie([...e.dataTransfer.files]); } });
  const envoie = essaie(async (liste) => { if (!peut(2)) throw new Error('Votre accès permet de regarder, pas de changer'); const rates = [];
    for (const [i, f] of liste.entries()) { dire(`Envoi ${i + 1} sur ${liste.length} : ${f.name}`); try { await api('POST', `fichiers/${u(b.nom)}?chemin=${u([...dossier, f.name].join('/'))}`, f); } catch (e) { if (e.muet) throw e; rates.push(`${f.name} : ${e.message}`); } }
    choix.value = ''; const bons = liste.length - rates.length; if (bons) dire(`${bons} fichier${bons > 1 ? 's envoyés' : ' envoyé'}`); await charge();
    if (rates.length) fenetre(`${rates.length} fichier${rates.length > 1 ? 's n’ont' : ' n’a'} pas pu partir`, h('pre', null, rates.join('\n')), { valider: 'Fermer', action: async () => {} });
  });
  let page = 0;
  async function charge() {
    const { liste: l, suite } = await api('GET', `fichiers/${u(b.nom)}?dans=${u(dans)}&page=${page}`); if (!ici()) return; if (!l.length && page > 0) { page--; return charge(); }
    zone.replaceChildren(...[dossier.length > 0 && h('div', { class: 'fil' }, [b.nom, ...dossier].map((x, i) => [i > 0 && ic('chevron-right'), h('button', { type: 'button', onclick: () => { location.hash = lien(dossier.slice(0, i)); } }, x)])),
      ...(l.length ? l.map((f) => { const p = [...dossier, f.nom]; const pub = `${adresse}/storage/v1/object/public/${[b.nom, ...p].map(u).join('/')}`; return h('div', { class: 'ligne' }, h('span', { class: `type${f.dossier ? ' d' : ''}` }, ic(f.dossier ? 'folder' : 'file')),
        f.dossier ? h('button', { type: 'button', class: 'qui', onclick: () => { location.hash = lien(p); } }, h('b', null, f.nom), h('small', null, 'Dossier')) : h('div', { class: 'qui' }, h('b', null, f.nom), h('small', null, `${poidsT(f.taille)}, ${quand(f.date)}`)),
        !f.dossier && b.public && rond('Copier le lien', 'copy', copie(pub)), !f.dossier && peut(2) && rond('Supprimer', 'trash-2', () => confirme(`Supprimer ${f.nom} ?`, 'Le fichier est effacé pour de bon. Les pages qui l’utilisent ne le trouveront plus.', 'Supprimer', async () => { await api('DELETE', `fichiers/${u(b.nom)}?chemin=${u(p.join('/'))}`); dire('Fichier supprimé'); await charge(); }))); }) : [vide('Rien ici', 'Glissez vos fichiers dans ce cadre')]), (suite || page > 0) && h('div', { class: 'pied' }, `Page ${page + 1}`, h('div', { class: 'fin' }, h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page précédente', disabled: !page, onclick: () => { page--; essaie(charge)(); } }, ic('chevron-left')), h('button', { type: 'button', class: 'bt rond gris', 'aria-label': 'Page suivante', disabled: !suite, onclick: () => { page++; essaie(charge)(); } }, ic('chevron-right'))))].filter(Boolean));
  }
  pose(tete('Fichiers', nouveau, si(2, bt('Envoyer', 'upload', () => choix.click(), 'noir'))), choix, h('div', { class: 'seaux' }, seaux.map((x) => h('button', { type: 'button', class: 'bt', 'aria-current': x === b ? 'true' : null, onclick: () => { location.hash = `#/fichiers/${u(x.nom)}`; } }, ic(x.public ? 'lock-open' : 'lock'), x.nom))), zone);
  await charge();
}

/* ---------- sauvegardes ---------- */
async function sauvegardes(pose, _, ici) {
  const zone = h('div'); let avant = false; let montre = ''; const retour = h('div'); const secours = h('div'); let dit = null;
  const go = bt('Sauvegarder maintenant', 'archive', essaie(async () => { await api('POST', 'sauvegardes'); await charge(); }), 'noir');
  async function charge() {
    const r = await api('GET', 'sauvegardes'); if (!ici()) return;
    go.disabled = r.enCours; if (avant && !r.enCours && !r.erreur) dire('Sauvegarde terminée'); avant = r.enCours; if (r.continu && peut(3)) bande(r.continu); if (peut(3) && moi.projets && (r.secours || r.continu)) releve(r.secours);
    const c = JSON.stringify([r, Math.floor(Date.now() / 60000)]); if (c === montre) return; montre = c; // rien de neuf : on ne touche pas à la page
    garde(zone, () => zone.replaceChildren(...[r.erreur && h('div', { class: 'erreur' }, r.erreur), h('div', { class: 'bloc liste' }, r.enCours && h('div', { class: 'ligne' }, h('span', { class: 'type d' }, ic('refresh-cw')), h('div', { class: 'qui' }, h('b', null, 'Sauvegarde en cours'), h('small', null, 'Vous pouvez quitter cette page'))),
      r.liste.map((s) => h('div', { class: 'ligne' }, h('span', { class: 'type' }, ic('archive')), h('div', { class: 'qui' }, h('b', null, quand(s.date)), h('small', null, `${poidsT(s.taille)}, ${depuis(s.date)}`)), peut(3) && h('a', { class: 'bt rond gris', href: `/api/sauvegardes/${u(s.nom)}`, download: s.nom, 'aria-label': 'Télécharger', title: 'Télécharger' }, ic('download')))), !r.liste.length && !r.enCours && vide('Aucune sauvegarde', 'La première part dans quelques minutes, ou tout de suite avec le bouton'))].filter(Boolean)));
  }
  const local = (t) => { const d = new Date(t); return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }; const long = (t) => new Date(t).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const suis = (titre, texte, corps, fin) => api('POST', 'retour', corps).then((r) => { setTimeout(essaie(async () => { await attends(titre, texte, r.id, 3600); dire(fin); dit = null; await charge(); })); });
  const fin = (quoi) => (quoi === 'annuler' ? confirme('Reprendre la base d’avant ?', 'Vos sites retrouvent la base d’avant le retour. Celle d’aujourd’hui est gardée à sa place, et une dizaine de secondes passent sans réponse', 'La reprendre', () => suis('Échange des deux bases', 'Une dizaine de secondes sans réponse', { quand: 'annuler' }, 'La base d’avant est revenue')) : confirme('Effacer la base d’avant ?', 'Elle ne pourra plus être reprise. La base d’aujourd’hui et vos sauvegardes restent', 'Effacer', () => suis('Effacement', 'Quelques secondes', { quand: 'oublier' }, 'Effacée')));
  /** Revenir à un moment choisi. Redessiné seulement quand il change d'état : on ne reprend pas une date en train d'être écrite. */
  function bande(c) {
    const etat = JSON.stringify([c.ok, !!c.depuis, c.avant]); if (etat === dit) { const i = $('input', retour); if (i && c.jusque) i.max = local(c.jusque); return; } dit = etat;
    if (c.avant) { retour.replaceChildren(h('section', { class: 'bloc retour' }, h('div', null, h('h2', null, 'La base d’avant est gardée'), h('p', null, `Vous êtes revenu en arrière le ${long(c.avant)}. Vérifiez vos sites, puis choisissez`)), h('div', { class: 'boutons' }, bt('Reprendre celle d’avant', null, () => fin('annuler'), 'gris'), bt('Tout va bien, l’effacer', 'check', () => fin('oublier'), 'noir')))); return; }
    if (!c.depuis) { retour.replaceChildren(h('section', { class: 'bloc retour' }, h('div', null, h('h2', null, 'Revenir en arrière'), h('p', null, c.ok ? 'La première copie complète se prépare. Dans quelques minutes, vous pourrez revenir à n’importe quel moment' : `En panne : ${c.message || 'le journal ne répond pas'}. Sur le serveur : millions journaux continu`)))); return; }
    const i = h('input', { class: 'champ', type: 'datetime-local', step: '1', name: 'quand', required: true, min: local(c.depuis), max: local(c.jusque), value: local(Math.max(c.depuis, c.jusque - 600000)), 'aria-label': 'Le moment où revenir' }); const mets = (m) => () => { i.value = local(Math.max(c.depuis, Date.now() - m * 60000)); i.focus(); };
    retour.replaceChildren(h('section', { class: 'bloc retour' }, h('div', null, h('h2', null, 'Revenir en arrière'), h('p', null, `À la seconde près, depuis le ${long(c.depuis)}`)), h('form', { onsubmit: (e) => { e.preventDefault(); const t = new Date(i.value).getTime(); confirme('Revenir à ce moment ?', `Toute la base redevient celle du ${long(t)}, comptes compris. Ce qui a été écrit depuis disparaît de vos sites, mais reste gardé à côté : vous pourrez le reprendre. Vos sites attendent une dizaine de secondes`, 'Revenir', () => suis('La base se prépare', 'Vos sites continuent pendant ce temps, puis attendent une dizaine de secondes', { quand: t }, 'La base est revenue')); } },
      i, h('div', { class: 'seaux' }, [['Il y a 10 min', 10], ['1 h', 60], ['Hier', 1440]].filter((x) => Date.now() - x[1] * 60000 > c.depuis || x[1] === 10).map(([t, m]) => h('button', { type: 'button', class: 'bt gris', onclick: mets(m) }, t))), h('button', { class: 'bt noir' }, ic('clock'), 'Revenir'))));
  }
  /** Le second serveur, prêt à prendre la suite. Il se prépare sur le serveur, pas d'ici : il faut les clés SSH. */
  function releve(x) {
    const dit = x?.message ? x.message[0].toUpperCase() + x.message.slice(1) : ''; const mot = 'millions secours';
    const [t, p, ordre] = !x ? ['Un second serveur, au cas où', 'Si celui-ci meurt, il prend la suite avec toutes vos données. À préparer depuis ce serveur', `${mot} root@ADRESSE`]
      : x.etat === 'ok' ? ['Le serveur de secours est prêt', `${dit || `Il a tout reçu ${depuis(x.jusque) === 'à l’instant' ? 'jusqu’à maintenant' : depuis(x.jusque)}`}. Si celui-ci meurt, tapez là-bas`, `${mot} prendre`]
        : x.etat === 'prepare' ? ['Le serveur de secours se prépare', dit] : x.etat === 'muet' ? ['Le serveur de secours ne répond plus', `Plus de nouvelles depuis le ${quand(x.vu)}. Pour voir pourquoi, tapez ici`, mot] : ['Le serveur de secours est en panne', dit, mot];
    secours.replaceChildren(h('section', { class: 'bloc retour' }, h('div', null, h('h2', null, t), h('p', null, p)), ordre && h('div', { class: 'cle' }, h('code', null, ordre), rond('Copier', 'copy', copie(ordre)))));
  }
  await charge(); if (!ici()) return; pose(tete('Sauvegardes', si(2, go)), retour, secours, zone); tic = setInterval(() => charge().catch(() => {}), 4000);
}

/* ---------- transfert ---------- */
const PAS = [['sauvegarde', 'Sauvegarde'], ['structure', 'Structure'], ['donnees', 'Données'], ['fichiers', 'Fichiers']];
const RYTHMES = [[15, 'Tous les quarts d’heure'], [60, 'Toutes les heures'], [360, 'Toutes les 6 heures'], [1440, 'Une fois par jour']];
async function transfert(pose, _, ici) {
  let montre = ''; let suivre = true;
  const formulaire = () => {
    const adresse = champ('adresse', 'Adresse du projet', { type: 'url', placeholder: 'https://xxxx.supabase.co' }); const err = h('p', { class: 'erreur', hidden: true, role: 'alert' }); const ok = h('button', { class: 'bt noir' });
    const garder = h('label', { class: 'bascule' }, h('input', { type: 'checkbox', name: 'garder', role: 'switch' }), 'Garder ma version si une ligne existe des deux côtés');
    const doublon = h('div', { class: 'pile' }, h('label', { class: 'c' }, h('span', null, 'Rattraper Supabase'), h('select', { class: 'champ', name: 'minutes' }, RYTHMES.map(([m, t]) => h('option', { value: String(m), selected: m === 60 }, t)))),
      h('label', { class: 'bascule' }, h('input', { type: 'checkbox', name: 'effacer', role: 'switch' }), 'Effacer aussi ici ce qui est effacé là-bas'), h('p', null, 'Millions devient alors une copie exacte : une ligne ajoutée seulement ici, dans une table copiée, disparaît. Les comptes et les fichiers restent toujours'));
    const mots = h('p', null); const choix = h('div', { class: 'onglets', role: 'group', 'aria-label': 'Façon de faire' }, [['En doublon', true], ['Une seule fois', false]].map(([t, v]) => h('button', { type: 'button', onclick: () => { suivre = v; montreChoix(); } }, t)));
    const montreChoix = () => { [...choix.children].forEach((x, i) => x.setAttribute('aria-pressed', String(!i === suivre))); garder.hidden = suivre; doublon.hidden = !suivre; mots.textContent = suivre ? 'Vos sites restent sur Supabase. Millions suit tout seul et compare les deux à chaque passage' : 'Une copie maintenant, quand vous êtes prêt à changer'; ok.replaceChildren(ic(suivre ? 'refresh-cw' : 'download'), suivre ? 'Commencer le doublon' : 'Transférer'); };
    montreChoix();
    const base = champ('base', 'Adresse de la base', { type: 'password', required: true, placeholder: 'postgresql://postgres.xxxx:mot-de-passe@…', spellcheck: 'false', oninput: (e) => { const r = /postgres\.([a-z0-9]{15,25}):|@db\.([a-z0-9]{15,25})\.supabase/.exec(e.target.value); if (r) adresse.querySelector('input').value = `https://${r[1] || r[2]}.supabase.co`; } });
    return h('section', { class: 'bloc venir' }, h('form', { onsubmit: async (e) => { e.preventDefault(); ok.disabled = true; err.hidden = true; const f = new FormData(e.target); try { const d = { base: f.get('base'), cle: f.get('cle'), adresse: f.get('adresse') }; await (suivre ? api('POST', 'doublon', { ...d, minutes: Number(f.get('minutes')), effacer: f.has('effacer') }) : api('POST', 'transfert', { ...d, garder: f.has('garder') })); await charge(); } catch (x) { if (!x.muet) { err.textContent = x.message; err.hidden = false; } } finally { ok.disabled = false; } } },
      choix, mots, base, h('p', null, 'Dans Supabase : bouton Connect, puis Session pooler. Mettez votre mot de passe dedans'),
      champ('cle', 'Clé secrète', { type: 'password', placeholder: 'sb_secret_…' }), h('p', null, 'Pour copier aussi les fichiers. Dans Supabase : Project Settings, API Keys'), adresse,
      doublon, garder, err, h('div', { class: 'boutons' }, ok)));
  };
  const avance = (e) => {
    const ou = e.etape === 'ok' ? 3 : e.etape === 'finition' ? 2 : Math.max(0, PAS.findIndex((x) => x[0] === e.etape)); const f = e.fichiers; const [fait, total] = ou === 3 ? [f?.fait || 0, f?.total || 0] : [e.fait || 0, e.total || 0];
    return h('section', { class: 'scene seul' }, diamant(), h('h1', { class: 'phrase' }, bel('Ça *arrive*')), h('p', { class: 'sous', role: 'status' }, ou === 2 && e.message ? `Table ${fait + 1} sur ${total} : ${e.message}` : ou === 3 ? `${nb(fait)} fichiers sur ${nb(total)}` : ['Votre base Millions est sauvegardée d’abord', 'Tables, règles et fonctions', 'On vérifie les compteurs'][ou]),
      h('div', { class: 'pas' }, PAS.map(([, nom], i) => h('div', { class: i > ou ? 'dort' : i === ou ? 'marche' : '' }, nom))), h('p', { class: 'sous' }, 'Vous pouvez quitter cette page. Supabase est seulement lu, rien n’y change'));
  };
  const bilan = (e) => {
    const lues = e.tables.reduce((a, t) => a + t.lues, 0); const soucis = e.tables.filter((t) => t.absentes || t.note); const f = e.fichiers || {}; const mauvais = e.etape === 'erreur';
    const nbF = f.ratesEnTout ?? f.rates?.length; const pbF = f.etat === 'rate' ? `Fichiers non copiés : ${f.message}` : f.etat === 'coupe' ? 'Copie des fichiers interrompue, relancez le transfert' : nbF ? `${nb(nbF)} fichier${nbF > 1 ? 's ratés' : ' raté'}, relancez le transfert` : '';
    return [h('section', { class: `recu${mauvais || soucis.length || pbF ? ' reste' : ''}` }, h('h2', null, mauvais ? 'Transfert arrêté' : soucis.length || pbF ? 'Presque tout est là' : 'Tout est là'), h('p', null, mauvais ? e.message : `${nb(lues)} lignes dans ${nb(e.tables.length)} tables${f.etat === 'fini' ? `, ${nb(f.total)} fichiers` : ''}`)),
      pbF && h('div', { class: 'erreur' }, pbF, f.rates?.length ? h('pre', null, f.rates.slice(0, 20).join('\n')) : null),
      soucis.length > 0 && h('div', { class: 'bloc liste' }, soucis.map((t) => h('div', { class: 'ligne' }, h('span', { class: 'type d' }, ic('table-2')), h('div', { class: 'qui' }, h('b', null, t.nom), h('small', null, [t.note, t.absentes > 0 && `${nb(t.absentes)} lignes sur ${nb(t.lues)} n’ont pas pu entrer, une autre ligne d’ici a déjà cette valeur`].filter(Boolean).join('. ')))))),
      e.remarques?.length > 0 && h('div', { class: 'bloc' }, h('h2', null, 'À regarder'), h('pre', null, e.remarques.join('\n')))];
  };
  /** Le doublon tourne : de quand date la copie, et ce qui diffère. */
  const suivi = (d) => {
    const x = d.dernier; const l = x?.tables || []; const ecarts = l.filter((t) => t.absentes || t.note); const plus = l.filter((t) => t.plus && !t.note && !t.absentes); const rate = x && !x.ok; const sansF = x?.ok && x.fichiersOk === false; const lignes = l.reduce((a, t) => a + t.lues, 0);
    const titre = !x ? 'Premier passage en cours' : rate ? 'Dernier passage raté' : ecarts.length || sansF ? 'Presque pareil' : plus.length ? 'Tout Supabase est ici' : 'Pareil des deux côtés';
    const rang = (t, texte) => h('div', { class: 'ligne' }, h('span', { class: 'type d' }, ic('table-2')), h('div', { class: 'qui' }, h('b', null, t.nom), h('small', null, texte)));
    return [h('div', { class: 'pile' }, h('section', { class: `recu${rate || ecarts.length || sansF ? ' reste' : ''}` }, h('h2', null, titre), h('p', null, rate ? x.message : x ? `${nb(lignes)} lignes comparées dans ${nb(l.length)} tables, ${depuis(d.dernierBon)}${plus.length ? '. Des lignes existent seulement ici, elles sont listées plus bas' : ''}${x.fichiersOk === null ? '. Les fichiers ne sont pas suivis : il manque la clé secrète' : ''}` : 'Le résultat s’affichera ici'),
      h('div', { class: 'boutons' }, bt(d.enCours ? 'Passage en cours' : 'Rattraper maintenant', 'refresh-cw', essaie(async () => { await api('POST', 'doublon/maintenant'); await charge(); }), 'noir', { disabled: d.enCours }), bt('Arrêter', 'x', () => confirme('Arrêter le doublon ?', 'Tout ce qui est déjà copié reste ici. Supabase ne change pas. L’accès à Supabase est oublié : il faudra le recoller pour recommencer', 'Arrêter', async () => { await api('DELETE', 'doublon'); montre = ''; await charge(); }), 'gris'))),
    x?.ok && x.message && h('div', { class: 'erreur' }, x.message),
    ecarts.length > 0 && h('div', { class: 'bloc liste' }, ecarts.map((t) => rang(t, [t.note, t.absentes > 0 && `${nb(t.absentes)} lignes sur ${nb(t.lues)} n’ont pas pu entrer, une autre ligne d’ici a déjà cette valeur`].filter(Boolean).join('. ')))),
    x?.remarques?.length > 0 && h('div', { class: 'bloc' }, h('h2', null, 'À regarder'), h('pre', null, x.remarques.join('\n'))),
    h('div', { class: 'etapes' }, h('section', { class: 'bloc' }, h('h2', null, 'Les derniers passages'), d.historique.length ? h('ul', { class: 'passages' }, d.historique.slice(0, 12).map((p) => h('li', { class: p.ok ? '' : 'rate' }, h('span', null, quand(p.quand)), h('b', null, !p.ok ? 'Raté' : p.recues || p.fichiers ? `${nb(p.recues)} ligne${p.recues > 1 ? 's' : ''}${p.fichiers ? `, ${nb(p.fichiers)} fichier${p.fichiers > 1 ? 's' : ''}` : ''}` : 'Rien de neuf')))) : h('p', null, 'Aucun pour l’instant')),
      h('div', { class: 'pile' }, plus.length > 0 && h('section', { class: 'bloc' }, h('h2', null, 'En plus ici'), h('p', null, 'Ces lignes n’existent pas, ou plus, sur Supabase. Millions les garde'), h('ul', { class: 'passages' }, plus.slice(0, 12).map((t) => h('li', null, h('span', null, t.nom), h('b', null, `${nb(t.plus)} ligne${t.plus > 1 ? 's' : ''}`))))),
        h('section', { class: 'bloc' }, h('h2', null, RYTHMES.find((y) => y[0] === d.minutes)[1]), h('p', null, `${d.enCours ? 'Un passage tourne en ce moment' : `Prochain passage : ${quand(d.prochain)}`}. Seules les lignes changées sont lues, pour ne pas user votre trafic Supabase`), h('h2', null, 'Avant de basculer un site'), h('p', null, 'Rattrapez une dernière fois, vérifiez que c’est pareil, puis arrêtez le doublon. Sinon, Supabase écraserait ce que le site écrit ici')))))];
  };
  async function charge() {
    const d = await api('GET', 'doublon'); if (!ici()) return;
    if (d.actif && (d.dernier || !d.enCours)) { if (montre && lit()) return; const c = JSON.stringify([d.enCours, d.dernier?.fin, Math.floor(Date.now() / 60000)]); if (c === montre) return; montre = c; pose(tete('Transfert'), suivi(d)); return; }
    const e = await api('GET', 'transfert'); if (!ici()) return; const cle = e.enCours ? JSON.stringify(e) : `fini${e.etape}`; if (cle === montre) return; const neuf = !montre.startsWith('{') || !e.enCours; montre = cle;
    if (e.enCours) { const s = avance(e); if (!neuf) { $('.scene .sous').textContent = s.querySelector('.sous').textContent; if ($('.pas')?.innerText !== s.querySelector('.pas').innerText || $('.marche')?.textContent !== s.querySelector('.marche').textContent) $('.pas').replaceWith(s.querySelector('.pas')); return; } pose(tete('Transfert'), s); return; }
    pose(tete('Transfert'), e.etape && !d.dernierBon && h('div', { class: 'pile bilan' }, bilan(e)), h('div', { class: 'etapes' }, formulaire(), h('div', { class: 'pile' }, h('section', { class: 'arrive' }, h('h2', null, bel(e.etape ? 'Encore *une fois ?*' : 'Venez *avec tout*')), h('p', null, e.etape ? 'Relancez quand vous voulez : seuls les ajouts et les changements arrivent, rien n’est doublé' : 'Tables, données, règles, fonctions SQL, comptes avec leurs mots de passe, et fichiers'), diamant()),
      h('section', { class: 'bloc' }, h('h2', null, 'Rien ne se perd'), h('p', null, 'Supabase est seulement lu. Ici, on ajoute et on met à jour, et on n’efface que si vous le demandez. Une sauvegarde part avant de commencer'), h('h2', null, 'À refaire à la main'), h('p', null, 'Les Edge Functions, la connexion avec Google ou GitHub, les tâches planifiées et les secrets du Vault')))));
  }
  await charge(); if (ici()) tic = setInterval(() => charge().catch(() => {}), 1500);
}

/* ---------- commandes ---------- */
async function pageCommandes(pose, _, ici) {
  const lire = async () => { const r = await api('GET', 'commandes'); if (ici()) montre(r); };
  const nouvelle = () => fenetre('Nouvelle commande', [champ('nom', 'Nom', { required: true, placeholder: 'ventes-du-jour', spellcheck: 'false' }), champ('description', 'Ce qu’elle montre', { required: true, maxlength: '200', placeholder: 'Les ventes d’aujourd’hui, par produit' }),
    h('label', { class: 'c' }, h('span', null, 'Requête', h('small', null, 'lecture seule, $1 pour une valeur demandée')), h('textarea', { class: 'champ code', name: 'sql', rows: '6', required: true, spellcheck: 'false', placeholder: 'select produit, count(*) from ventes where jour = current_date group by 1' }))], { valider: 'Essayer et garder', action: async (f) => { await api('POST', 'commandes', Object.fromEntries(f)); dire('Commande ajoutée'); await lire(); } });
  const resultat = (c, r) => { const cols = Object.keys(r.lignes[0] || {}); const d = h('dialog', { class: 'large', 'aria-label': c.nom, onclose: () => d.remove() }, h('h2', null, c.nom), h('p', null, `${c.description}${r.total > r.lignes.length ? `. Les ${r.lignes.length} premières lignes sur ${nb(r.total)}` : ''}`), cols.length ? h('div', { class: 'defile', tabindex: '0' }, h('table', null, h('thead', null, h('tr', null, cols.map((x) => h('th', null, h('span', null, x.replaceAll('_', ' ')))))), h('tbody', null, r.lignes.map((l) => h('tr', null, cols.map((x) => h('td', { class: l[x] === null ? 'nul' : '' }, l[x] === null ? '–' : String(l[x]).slice(0, 200)))))))) : vide('Rien à montrer', 'La commande marche, mais ne trouve aucune ligne'), h('div', { class: 'boutons' }, h('button', { type: 'button', class: 'bt noir', onclick: () => d.close() }, 'Fermer'))); document.body.append(d); d.showModal(); };
  const lance = (c) => (c.valeur ? fenetre(c.nom, champ('valeur', c.description, { required: true }), { valider: 'Lancer', action: async (f) => { const r = await api('POST', `commandes/${u(c.nom)}`, { valeur: f.get('valeur') }); setTimeout(() => resultat(c, r)); } }) : essaie(async () => resultat(c, await api('POST', `commandes/${u(c.nom)}`, {})))());
  let marche = true; // l'accès en lecture est ouvert
  const rang = (c) => h('div', { class: 'ligne' }, h('span', { class: 'type d' }, ic(c.prete ? 'zap' : 'star')), h('div', { class: 'qui' }, h('b', null, c.nom), h('small', null, c.description)), marche && rond(`Copier pour Claude : ${c.nom}`, 'copy', copie(`/mcp__millions__${c.nom}`)), marche && rond(`Lancer ${c.nom}`, 'play', () => lance(c)), !c.prete && peut(2) && rond(`Retirer ${c.nom}`, 'trash-2', () => confirme('Retirer cette commande ?', `« ${c.nom} » disparaît d’ici et de Claude. Vos données ne changent pas`, 'Retirer', async () => { await api('DELETE', `commandes/${u(c.nom)}`); await lire(); })));
  const montre = (r) => { marche = r.mcp; const m = r.commandes.filter((c) => !c.prete); pose(tete('Commandes', r.mcp && peut(2) && bt('Nouvelle', 'plus', nouvelle, 'noir')), h('div', { class: 'etapes' }, h('div', { class: 'pile' }, m.length > 0 && h('section', { class: 'bloc liste' }, m.map(rang)), h('section', { class: 'bloc liste' }, r.commandes.filter((c) => c.prete).map(rang))),
    h('section', { class: 'arrive' }, h('h2', null, bel('Un mot, *la réponse*')), h('p', null, r.mcp ? 'Dans Claude, tapez / puis millions : vos commandes sont là. Une nouvelle arrive dès que Claude redémarre' : 'L’accès de Claude est coupé, et les commandes avec. Pour l’ouvrir, sur le serveur : millions regler MILLIONS_MCP_JETON, suivi d’un jeton de 32 caractères au moins'), h('p', null, 'Vous pouvez aussi lui dire : « ajoute une commande qui me donne les ventes du jour ». Il écrit la requête, l’essaie et la garde'), h('p', null, 'Aucune commande ne peut modifier la base')))); };
  await lire();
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
  const apps = h('div'); const lireApps = async () => { const r = await api('GET', 'accord'); apps.replaceChildren(...[listeApps(r.applications, lireApps)].filter(Boolean)); }; if (b.mcp) lireApps().catch(() => {});
  const claude = h('section', { class: 'claude' }, h('div', null, h('h2', null, bel('Votre IA sait tout, *avant vous*')), h('p', null, b.mcp ? `Branchez Claude : à chaque discussion, il lit d’abord le bilan du serveur et vous dit ce qui cloche, avec le remède. ${b.mcpEcrit ? 'Il peut lire et modifier la base.' : 'Il peut lire, jamais modifier.'} Dans un terminal, avec cette commande. Elle contient un jeton : gardez-la pour vous` : 'L’accès est coupé. Pour l’ouvrir, sur le serveur : millions regler MILLIONS_MCP_JETON, suivi d’un jeton de 32 caractères au moins'), b.mcp && si(3, jeton)),
    h('div', { class: 'bulles', 'aria-hidden': 'true' }, h('div', { class: 'bulle moi' }, 'On en est où ?'), h('div', { class: 'reponse' }, marque(), h('div', { class: 'bulle' }, 'Tout tourne. Un point à régler : la table devis est ouverte à tout Internet. Je vous donne la correction ?'))));
  const web = b.mcp && /^https:/.test(b.console) && h('section', { class: 'bloc' }, h('h2', null, 'Sur claude.ai et dans l’application'), h('p', null, 'Dans Claude : Réglages, Connecteurs, Ajouter un connecteur personnalisé. Collez cette adresse, puis dites oui ici'), cle(`${b.console}/mcp`));
  pose(tete('Branchement'), claude, h('div', { class: 'etapes' }, h('div', { class: 'pile' }, web, apps,
    h('section', { class: 'bloc' }, h('h2', null, 'Votre adresse'), h('p', null, 'À mettre à la place de l’ancienne adresse Supabase, partout dans vos sites'), cle(b.adresse), h('h2', null, 'Clé publique'), h('p', null, 'Elle peut aller dans le code de vos pages'), cle(b.clePublique)),
    peut(3) && h('section', { class: 'bloc' }, h('h2', null, 'Clé secrète'), h('p', null, 'Elle ouvre tout, sans aucune règle. Gardez-la sur un serveur, jamais dans une page'), secret)),
  h('div', { class: 'pile' }, b.studio && h('section', { class: 'bloc' }, h('h2', null, 'Studio'), h('p', null, 'Le tableau de bord de Supabase, sur votre serveur. Son nom et son mot de passe, sur le serveur : millions mot-de-passe'), h('div', { class: 'boutons' }, h('a', { class: 'bt noir', href: b.studio, target: '_blank', rel: 'noopener' }, ic('table-2'), 'Ouvrir Studio'))), h('section', { class: 'bloc' }, h('h2', null, 'Dans votre code'), h('p', null, 'La bibliothèque reste la même : seules l’adresse et la clé changent'), h('pre', null, h('code', null, code)), h('div', { class: 'boutons' }, bt('Copier le code', 'copy', copie(code), 'gris'))))));
}

/* ---------- réglages ---------- */
const GROUPES = [['site', 'Votre site', 'Où reviennent les gens, et qui peut s’inscrire'], ['connexion', 'Se connecter avec', 'Un compte que vos visiteurs ont déjà'], ['telephone', 'Téléphone', 'Entrer avec un code reçu par SMS'], ['courriels', 'Courriels', 'Pour confirmer une adresse et changer un mot de passe oublié'], ['alertes', 'Alertes', 'Être prévenu quand quelque chose casse'], ['entreprise', 'Connexion d’entreprise', 'Les gens entrent avec le compte de leur société (SAML)'], ['robots', 'Anti-robot', 'Une preuve demandée à l’entrée, contre les faux comptes'], ['paiements', 'Paiements', 'Stripe, relié aux abonnements'], ['serveur', 'Serveur', 'Limites et sauvegardes']];
const LISTES = { twilio: 'Twilio', twilio_verify: 'Twilio Verify', vonage: 'Vonage', messagebird: 'MessageBird', textlocal: 'Textlocal', turnstile: 'Cloudflare Turnstile', hcaptcha: 'hCaptcha' };
/** Suit une demande jusqu'au bout, même si la console redémarre en route. */
async function suivre(id, max = 200) {
  for (let i = 0; i < max; i++) {
    await new Promise((ok) => { setTimeout(ok, 1000); });
    const r = await api('GET', `reglages/${id}`).catch((e) => { if (e.muet) throw e; return { etat: 'attente' }; });
    if (r.etat === 'ok') return r.texte; if (r.etat === 'erreur') throw new Error(`${r.texte[0].toUpperCase()}${r.texte.slice(1)}`); if (i === 20 && r.etat === 'attente') throw new Error('Le serveur n’a pas pris la demande. Sur le serveur, tapez : millions');
  }
  throw new Error('C’est long. Regardez la vue d’ensemble avant de recommencer');
}
async function pageReglages(pose, _, ici) {
  let d; const lire = async () => { d = await api('GET', 'reglages'); if (ici()) montre(); };
  const envoyer = async (v) => { if (!Object.keys(v).length) return; await suivre((await api('POST', 'reglages', v)).id); dire('C’est en place'); await lire(); };
  const de = (nom) => d.reglages.find((r) => r.nom === nom);
  const saisie = (r) => (r.genre === 'liste' ? h('label', { class: 'c' }, h('span', null, r.titre), h('select', { class: 'champ', name: r.nom }, r.forme.split('|').map((v) => h('option', { value: v, selected: v === r.valeur }, LISTES[v] || v)))) : r.genre === 'choix' ? h('label', { class: 'bascule' }, h('input', { type: 'checkbox', name: r.nom, role: 'switch', checked: r.valeur === 'true' }), h('span', null, r.titre, r.aide && h('small', null, r.aide)))
    : champ(r.nom, r.titre, r.genre === 'secret' ? { type: 'password', autocomplete: 'new-password', placeholder: r.rempli ? 'Déjà rempli. Vide : on n’y touche pas' : '', spellcheck: 'false' } : { value: r.valeur, spellcheck: 'false' }, r.aide || null));
  /** N'envoie que ce qui a bougé : un service dont rien ne change ne redémarre pas. */
  const change = (l, f) => Object.fromEntries(l.map((r) => [r, r.genre === 'choix' ? String(f.has(r.nom)) : String(f.get(r.nom) ?? '').trim()]).filter(([r, v]) => (r.genre === 'secret' ? v : v !== (r.genre === 'choix' ? String(r.valeur === 'true') : r.valeur))).map(([r, v]) => [r.nom, v]));
  const ouvrir = (titre, l, avant) => fenetre(titre, [avant, ...l.map(saisie), h('p', { class: 'note' }, 'Le service concerné redémarre : quelques secondes')], { action: async (f) => envoyer(change(l, f)) }).classList.add('reglettes');
  const fournisseur = (r) => { const c = r.nom.replace('_ENABLED', ''); const l = [r, de(`${c}_CLIENT_ID`), de(`${c}_SECRET`), de(`${c}_URL`)].filter(Boolean); return ouvrir(`Connexion avec ${r.titre}`, l, l.length > 1 && h('div', null, h('p', null, `L’adresse de retour à donner à ${r.titre}`), h('div', { class: 'cle' }, h('code', null, d.retour), rond('Copier', 'copy', copie(d.retour), 'noir')))); };
  /** Toutes les connexions : celles en marche et les plus demandées, puis les autres sur demande. */
  let toutes = false; const connexions = (l) => { const e = l.filter((r) => r.nom.endsWith('_ENABLED')); const vus = e.filter((r, i) => toutes || i < 6 || r.valeur === 'true'); return h('div', { class: 'seaux' }, vus.map((r) => h('button', { type: 'button', class: `bt ${r.valeur === 'true' ? '' : 'gris'}`, 'aria-label': `${r.titre}, ${r.valeur === 'true' ? 'en marche' : 'coupé'}`, onclick: () => fournisseur(r) }, r.valeur === 'true' && ic('check'), r.titre)), vus.length < e.length && bt(`${e.length - vus.length} autres`, 'plus', () => { toutes = true; montre(); }, 'nu')); };
  /** Un seul fournisseur de SMS sert à la fois : on ne montre que ses lignes. */
  const SMS = /^SMS_(TWILIO|VONAGE|MESSAGEBIRD|TEXTLOCAL)_/; const duSms = (r, p) => { const m = SMS.exec(r.nom); return !m || (p || 'twilio').toUpperCase().startsWith(m[1]); };
  const telephone = (titre, l) => { ouvrir(titre, l); const f = [...document.querySelectorAll('dialog form')].at(-1); const s = f.elements.namedItem('SMS_PROVIDER'); const trie = () => { for (const r of l) if (SMS.test(r.nom)) f.elements.namedItem(r.nom).closest('label').hidden = !duSms(r, s.value); }; s.addEventListener('change', trie); trie(); };
  let boites = null; const lireBoites = async () => { boites = await api('GET', 'entreprises').catch(() => null); if (ici()) montre(); };
  const entreprise = () => fenetre('Nouvelle entreprise', [h('p', null, 'Donnez d’abord ces deux adresses à l’entreprise. Elle vous rend l’adresse de sa fiche, ou son contenu'), h('div', { class: 'cle' }, h('code', null, boites.fiche), rond('Copier la fiche', 'copy', copie(boites.fiche), 'noir')), h('div', { class: 'cle' }, h('code', null, boites.retour), rond('Copier le retour', 'copy', copie(boites.retour), 'noir')), champ('domaines', 'Domaine des adresses', { required: true, placeholder: 'exemple.fr', spellcheck: 'false' }, 'plusieurs avec des virgules'), h('label', { class: 'c' }, h('span', null, 'Fiche de l’entreprise', h('small', null, 'adresse https, ou XML')), h('textarea', { class: 'champ code', name: 'fiche', rows: '4', required: true, spellcheck: 'false', placeholder: 'https://login.exemple.fr/metadata.xml' }))], { valider: 'Brancher', action: async (f) => { await api('POST', 'entreprises', Object.fromEntries(f)); dire('Entreprise branchée'); await lireBoites(); } });
  const mesBoites = () => boites?.ouvert && h('div', null, boites.entreprises.map((x) => h('div', { class: 'reglage' }, h('span', null, x.domaines.join(', ')), rond(`Débrancher ${x.domaines[0]}`, 'trash-2', () => confirme('Débrancher cette entreprise ?', `Les gens de ${x.domaines.join(', ')} n’entreront plus avec le compte de leur société. Leurs données restent`, 'Débrancher', async () => { await api('DELETE', `entreprises/${x.id}`); await lireBoites(); })))), h('div', { class: 'boutons debut' }, bt('Brancher une entreprise', 'plus', entreprise, 'gris')));
  const etat = (r) => (r.genre === 'liste' ? LISTES[r.valeur || r.forme.split('|')[0]] : r.genre === 'secret' ? (r.rempli ? 'Rempli' : 'Vide') : r.genre === 'choix' ? (r.valeur === 'true' ? 'Oui' : 'Non') : r.valeur || (/d’origine/.test(r.aide) ? 'D’origine' : 'Vide'));
  const ligne = (r) => h('div', { class: 'reglage' }, h('span', null, r.titre), h('b', { class: ['Vide', 'D’origine'].includes(etat(r)) ? 'pale' : '' }, etat(r)));
  const bloc = ([cle, titre, texte]) => { const l = d.reglages.filter((r) => r.groupe === cle); return h('section', { class: 'bloc' }, h('div', { class: 'haut' }, h('div', null, h('h2', null, titre), h('p', null, texte)), cle !== 'connexion' && bt('Changer', null, () => (cle === 'telephone' ? telephone(titre, l) : ouvrir(titre, l)), 'gris', { 'aria-label': `Changer : ${titre}` })),
    cle === 'connexion' ? connexions(l) : l.filter((r) => (cle === 'telephone' ? (r.nom === 'ENABLE_PHONE_SIGNUP' || de('ENABLE_PHONE_SIGNUP').valeur === 'true') && duSms(r, de('SMS_PROVIDER').valeur) : cle !== 'robots' || r.nom === 'CAPTCHA_ENABLED' || de('CAPTCHA_ENABLED').valeur === 'true')).map(ligne), cle === 'entreprise' && mesBoites()); };
  const cles = () => h('section', { class: 'bloc' }, h('div', { class: 'haut' }, h('div', null, h('h2', null, 'Clés des fonctions'), h('p', null, 'Vos Edge Functions les lisent avec Deno.env.get. Une fois posées, elles ne s’affichent plus')), bt('Ajouter', 'plus', () => fenetre('Nouvelle clé', [champ('nom', 'Nom', { required: true, pattern: '[A-Z][A-Z0-9_]{1,60}', placeholder: 'RESEND_API_KEY', spellcheck: 'false', title: 'En majuscules' }), champ('valeur', 'Valeur', { required: true, type: 'password', autocomplete: 'new-password' })], { action: async (f) => { await api('POST', 'cles', Object.fromEntries(f)); dire('Clé ajoutée'); await lire(); } }), 'gris')),
    d.cles.length ? d.cles.map((c) => h('div', { class: 'reglage' }, h('code', null, c), rond(`Retirer ${c}`, 'trash-2', () => confirme('Retirer cette clé ?', `Les fonctions qui lisent ${c} ne la trouveront plus. Sa valeur ne se récupère pas`, 'Retirer', async () => { await api('DELETE', `cles/${u(c)}`); await lire(); })))) : h('p', null, 'Aucune pour le moment'));
  const montre = () => { const tout = de('MILLIONS_MCP_ECRITURE').valeur === '1';
    pose(tete('Réglages'), h('section', { class: 'claude mode' }, h('div', null, h('h2', null, bel(tout ? 'Claude fait *tout le travail*' : 'Claude regarde, *sans toucher*')), h('p', null, tout ? 'Il crée vos tables, met vos fonctions en ligne et règle le serveur. Une sauvegarde part avant chaque changement de structure, et vos secrets ne passent pas par la discussion' : 'Il lit la base et l’état du serveur, et vous dit quoi faire. Laissez-le faire pour qu’il crée les tables, mette les fonctions en ligne et règle le serveur à votre place')),
      h('div', { class: 'choix', role: 'group', 'aria-label': 'Ce que Claude a le droit de faire' }, [['0', 'Il regarde', 'eye'], ['1', 'Il fait tout', 'zap']].map(([v, t, i]) => h('button', { type: 'button', 'aria-pressed': String((v === '1') === tout), onclick: () => ((v === '1') === tout ? null : v === '1' ? confirme('Laisser Claude tout faire ?', 'Il pourra changer vos données et vos tables, mettre du code en ligne et redémarrer des services. À réserver à votre propre Claude. Redémarrez-le ensuite pour qu’il voie ses nouveaux outils', 'Oui, tout', () => envoyer({ MILLIONS_MCP_ECRITURE: '1' })) : essaie(() => envoyer({ MILLIONS_MCP_ECRITURE: '0' }))()) }, ic(i), t)))),
    h('div', { class: 'etapes egales' }, h('div', { class: 'pile' }, GROUPES.filter((_g, i) => i % 2 === 0).map(bloc)), h('div', { class: 'pile' }, GROUPES.filter((_g, i) => i % 2).map(bloc), cles()))); };
  await lire(); if (ici()) await lireBoites();
}

/* ---------- une demande longue ---------- */
/** Montre où en est une demande faite au serveur. On peut partir : elle continue. */
async function attends(titre, texte, id, max = 900) {
  const dit = h('p', null, texte); const d = h('dialog', { class: 'attente', 'aria-label': titre, onclose: () => d.remove() }, h('form', { method: 'dialog' }, h('h2', null, titre), h('div', { class: 'file', 'aria-hidden': 'true' }, h('i')), dit, h('div', { class: 'boutons' }, h('button', { class: 'bt gris' }, 'Ne pas attendre'))));
  document.body.append(d); d.showModal(); try { return await suivre(id, max); } finally { if (d.isConnected) d.close(); }
}

/* ---------- projets ---------- */
async function pageProjets(pose, _, ici) {
  let l = []; const zone = h('div', { class: 'bloc liste' });
  const lire = async () => { l = await api('GET', 'projets'); if (ici()) montre(); };
  const fait = async (titre, texte, r, fin) => { await attends(titre, texte, r.id); dire(fin); await lire(); };
  const nom = (valeur) => champ('nom', 'Nom', { required: true, pattern: '[a-z][a-z0-9\\-]{1,20}', placeholder: valeur, spellcheck: 'false', title: 'Minuscules, chiffres et tirets' }, 'il entre dans son adresse');
  const place = () => { const libre = l.find((x) => x.libre)?.libre; return h('p', { class: 'note' }, `Un projet prend environ 1,3 Go de mémoire.${libre ? ` Il en reste ${poidsT(libre)} sur ce serveur` : ''}`); };
  const neuf = () => fenetre('Nouveau projet', [h('p', null, 'Sa base, ses comptes, ses clés et sa console, séparés des autres'), nom('boutique'), place()], { valider: 'Créer', action: async (f) => { const r = await api('POST', 'projets/creer', { nom: f.get('nom') }); setTimeout(() => essaie(fait)('Le projet se prépare', 'Deux ou trois minutes. Vos autres projets continuent', r, 'Le projet est prêt')); } });
  const essai = (de) => fenetre(`Copie d’essai de ${de === 'principal' ? 'votre projet' : de}`, [h('p', null, 'La même structure, à part. Essayez-y vos changements, puis publiez-les d’un clic. Rien ne part vers vos visiteurs'), nom(`${de === 'principal' ? 'mon-site' : de}-essai`.slice(0, 20)), h('label', { class: 'bascule' }, h('input', { type: 'checkbox', name: 'donnees', role: 'switch' }), h('span', null, 'Avec les données', h('small', null, 'Vos vraies données seront aussi dans la copie, comptes compris'))), place()], { valider: 'Copier', action: async (f) => { const r = await api('POST', 'projets/creer', { nom: f.get('nom'), copieDe: de, avecDonnees: f.has('donnees') }); setTimeout(() => essaie(fait)('La copie se prépare', 'Deux ou trois minutes. Vos sites continuent', r, 'La copie est prête')); } });
  const changements = essaie(async (x) => {
    const { changements: c } = await api('GET', `projets/${u(x.nom)}`); const vers = x.copieDe === 'principal' ? 'votre projet' : x.copieDe;
    fenetre('Publier les changements', c.length ? [h('p', null, `Ces changements passent sur ${vers}, d’un bloc : tout, ou rien. Une sauvegarde part avant`), h('div', { class: 'journal' }, c.map((m) => h('div', null, h('small', null, `${m.version.slice(6, 8)}/${m.version.slice(4, 6)} ${m.version.slice(8, 10)}:${m.version.slice(10, 12)}`), h('span', null, m.nom.replaceAll('_', ' ')))))] : h('p', null, `Rien de neuf : ${vers} a déjà tout. Un changement de structure compte quand il passe par une migration, faite par Claude ou par la commande supabase db push`), { valider: c.length ? 'Publier' : 'Fermer', action: async () => { if (!c.length) return; const r = await api('POST', 'projets/publier', { nom: x.nom }); setTimeout(() => essaie(fait)('Publication', 'Sauvegarde, puis changements', r, 'C’est en place')); } });
  });
  const retirer = (x) => confirme(`Retirer ${x.nom} ?`, `${x.copieDe ? 'Cette copie' : 'Ce projet'} ne répondra plus. Rien n’est effacé : sa base et ses fichiers sont mis de côté dans /opt/millions/retires, et c’est vous qui les effacez quand vous voulez`, 'Retirer', async () => { const r = await api('POST', 'projets/retirer', { nom: x.nom }); setTimeout(() => essaie(fait)('Retrait', 'Une dernière sauvegarde, puis la mise de côté', r, 'Projet mis de côté')); });
  const montre = () => { garde(zone, () => zone.replaceChildren(...l.map((x) => h('div', { class: 'ligne' }, h('span', { class: `type${x.copieDe ? '' : ' d'}` }, ic(x.copieDe ? 'copy' : 'projets')), h('div', { class: 'qui' }, h('b', null, x.nom === 'principal' ? 'Ce projet' : x.nom), h('small', null, `${x.services ? `${poidsT(x.memoire)}` : 'Arrêté'}${x.copieDe ? `, copie de ${x.copieDe === 'principal' ? 'ce projet' : x.copieDe}` : ''}`)),
    x.copieDe ? bt('Publier', null, () => changements(x), 'gris', { 'aria-label': `Publier les changements de ${x.nom}` }) : rond(`Copie d’essai de ${x.nom === 'principal' ? 'ce projet' : x.nom}`, 'copy', () => essai(x.nom)), x.nom !== 'principal' && h('a', { class: 'bt rond gris', href: x.console, target: '_blank', rel: 'noopener', 'aria-label': `Ouvrir la console de ${x.nom}`, title: 'Ouvrir sa console' }, ic('chevron-right')), x.nom !== 'principal' && rond(`Retirer ${x.nom}`, 'trash-2', () => retirer(x)))))); };
  pose(tete('Projets', bt('Nouveau projet', 'plus', neuf, 'noir')), h('div', { class: 'etapes ample' }, zone, h('section', { class: 'arrive' }, h('h2', null, bel('Plusieurs sites, *un seul serveur*')), h('p', null, 'Chaque projet a sa base et ses clés : un problème chez l’un ne touche pas les autres'), h('p', null, 'Une copie d’essai reprend la structure d’un projet. Vous, ou Claude, y essayez un changement avant de le publier'), h('p', null, 'Chez votre hébergeur de domaine, un seul nom suffit pour tous les projets à venir : *.votre-domaine, vers ce serveur. Le mot de passe d’un projet, sur le serveur : millions -p NOM mot-de-passe'))));
  zone.replaceChildren(squelette()); await lire();
}

/* ---------- équipe ---------- */
const ROLES = [['lecteur', 'Lecture', 'Regarder les tables, les comptes et l’état du serveur. Aucun changement, aucun secret'], ['editeur', 'Édition', 'En plus : changer les données, les tables, les comptes et les fichiers. Il peut donc tout lire dans la base'], ['administrateur', 'Administration', 'En plus : réglages, clés, projets, sauvegardes et retours en arrière. Tout, sauf l’équipe']];
const role = (r) => ROLES.find((x) => x[0] === r)?.[1] ?? 'Propriétaire';
async function pageEquipe(pose, _, ici) {
  const seul = !peut(4); let apps = [];
  const lire = async () => { const [e, a] = await Promise.all([api('GET', 'equipe'), api('GET', 'accord')]); apps = a.applications; if (ici()) montre(e); };
  const choix = (v = 'lecteur') => h('div', { class: 'roles', role: 'radiogroup', 'aria-label': 'Ce que cette personne peut faire' }, ROLES.map(([r, t, x]) => h('label', null, h('input', { type: 'radio', name: 'role', value: r, checked: r === v }), h('span', null, h('b', null, t), h('small', null, x)))));
  const lien = (r) => fenetre(`Le lien de ${r.nom}`, [h('p', null, 'Envoyez-le à cette personne. Il sert une fois, dans les trois jours : elle y choisit son mot de passe'), h('div', { class: 'cle' }, h('code', null, r.lien), rond('Copier', 'copy', copie(r.lien), 'noir'))], { valider: 'C’est fait', action: async () => {} });
  const inviter = () => fenetre('Inviter quelqu’un', [champ('nom', 'Son nom', { required: true, minlength: '2', maxlength: '60', placeholder: 'Léa Martin' }, 'elle entrera avec'), choix()], { valider: 'Créer le lien', action: async (f) => { const r = await api('POST', 'equipe', Object.fromEntries(f)); setTimeout(() => lien(r)); await lire(); } });
  const changer = (x) => fenetre(x.nom, choix(x.role), { action: async (f) => { await api('PATCH', `equipe/${x.id}`, { role: f.get('role') }); dire('C’est changé'); await lire(); } });
  const retirer = (x, attente) => confirme(attente ? `Annuler l’invitation de ${x.nom} ?` : `Retirer ${x.nom} ?`, attente ? 'Le lien ne marchera plus' : `Sa session s’arrête tout de suite, et les applications branchées avec son accès aussi.${x.role === 'administrateur' ? ' Un administrateur a pu copier la clé secrète et le jeton de Claude : changez-les' : x.role === 'editeur' ? ' Un éditeur a pu copier les clés rangées dans la base : changez-les' : ''}`, attente ? 'Annuler l’invitation' : 'Retirer', async () => { await api('DELETE', `equipe/${x.id}`); await lire(); });
  const montre = (e) => pose(tete('Équipe', !seul && bt('Inviter', 'plus', inviter, 'noir')), h('div', { class: 'etapes egales' }, h('div', { class: 'pile' },
    h('section', { class: 'bloc liste' }, h('div', { class: 'ligne' }, figure('P'), h('div', { class: 'qui' }, h('b', null, 'Propriétaire'), h('small', null, 'Entre avec le mot de passe du serveur')), h('span', { class: 'puce ok' }, 'Tout')),
      e.membres.map((x) => h('div', { class: 'ligne' }, figure(x.nom), h('div', { class: 'qui' }, h('b', null, x.nom), h('small', null, `${role(x.role)}, vu ${depuis(x.vu)}`)), !seul && rond(`Changer les droits de ${x.nom}`, 'reglages', () => changer(x)), !seul && rond(`Retirer ${x.nom}`, 'trash-2', () => retirer(x)))),
      e.invitations.map((x) => h('div', { class: 'ligne' }, h('span', { class: 'initiale attend' }, ic('clock')), h('div', { class: 'qui' }, h('b', null, x.nom), h('small', null, `Invitation envoyée, ${role(x.role).toLowerCase()}. Valable jusqu’au ${quand(x.jusque)}`)), !seul && rond(`Annuler l’invitation de ${x.nom}`, 'x', () => retirer(x, true))))),
    listeApps(apps, lire)),
  h('section', { class: 'bloc' }, h('h2', null, 'Qui a fait quoi'), e.journal.length ? h('div', { class: 'journal carnet' }, e.journal.map((x) => h('div', null, h('small', null, quand(x.quand)), h('span', null, h('b', null, x.qui), ` ${courbe(x.quoi)}`)))) : h('p', null, 'Les changements faits ici et par Claude s’inscriront là'))));
  await lire();
}
/** Les applications à qui quelqu'un a dit oui : claude.ai et les autres. */
const listeApps = (apps, lire) => apps.length > 0 && h('section', { class: 'bloc liste' }, apps.map((x) => h('div', { class: 'ligne' }, h('span', { class: 'type d' }, ic('zap')), h('div', { class: 'qui' }, h('b', null, x.maison), h('small', null, `${x.tout ? 'Peut tout faire' : 'Lecture seule'}, pour ${x.qui}. Vu ${depuis(x.vu)}`)), rond(`Débrancher ${x.maison}`, 'trash-2', () => confirme(`Débrancher ${x.maison} ?`, 'Son accès s’arrête tout de suite. Vous pourrez le rebrancher', 'Débrancher', async () => { await api('DELETE', `accord/${x.id}`); await lire(); })))));
const monAcces = () => fenetre(moi.nom, [h('p', null, `${role(moi.role)}. ${ROLES.find((x) => x[0] === moi.role)?.[2] ?? ''}`), champ('ancien', 'Mot de passe actuel', { type: 'password', required: true, autocomplete: 'current-password' }), champ('nouveau', 'Nouveau mot de passe', { type: 'password', required: true, minlength: '12', autocomplete: 'new-password' }, '12 caractères au moins')], { valider: 'Changer', action: async (f) => { await api('POST', 'moi', Object.fromEntries(f)); dire('Mot de passe changé'); } });

/* ---------- arriver par un lien ---------- */
const centre = (...x) => $('#app').replaceChildren(h('div', { class: 'entree' }, ...x));
const refait = (chemin) => { history.replaceState(null, '', chemin); va(); };
async function invitation() {
  const jeton = location.hash.slice(1); const err = h('p', { class: 'erreur', hidden: true, role: 'alert' }); let i;
  try { i = await api('POST', 'invitation', { jeton }); } catch (e) { centre(h('form', { onsubmit: (x) => { x.preventDefault(); refait('/'); } }, diamant(), h('h1', null, bel('Ce lien *a déjà servi*')), h('p', null, `${e.message} Si vous avez déjà choisi votre mot de passe, entrez avec`), h('button', { class: 'bt noir' }, 'Aller à l’entrée'))); return; }
  centre(h('form', { onsubmit: async (e) => { e.preventDefault(); err.hidden = true; try { await api('POST', 'invitation', { jeton, motDePasse: new FormData(e.target).get('m') }); refait('/'); } catch (x) { err.textContent = x.message; err.hidden = false; } } },
    diamant(), h('h1', null, bel(`Bienvenue, *${i.nom.split(' ')[0].replaceAll('*', '')}*`)), h('p', null, `${ROLES.find((x) => x[0] === i.role)[2]}. Vous entrerez avec le nom « ${i.nom} »`), h('input', { type: 'text', value: i.nom, autocomplete: 'username', hidden: true, readonly: true }), h('input', { class: 'champ', type: 'password', name: 'm', placeholder: 'Choisissez un mot de passe', 'aria-label': 'Choisissez un mot de passe, 12 caractères au moins', autocomplete: 'new-password', minlength: '12', required: true, autofocus: true }), err, h('button', { class: 'bt noir' }, 'Entrer')));
}
async function accord() {
  const demande = Object.fromEntries(new URLSearchParams(location.search)); let a; let tout = false; const err = h('p', { class: 'erreur', hidden: true, role: 'alert' });
  try { a = await api('GET', `accord/demande${location.search}`); } catch (e) { if (!e.muet) centre(h('form', { onsubmit: (x) => { x.preventDefault(); refait('/'); } }, diamant(), h('h1', null, bel('Rien *n’a été accordé*')), h('p', null, e.message), h('button', { class: 'bt noir' }, 'Aller à la console'))); return; }
  const dit = h('p', { class: 'note' }); const explique = () => { dit.textContent = tout ? 'Il pourra changer vos données et vos tables, mettre du code en ligne et régler le serveur. À réserver à votre propre compte' : 'Il lira la base et l’état du serveur, sans rien pouvoir changer. Les mots de passe et les clés restent cachés'; for (const b of document.querySelectorAll('.choix button')) b.setAttribute('aria-pressed', String((b.dataset.v === '1') === tout)); };
  const repond = (oui) => async (e) => { e.preventDefault(); try { const r = await api('POST', 'accord/reponse', { demande, oui, tout }); location.href = r.vers; } catch (x) { err.textContent = x.message; err.hidden = false; } };
  centre(h('form', { class: 'accord', onsubmit: repond(true) }, diamant(), h('h1', null, bel(`${a.maison} *demande à entrer*`)), h('p', null, `Dans ${location.hostname}, avec votre accès de ${moi.nom.toLowerCase() === 'propriétaire' ? 'propriétaire' : moi.nom}. Vous revenez ensuite sur ${a.vers}`),
    a.peutTout && h('div', { class: 'choix', role: 'group', 'aria-label': 'Ce qu’il pourra faire' }, [['0', 'Il regarde', 'eye'], ['1', 'Il fait tout', 'zap']].map(([v, t, i]) => h('button', { type: 'button', 'data-v': v, 'aria-pressed': 'false', onclick: () => { tout = v === '1'; explique(); } }, ic(i), t))), dit, err, h('button', { class: 'bt noir' }, 'Autoriser'), h('button', { type: 'button', class: 'bt gris', onclick: repond(false) }, 'Refuser')));
  explique(); document.title = `${a.maison} demande à entrer · Millions`;
}

addEventListener('hashchange', va);
va();
