// Les commandes : des questions toutes prêtes, à lancer d'un mot depuis Claude ou la console.
// Elles passent par l'utilisateur millions_lecture : aucune ne peut modifier la base.
import fsp from 'node:fs/promises';
import path from 'node:path';

const PRETES = [
  ['inscrits', 'Les nouveaux comptes, jour par jour, sur deux semaines', "select j::date jour, count(u.id) inscrits from generate_series(current_date - 13, current_date, interval '1 day') j left join auth.users u on u.created_at >= j and u.created_at < j + interval '1 day' group by 1 order by 1 desc"],
  ['actifs', 'Combien de personnes sont venues en un jour, une semaine, un mois', "select count(*) filter (where last_sign_in_at > now() - interval '1 day') un_jour, count(*) filter (where last_sign_in_at > now() - interval '7 days') une_semaine, count(*) filter (where last_sign_in_at > now() - interval '30 days') un_mois, count(*) comptes from auth.users"],
  ['revenus', 'L’argent reçu et rendu, mois par mois', "select to_char(date_trunc('month', evenement_le), 'YYYY-MM') mois, devise, round(sum(montant) filter (where sens = 'recu') / 100.0, 2) recu, round(sum(montant) filter (where sens <> 'recu') / 100.0, 2) rendu_ou_conteste, round(sum(montant) / 100.0, 2) reste from public.paiements where statut = 'paye' and not essai group by 1, 2 order by 1 desc limit 24"],
  ['abonnes', 'Les abonnements, par formule et par état', 'select formule, statut, count(*) personnes, min(fin_le) prochaine_fin from public.abonnements group by 1, 2 order by 3 desc'],
  ['place', 'Ce qui prend le plus de place dans la base', "select schemaname||'.'||relname nom, pg_size_pretty(pg_total_relation_size(relid)) taille, n_live_tup lignes_environ from pg_stat_all_tables where schemaname !~ '^pg_' and schemaname <> 'information_schema' order by pg_total_relation_size(relid) desc limit 20"],
  ['fichiers', 'Les fichiers, dossier par dossier', "select bucket_id dossier, count(*) fichiers, pg_size_pretty(coalesce(sum((metadata->>'size')::bigint), 0)) taille from storage.objects group by 1 order by count(*) desc"],
  ['compte', 'Retrouver quelqu’un par son courriel', "select id, email, created_at inscrit_le from auth.users where email ilike '%'||$1||'%' order by created_at desc limit 20"],
].map(([nom, description, sql]) => ({ nom, description, sql, prete: true }));
const PRISES = new Set(['bilan', 'doublon', ...PRETES.map((c) => c.nom)]);

export function creerCommandes({ dossier, lire, refuse }) {
  const F = path.join(dossier, 'commandes.json'); let file = Promise.resolve();
  const miennes = async () => { let t; try { t = await fsp.readFile(F, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } return JSON.parse(t); };
  const garder = async (l) => { await fsp.writeFile(`${F}.neuf`, JSON.stringify(l, null, 1), { mode: 0o600 }); await fsp.rename(`${F}.neuf`, F); };
  const chacun = (f) => { const r = file.then(f); file = r.catch(() => {}); return r; }; // deux ajouts en même temps ne s'écrasent pas
  const demande = (sql) => /\$1(?!\d)/.test(sql);
  const liste = async () => [...PRETES, ...await miennes()].map((c) => ({ ...c, valeur: demande(c.sql) }));

  async function lancer(nom, valeur) {
    const c = (await liste()).find((x) => x.nom === nom) || refuse(404, `Pas de commande « ${String(nom).slice(0, 40)} ».`);
    if (c.valeur && !String(valeur ?? '').trim()) refuse(400, 'Cette commande demande une valeur.');
    try { return await lire(c.sql, c.valeur ? [String(valeur).trim()] : undefined); } catch (e) {
      if (['42P01', '42703', '3F000'].includes(e.code)) refuse(400, `Cette commande cherche une table ou une colonne absente de votre base : ${e.message}`); throw e;
    }
  }
  const ajouter = ({ nom, description, sql } = {}) => chacun(async () => {
    const n = String(nom || '').trim().toLowerCase(); const d = String(description || '').replace(/\s+/g, ' ').trim(); const q = String(sql || '').trim().replace(/;\s*$/, '');
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(n)) refuse(400, 'Le nom doit être court, en minuscules, sans accent ni espace : ventes-du-jour');
    if (!d || d.length > 200) refuse(400, 'Dites en une phrase ce qu’elle montre (200 caractères au plus).');
    if (!q || q.length > 20000) refuse(400, 'La requête est vide ou trop longue.');
    const l = await miennes(); if (PRISES.has(n) || l.some((c) => c.nom === n)) refuse(409, 'Ce nom est déjà pris.'); if (l.length >= 50) refuse(400, 'Cinquante commandes au plus.');
    // Essayée avant d'être gardée. Une valeur d'essai du mauvais type (classe 22) ne dit rien de la requête.
    await lire(q, demande(q) ? ['1'] : undefined).catch((e) => { if (!(demande(q) && /^22/.test(e.code))) refuse(400, (e.code === '25006' || (e.code === '42501' && !/ne se lisent pas ici/.test(e.message))) ? 'Une commande peut seulement lire. Commencez par select.' : `Cette requête ne passe pas : ${e.message}`); });
    await garder([...l, { nom: n, description: d, sql: q }]); return { ok: true, nom: n };
  });
  const retirer = (nom) => chacun(async () => { const l = await miennes(); if (!l.some((c) => c.nom === nom)) refuse(404, 'Cette commande n’existe pas, ou elle est fournie avec Millions.'); await garder(l.filter((c) => c.nom !== nom)); return { ok: true }; });
  return { liste, lancer, ajouter, retirer };
}
