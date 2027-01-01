// La veille : regarde le serveur et la base en continu, garde la trace de ce qui arrive, prévient, et résume tout pour un assistant.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { gardien } from './fichier.mjs';

const H = 3600e3; const J = 24 * H;
const nb = (n) => Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ');
const go = (o) => `${(o / 1e9).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go`;

// Chaque contrôle rend des lignes { objet, ...}. « texte » en fait un problème. Rien ici ne lit le contenu des tables.
const API = "(has_schema_privilege(r.rolname, n.oid, 'usage') and has_table_privilege(r.rolname, c.oid, 'select, insert, update, delete'))";
const EXPOSEE = `exists(select from pg_roles r where r.rolname in ('anon','authenticated') and ${API})`;
const CONTROLES = [
  { cle: 'sans-protection', gravite: 'urgent', sql: `select c.relname objet from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and not c.relrowsecurity and ${EXPOSEE} order by 1`,
    texte: (o) => [`La table ${o.objet} est ouverte à tout Internet`, 'La protection par ligne est éteinte : la clé publique suffit pour y accéder.', `alter table public."${o.objet}" enable row level security; puis écrire des règles`] },
  { cle: 'ecriture-libre', gravite: 'attention', sql: `select p.tablename||' ('||p.policyname||')' objet, p.tablename t, p.cmd action from pg_policies p where p.schemaname='public' and p.permissive='PERMISSIVE' and p.cmd<>'SELECT' and p.roles && array['public','anon','authenticated']::name[] and coalesce(p.with_check, p.qual)='true'
      and (p.cmd<>'INSERT' or p.roles && array['public','anon']::name[]) order by 1`,
    texte: (o) => [`N'importe qui peut écrire dans ${o.t}`, `La règle ${o.objet} accepte tout (${o.action}).`, 'Limiter la règle à (select auth.uid()) = la colonne du propriétaire'] },
  { cle: 'vue-ouverte', gravite: 'attention', sql: `select c.relname objet from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('v','m') and not coalesce(c.reloptions::text[] && array['security_invoker=true','security_invoker=on','security_invoker=1'], false) and exists(select from pg_roles r where r.rolname in ('anon','authenticated') and has_table_privilege(r.rolname,c.oid,'select')) and not exists(select from pg_depend d where d.objid=c.oid and d.deptype='e') order by 1`,
    texte: (o) => [`La vue ${o.objet} contourne les règles d'accès`, 'Elle lit les tables avec les droits de son propriétaire.', `alter view public."${o.objet}" set (security_invoker = on); pour une vue matérialisée, retirer l'accès à anon et authenticated`] },
  { cle: 'cle-en-dur', gravite: 'attention', sql: `select objet from (select 'La fonction '||p.proname objet, p.prosrc t from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname !~ '^pg_' and n.nspname not in ('information_schema','auth','storage','realtime','vault','extensions','graphql','graphql_public','net','cron','pgbouncer','supabase_functions')
      union all select 'Le déclencheur '||g.tgname, pg_get_triggerdef(g.oid) from pg_trigger g where not g.tgisinternal) x where t ~ '(eyJ[A-Za-z0-9_-]{8,}[.][A-Za-z0-9_-]{8,}[.][A-Za-z0-9_-]{8,}|(sb_secret|sk_live|rk_live|whsec)_[A-Za-z0-9_-]{8,})' order by 1`,
    texte: (o) => [`${o.objet} contient une clé écrite en clair`, 'Toute personne qui a un accès en lecture, Claude compris, peut la lire.', 'Ranger la clé dans le Vault (select vault.create_secret(...)), la lire depuis la fonction, puis changer la clé'] },
  { cle: 'sans-regle', gravite: 'conseil', sql: `select c.relname objet from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and c.relrowsecurity and not exists(select from pg_policy p where p.polrelid=c.oid) and ${EXPOSEE} order by 1`,
    texte: (o) => [`La table ${o.objet} n'a aucune règle`, 'Vos sites n\'y voient rien. C\'est voulu si seul votre serveur s\'en sert.', 'Ajouter une règle, ou retirer l\'accès à anon et authenticated'] },
  { cle: 'sans-cle', gravite: 'conseil', sql: `select c.relname objet from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and not c.relispartition and not exists(select from pg_index i where i.indrelid=c.oid and i.indisprimary) order by 1`,
    texte: (o) => [`La table ${o.objet} n'a pas de clé primaire`, 'Impossible de désigner une ligne précise, et un transfert peut la doubler.', 'Ajouter une colonne id en clé primaire'] },
  { cle: 'lien-sans-index', gravite: 'conseil', sql: `select c.relname||'.'||a.attname objet, c.relname t, a.attname col from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum=k.conkey[1] where k.contype='f' and n.nspname='public' and not exists(select from pg_index i where i.indrelid=c.oid and i.indkey[0]=k.conkey[1]) order by 1`,
    texte: (o) => [`Le lien ${o.objet} n'a pas d'index`, 'Les recherches et les suppressions ralentiront quand la table grandira.', `create index on public."${o.t}" ("${o.col}")`] },
  { cle: 'compteur-plein', gravite: 'attention', sql: `select s.sequencename objet, (100.0*s.last_value/least(s.max_value, case when t.typname='int4' then 2147483647 when t.typname='int2' then 32767 else 9223372036854775807 end))::int part from pg_sequences s join pg_namespace n on n.nspname=s.schemaname join pg_class c on c.relname=s.sequencename and c.relnamespace=n.oid join pg_depend d on d.objid=c.oid and d.deptype in ('a','i') and d.refobjsubid>0 join pg_attribute a on a.attrelid=d.refobjid and a.attnum=d.refobjsubid join pg_type t on t.oid=a.atttypid
      where s.schemaname='public' and s.last_value > 0.8*least(s.max_value, case when t.typname='int4' then 2147483647 when t.typname='int2' then 32767 else 9223372036854775807 end)`,
    texte: (o) => [`Le compteur ${o.objet} est rempli à ${o.part} %`, 'Une fois plein, plus aucune ligne ne pourra être ajoutée.', 'Passer la colonne en bigint'] },
  { cle: 'paiement-perdu', gravite: 'attention', sql: "select count(*)::int objet, min(id) premier from public.evenements_stripe where traite_le is null and recu_le < now()-interval '1 hour' having count(*)>0",
    texte: (o) => [`${o.objet} événement${o.objet > 1 ? 's' : ''} de paiement sans compte`, 'Stripe a prévenu, mais on ne sait pas à quel compte c\'est.', `Regarder public.evenements_stripe où traite_le est vide (premier : ${o.premier}), puis ajouter le client dans public.clients_paiement`], unique: true },
];
const VIFS = [
  { cle: 'requete-longue', gravite: 'attention', sql: "select count(*)::int objet, max(extract(epoch from now()-query_start))::int s from pg_stat_activity where backend_type='client backend' and state='active' and pid<>pg_backend_pid() and now()-query_start > interval '60 seconds' and application_name not in ('pg_dump') having count(*)>0",
    texte: (o) => [`${o.objet} requête${o.objet > 1 ? 's' : ''} dure${o.objet > 1 ? 'nt' : ''} depuis plus d'une minute`, `La plus longue tourne depuis ${o.s} secondes.`, 'Regarder pg_stat_activity, puis ajouter un index ou arrêter la requête'], unique: true },
  { cle: 'transaction-oubliee', gravite: 'attention', sql: "select count(*)::int objet from pg_stat_activity where state like 'idle in transaction%' and now()-state_change > interval '5 minutes' having count(*)>0",
    texte: () => ['Une transaction est restée ouverte', 'Elle peut bloquer les autres et empêcher le ménage de la base.', 'Trouver le programme en cause dans pg_stat_activity'], unique: true },
  { cle: 'blocage', gravite: 'attention', sql: "select count(*)::int objet from pg_stat_activity where wait_event_type='Lock' and now()-query_start > interval '20 seconds' having count(*)>0",
    texte: (o) => [`${o.objet} requête${o.objet > 1 ? 's' : ''} attend${o.objet > 1 ? 'ent' : ''} derrière une autre`, 'Quelqu\'un tient un verrou depuis plus de 20 secondes.', 'select pid, pg_blocking_pids(pid), query from pg_stat_activity where wait_event_type=\'Lock\''], unique: true },
  { cle: 'inscriptions', gravite: 'attention', sql: "select h objet, (j/168.0)::float8 moyenne from (select count(*) filter (where created_at>now()-interval '1 hour')::int h, count(*) filter (where created_at<=now()-interval '1 hour')::int j from auth.users where created_at>now()-interval '169 hours') x where h>=30 and h>10*j/168.0",
    texte: (o) => [`${nb(o.objet)} inscriptions en une heure`, `D'habitude, c'est environ ${nb(o.moyenne)} par heure. Un succès, ou des robots.`, 'Regarder les adresses dans Comptes ; au besoin, exiger la confirmation par courriel ou un captcha'], unique: true },
];

// Un pic de quelques secondes n'est pas un problème : ces quatre-là doivent durer avant d'alerter, et rester calmes autant avant d'être dits réglés.
const CHARGE = new Set(['processeur', 'memoire', 'connexions', 'guichet-plein']);

export function creerVeille({ dossier, etat, bassin, nom, alerteUrl, battementUrl, periode = 30000, duree = 180000 }) {
  const F = path.join(dossier, '.veille.json');
  let m = null; let vu = {}; const haut = {}; const calme = {}; let dernier = 0; let dernierFond = 0; let fond = []; let enCours = null; let fondCasse = false;
  const lire = async () => { if (m) return; try { m = JSON.parse(await fsp.readFile(F, 'utf8')); } catch { m = {}; } m.ouverts ||= {}; m.journal ||= []; m.mesures ||= []; };
  const garder = gardien(F, () => m);

  /** Discord coupe à 2 000 caractères : un long message part en plusieurs, entre deux paragraphes. */
  const morceaux = (texte, max = 1900) => texte.split('\n\n').reduce((l, p) => { const x = p.slice(0, max); if (l.length && l.at(-1).length + x.length + 2 <= max) l[l.length - 1] += `\n\n${x}`; else l.push(x); return l; }, []);
  /** Une alerte qui ne part pas est gardée, et retentée au passage suivant. */
  async function vider(neuve) {
    const l = m.aEnvoyer; if (!alerteUrl || !l?.length) return;
    if (!neuve && m.envoi?.ok === false && Date.now() - new Date(m.envoi.quand) < Math.min(120000, periode * 2)) return;
    while (l.length && await envoyer(l[0])) l.shift();
  }
  async function envoyer(texte) {
    const discord = /^https:\/\/(\w+\.)?discord(app)?\.com\//.test(alerteUrl); const slack = alerteUrl.startsWith('https://hooks.slack.com/');
    const corps = discord ? JSON.stringify({ content: texte, allowed_mentions: { parse: [] } }) : slack ? JSON.stringify({ text: texte }) : texte;
    const r = await fetch(alerteUrl, { method: 'POST', body: corps, headers: { 'content-type': discord || slack ? 'application/json' : 'text/plain; charset=utf-8' }, signal: AbortSignal.timeout(10000), redirect: 'error' }).catch((e) => ({ ok: false, status: e.message }));
    m.envoi = r.ok ? { ok: true, quand: new Date().toISOString() } : { ok: false, quand: new Date().toISOString(), erreur: String(r.status) };
    if (!r.ok) console.error('Alerte non envoyée, je réessaierai :', r.status); return r.ok;
  }
  const jouer = async (liste) => (await Promise.all(liste.map(async (c) => {
    const r = await bassin.query(c.sql).catch((e) => { if (!['42P01', '42703', '42501', '3F000'].includes(e.code)) throw e; return { rows: [] }; });
    return r.rows.map((o) => { const [titre, detail, remede] = c.texte(o); return { cle: c.unique ? c.cle : `${c.cle}:${o.objet}`, gravite: c.gravite, titre, detail, remede }; });
  }))).flat();
  async function lentes() {
    const ou = (await bassin.query("select n.nspname s from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pg_stat_statements'")).rows[0]?.s; if (!ou) return [];
    const r = await bassin.query(`select queryid::text id, calls::float8 fois, mean_exec_time ms, left(regexp_replace(query,'\\s+',' ','g'),300) q from "${ou.replaceAll('"', '""')}".pg_stat_statements where calls>=20 and mean_exec_time>200 and query !~* '^(copy|vacuum|create|alter|refresh)' and query not like '<%' order by calls*mean_exec_time desc limit 5`).catch(() => ({ rows: [] }));
    return r.rows.map((o) => ({ cle: `lente:${o.id}`, gravite: 'conseil', titre: `Une requête prend ${nb(o.ms)} ms en moyenne`, detail: `Lancée ${nb(o.fois)} fois : ${o.q}`, remede: 'Lancer explain dessus, puis ajouter l\'index qui manque' }));
  }
  async function mesurer(e) {
    if (!e.base) return; const der = m.mesures.at(-1); if (der && Date.now() - der.t < H) return;
    const l = (await bassin.query("select relname n, greatest(n_live_tup,0)::float8 l from pg_stat_user_tables where schemaname='public' order by 2 desc limit 100")).rows;
    m.mesures.push({ t: Date.now(), comptes: e.comptes, base: e.base.taille, disque: e.disque?.utilise ?? null, lignes: Object.fromEntries(l.map((x) => [x.n, x.l])) });
    m.mesures = m.mesures.filter((x) => Date.now() - x.t < 15 * J);
  }
  function duServeur(e, ext) {
    const l = []; const p = (cle, gravite, titre, detail, remede) => l.push({ cle, gravite, titre, detail, remede });
    for (const s of e.services) if (!s.ok) p(`panne:${s.cle}`, 'urgent', `${s.nom} ne répond plus`, 'Vos sites sont touchés.', 'Sur le serveur : millions, puis millions journaux et millions redemarrer');
    if (e.guichet?.panne) p('guichet', 'urgent', 'Le guichet ne répond plus', 'Les messages envoyés par lui et les paiements n\'arrivent plus. Stripe renverra les siens.', 'Sur le serveur : millions journaux guichet, puis millions redemarrer guichet');
    else if (e.guichet?.base === false && e.base) p('guichet', 'urgent', 'Le guichet n\'arrive plus à joindre la base', 'Les messages envoyés par lui et les paiements attendent. Stripe renverra les siens.', 'Sur le serveur : millions journaux guichet, puis millions redemarrer guichet');
    else if (e.guichet?.attente > 10000) p('guichet-plein', 'attention', `${nb(e.guichet.attente)} messages font la queue au guichet`, 'Ils arrivent plus vite que la base ne les écrit.', 'Regarder les requêtes en cours, ou prendre un serveur plus grand');
    const d = e.disque && e.disque.utilise / e.disque.total;
    if (d > 0.92) p('disque', 'urgent', `Le disque est plein à ${nb(d * 100)} %`, 'Une base sans place s\'arrête.', 'Agrandir le disque ou effacer de gros fichiers inutiles');
    else if (d > 0.85) p('disque', 'attention', `Le disque est plein à ${nb(d * 100)} %`, `${go(e.disque.total - e.disque.utilise)} libres.`, 'Prévoir de la place');
    const a = m.mesures.find((x) => x.disque !== null && Date.now() - x.t > J); // au moins un jour de recul
    if (d && a) { const parJour = (e.disque.utilise - a.disque) / ((Date.now() - a.t) / J); const reste = (e.disque.total - e.disque.utilise) / parJour; if (parJour > 0 && reste < 21) p('disque-bientot', 'attention', `Le disque sera plein dans environ ${nb(Math.max(1, reste))} jour${reste >= 1.5 ? 's' : ''}`, `Il grossit de ${go(parJour)} par jour.`, 'Agrandir le disque, ou trouver ce qui grossit'); }
    if (e.memoire.utilise / e.memoire.total > 0.9) p('memoire', 'attention', 'La mémoire est presque pleine', `${go(e.memoire.utilise)} sur ${go(e.memoire.total)}.`, 'Regarder docker stats, ou prendre un serveur plus grand');
    if (e.processeur.part > 0.9) p('processeur', 'attention', 'Le processeur est au maximum', 'Les réponses ralentissent.', 'Chercher la requête ou le service en cause');
    if (e.base && e.base.connexions / e.base.connexions_max > 0.8) p('connexions', 'attention', 'Presque plus de connexions à la base', `${e.base.connexions} sur ${e.base.connexions_max}.`, 'Faire passer vos serveurs par le port 6543');
    const w = e.doublon;
    if (w?.actif) {
      const age = Date.now() - new Date(w.dernierBon || w.depuis); const ecarts = (w.dernier?.tables || []).filter((t) => t.absentes || t.note);
      if (age > Math.max(3 * w.minutes * 60000, H)) p('doublon', 'attention', 'Le doublon avec Supabase est en retard', `${w.dernierBon ? `Dernier passage réussi il y a ${nb(age / H)} h` : 'Aucun passage réussi'}${w.dernier?.message ? ` : ${w.dernier.message}` : ''}.`, 'Ouvrir la page Transfert. Si le mot de passe Supabase a changé, arrêter puis relancer le doublon');
      else if (ecarts.length) p('doublon-ecart', 'attention', `Le doublon diffère de Supabase dans ${nb(ecarts.length)} table${ecarts.length > 1 ? 's' : ''}`, ecarts.slice(0, 5).map((t) => t.nom).join(', '), 'Ouvrir la page Transfert pour voir pourquoi, avant de basculer un site');
      else if (w.dernier?.fichiersOk === false) p('doublon-fichiers', 'attention', 'Des fichiers de Supabase manquent ici', `${w.dernier.message}.`, 'Ouvrir la page Transfert et lancer un passage. S\'ils manquent encore, relancer le doublon avec une clé secrète neuve');
    }
    if (ext.erreur) p('sauvegarde', 'urgent', 'La dernière sauvegarde a échoué', ext.erreur, 'Vérifier la place sur le disque, puis relancer une sauvegarde');
    else if (!e.sauvegarde) p('sauvegarde', 'attention', 'Aucune sauvegarde', 'Rien à remettre en cas de problème.', 'Lancer une sauvegarde');
    else if (e.sauvegardeEnRetard) p('sauvegarde', 'attention', 'Les sauvegardes ont pris du retard', `La dernière date de ${nb((Date.now() - new Date(e.sauvegarde.date)) / H)} heures.`, 'Sur le serveur : millions journaux sauvegarde');
    const c = e.continu; const vieux = c && Date.now() - (c.jusque || 0);
    if (c && !c.ok) p('continu', 'attention', 'Le journal continu est en panne', `${c.message || 'Il ne note plus rien'}. On ne peut plus revenir à une minute récente.`, 'Sur le serveur : millions journaux continu');
    else if (c?.depuis && vieux > 15 * 60000) p('continu', 'attention', 'Le journal continu a pris du retard', `On ne peut pas revenir plus tard que ${nb(vieux / 60000)} minutes en arrière.`, 'Sur le serveur : millions journaux continu');
    if (e.secours?.etat === 'muet') p('secours', 'attention', 'Le serveur de secours ne répond plus', `Plus de nouvelles depuis ${nb((Date.now() - e.secours.vu) / 60000)} minutes. Si celui-ci meurt, rien ne prendra la suite.`, 'Sur le serveur de secours : millions');
    else if (e.secours?.etat === 'erreur' || (e.secours?.etat === 'ok' && e.secours.message)) p('secours', 'attention', 'Le serveur de secours demande un geste', `Il le dit ainsi : ${e.secours.message}.`, 'Sur ce serveur : millions secours, avec l\'adresse du second');
    if (!ext.copie) p('copie', 'attention', 'Les sauvegardes ne quittent pas ce serveur', 'Si le serveur meurt, elles meurent avec lui.', 'Sur le serveur : millions copie utilisateur@autre-serveur');
    else if (Date.now() - ext.copie > 49 * H) p('copie', 'attention', 'La copie externe des sauvegardes est en retard', `La dernière date de ${nb((Date.now() - ext.copie) / J)} jours.`, 'Sur le serveur : millions copie, et lire son message');
    // « supabase-mail » est l'exemple de Supabase : ce serveur-là n'existe pas.
    if (process.env.MILLIONS_COURRIELS === 'supabase-mail') p('courriels', 'attention', 'Les courriels ne partent pas', 'Personne ne peut confirmer son inscription ni retrouver un mot de passe oublié.', 'Sur le serveur : millions reglages, lignes SMTP_');
    return l;
  }
  async function passage(tout) {
    await lire(); const e = await etat(); const debout = !!e.base;
    const ext = { erreur: (await fsp.readFile(path.join(dossier, '.erreur'), 'utf8').catch(() => null))?.slice(0, 300), copie: (await fsp.stat(path.join(dossier, '.copie-externe')).catch(() => null))?.mtimeMs };
    let vifs = []; let baseLue = debout;
    if (debout) try {
      vifs = await jouer(VIFS);
      if (tout || Date.now() - dernierFond > 10 * 60000) { fond = [...await jouer(CONTROLES), ...await lentes()]; dernierFond = Date.now(); await mesurer(e); }
      fondCasse = false;
    } catch (x) { baseLue = false; if (!fondCasse) console.error('Veille de la base incomplète :', x.message); fondCasse = true; }
    const la = new Map(duServeur(e, ext).concat(vifs, fond).map((x) => [x.cle, x]));
    // Base injoignable : on ne sait plus rien d'elle, donc on ne déclare rien de réglé la concernant.
    const deBase = (cle) => [...CONTROLES, ...VIFS].some((c) => cle.split(':')[0] === c.cle) || cle.startsWith('lente:');
    const quand = new Date().toISOString(); const neufs = []; const finis = []; const suite = {};
    for (const c of CHARGE) if (la.has(c)) { haut[c] ??= Date.now(); delete calme[c]; } else { calme[c] ??= Date.now(); delete haut[c]; }
    for (const [cle, x] of la) {
      if (m.ouverts[cle]) { const change = m.ouverts[cle].gravite !== x.gravite && x.gravite === 'urgent'; m.ouverts[cle] = { ...x, depuis: m.ouverts[cle].depuis }; if (change) neufs.push(x); continue; }
      if (CHARGE.has(cle)) { if (Date.now() - haut[cle] >= duree) { m.ouverts[cle] = { ...x, depuis: new Date(haut[cle]).toISOString() }; neufs.push(x); } continue; }
      suite[cle] = (vu[cle] || 0) + 1; // deux passages de suite avant d'y croire, sauf réglage de la base
      if (suite[cle] >= 2 || tout || deBase(cle) && !VIFS.some((v) => v.cle === cle)) { m.ouverts[cle] = { ...x, depuis: quand }; delete suite[cle]; neufs.push(x); }
    }
    vu = suite;
    for (const [cle, x] of Object.entries(m.ouverts)) if (!la.has(cle) && (baseLue || !deBase(cle)) && !(CHARGE.has(cle) && Date.now() - calme[cle] < duree)) { delete m.ouverts[cle]; finis.push(x); }
    for (const x of neufs) m.journal.unshift({ quand, quoi: 'apparu', gravite: x.gravite, titre: x.titre });
    for (const x of finis) m.journal.unshift({ quand, quoi: 'réglé', gravite: x.gravite, titre: x.titre });
    m.journal = m.journal.slice(0, 300);
    const crie = (l) => l.filter((x) => x.gravite !== 'conseil'); const [a, b] = [crie(neufs), crie(finis)];
    const neuve = alerteUrl && a.length + b.length > 0; m.aEnvoyer ||= [];
    if (neuve) m.aEnvoyer = [...m.aEnvoyer, ...morceaux([...a.map((x) => `${x.gravite === 'urgent' ? 'URGENT' : 'À voir'} : ${x.titre}. ${x.detail}\n→ ${x.remede}`), ...b.map((x) => `Réglé : ${x.titre}`)].join('\n\n') + `\n\n${nom}`)].slice(-30);
    await vider(neuve);
    if (battementUrl) await fetch(battementUrl, { signal: AbortSignal.timeout(8000) }).catch(() => {});
    dernier = Date.now(); await garder().catch((x) => console.error('Veille non enregistrée :', x.message)); return e;
  }
  const examiner = (tout) => { enCours = (enCours || Promise.resolve()).catch(() => {}).then(() => passage(tout)); return enCours; };
  const RANG = { urgent: 0, attention: 1, conseil: 2 };
  const ouverts = () => Object.values(m?.ouverts || {}).sort((a, b) => RANG[a.gravite] - RANG[b.gravite] || b.depuis.localeCompare(a.depuis));

  function evolution(jours) {
    const n = m.mesures.at(-1); const a = m.mesures.find((x) => Date.now() - x.t <= jours * J + H / 2); if (!n || !a || n.t - a.t < H / 2) return null;
    const lignes = Object.keys(n.lignes).map((t) => ({ table: t, lignes: n.lignes[t], de_plus: n.lignes[t] - (a.lignes[t] ?? 0), nouvelle: !(t in a.lignes) || undefined })).filter((x) => x.de_plus || x.nouvelle).sort((x, y) => y.de_plus - x.de_plus).slice(0, 15);
    return { depuis: new Date(a.t).toISOString(), comptes_de_plus: n.comptes != null && a.comptes != null ? n.comptes - a.comptes : null, base_octets_de_plus: n.base - a.base, tables_qui_bougent: lignes };
  }
  async function bilan() {
    const e = await examiner(true); const l = ouverts(); const n = (g) => l.filter((x) => x.gravite === g).length; const urg = n('urgent'); const att = n('attention');
    return {
      verdict: urg ? `${urg} problème${urg > 1 ? 's' : ''} urgent${urg > 1 ? 's' : ''}, à dire tout de suite` : att ? `Ça marche, ${att} point${att > 1 ? 's' : ''} à régler` : 'Tout va bien',
      examine_le: new Date(dernier).toISOString(), controles_de_la_base_complets: !!e.base && !fondCasse, problemes: l,
      derniers_evenements: m.journal.slice(0, 30), sur_24_heures: evolution(1), sur_7_jours: evolution(7),
      serveur: { services: e.services.map((s) => ({ nom: s.nom, ok: s.ok })), memoire: `${go(e.memoire.utilise)} sur ${go(e.memoire.total)}`, disque: e.disque && `${go(e.disque.utilise)} sur ${go(e.disque.total)}`, processeur: `${nb(e.processeur.part * 100)} % de ${e.processeur.coeurs} cœurs`, comptes: e.comptes, base: e.base && go(e.base.taille), connexions: e.base && `${e.base.connexions} sur ${e.base.connexions_max}`, derniere_sauvegarde: e.sauvegarde?.date ?? null },
      doublon_avec_supabase: e.doublon?.actif ? { a_jour_au: e.doublon.dernierBon, identique: e.doublon.identique, toutes_les_minutes: e.doublon.minutes } : 'arrêté',
      alertes_envoyees: alerteUrl ? m.envoi || 'Branchées, aucune envoyée' : 'Non branchées : MILLIONS_ALERTE_URL est vide, personne n\'est prévenu hors de la console',
    };
  }
  const demarrer = () => { const f = () => examiner(false).catch((x) => console.error('Veille :', x.message)).finally(() => { setTimeout(f, periode).unref(); }); setTimeout(f, Math.min(periode, 3000)).unref(); };
  return { demarrer, bilan, resume: () => ({ problemes: ouverts(), journal: (m?.journal || []).slice(0, 8), examine: dernier || null, alerte: alerteUrl ? m?.envoi || { ok: true } : null }) };
}
