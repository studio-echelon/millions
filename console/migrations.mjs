// Changer la structure de la base sans la casser : essayer pour de faux, puis appliquer d'un bloc, avec une sauvegarde avant et une trace.
// La trace est celle de Supabase (supabase_migrations.schema_migrations) : leur outil en ligne de commande la comprend.
import pg from 'pg';

/** Retire textes, commentaires et corps de fonctions, pour ne regarder que les ordres. */
export const ordres = (sql) => sql.replace(/\b[eE]'(?:[^'\\]|\\[\s\S]|'')*'|\$([A-Za-z_]\w*)?\$[\s\S]*?\$\1\$|'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').split(';').map((x) => x.trim()).filter(Boolean);
const HORS = /^(begin|start\s+transaction|commit|end|rollback|abort|prepare\s+transaction|savepoint|release)\b/i;
const SEUL = /^(vacuum|create\s+database|drop\s+database|create\s+(unique\s+)?index\s+concurrently|drop\s+index\s+concurrently|alter\s+system|reindex\s+.*concurrently)\b/i;

export function creerMigrations({ connexion, derniere, sauvegarder, parFlot, refuse }) {
  function controle(sql) {
    const l = ordres(String(sql || '')); if (!l.length) refuse(400, 'La requête est vide.');
    if (l.some((x) => HORS.test(x))) refuse(400, 'Retirez begin, commit et rollback : Millions ouvre et ferme la transaction lui-même, pour que ce soit tout ou rien.');
    if (l.some((x) => SEUL.test(x))) refuse(400, 'Un de ces ordres ne peut pas revenir en arrière (vacuum, index concurrently…). Lancez-le seul, avec ecrire_sql.'); return l.length;
  }
  /** Comme chez Supabase, ce qui est créé appartient à « postgres ». Une table faite dans Studio est à l'administrateur : on recommence avec lui. */
  async function dans(sql, suite, role = 'postgres') {
    try { return await sous(sql, suite, role); } catch (e) { if (e.code === '42501' && role) return sous(sql, suite, null); throw e; }
  }
  async function sous(sql, suite, role) {
    const c = new pg.Client({ ...connexion, application_name: 'millions-migration', statement_timeout: 120000, lock_timeout: 8000, connectionTimeoutMillis: 4000 }); c.on('error', () => {}); await c.connect();
    try {
      // Des visiteurs sont là : mieux vaut renoncer que bloquer une table derrière une longue attente.
      await c.query("set lock_timeout = '8s'"); await c.query('begin'); const numero = async () => (await c.query('select txid_current() n')).rows[0].n; const n = await numero(); if (role) await c.query(`set local role ${role}`); const r = await parFlot(c, { text: sql }, 50, 130000);
      if (await numero() !== n) refuse(409, 'Ce SQL a fermé la transaction lui-même : une partie est peut-être déjà enregistrée. Regardez avec plan_de_la_base.');
      return await suite(c, r);
    } catch (e) { await c.query('rollback').catch(() => {}); if (e.code === '55P03') refuse(409, 'Une table est occupée par d’autres requêtes depuis 8 secondes. Rien n’a changé, réessayez à un moment calme.'); throw e; } finally { c.end().catch(() => {}); }
  }
  const essayer = async (sql) => {
    const n = controle(sql);
    return dans(sql, async (c, r) => { await c.query('rollback'); return { ok: true, requetes: n, derniere: r.command, lignes_touchees: r.rowCount, apercu: r.rows.slice(0, 20).map((l) => Object.fromEntries(l.map((v, i) => [r.fields[i].name, v === null ? null : String(v).slice(0, 500)]))), rappel: 'Rien n’a été gardé.' }; });
  };
  async function assezFraiche() {
    const d = await derniere(); const age = d ? Date.now() - d.date : Infinity; if (age < (d?.taille > 1e9 ? 3600e3 : 600e3)) return d.nom;
    await sauvegarder(); for (let i = 0; i < 100; i++) { await new Promise((ok) => { setTimeout(ok, 500); }); const n = await derniere(); if (n && n.nom !== d?.nom) return n.nom; }
    return refuse(409, 'Une sauvegarde est en route avant ce changement, et la base est grosse. Rien n’a changé : relancez la même migration dans quelques minutes.');
  }
  async function appliquer(nom, sql) {
    const n = String(nom || '').trim().toLowerCase(); if (!/^[a-z0-9][a-z0-9_]{1,80}$/.test(n)) refuse(400, 'Le nom est en minuscules, avec des tirets bas : ajoute_table_avis'); controle(sql);
    await essayer(sql); const sauvegarde = await assezFraiche();
    return dans(sql, async (c) => {
      await c.query('set local role postgres'); await c.query('create schema if not exists supabase_migrations'); await c.query('create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text)');
      // La date sert de numéro, comme chez Supabase. Deux migrations dans la même seconde : la suivante prend la seconde d'après.
      const { version } = (await c.query(`insert into supabase_migrations.schema_migrations(version, statements, name) select min(v), array[$1::text], $2 from
        (select to_char(now() at time zone 'utc' + s * interval '1 second', 'YYYYMMDDHH24MISS') v from generate_series(0, 900) s) t where not exists (select from supabase_migrations.schema_migrations m where m.version = t.v) returning version`, [sql, n])).rows[0]; await c.query("notify pgrst, 'reload schema'"); await c.query('commit');
      const nues = (await c.query("select relname t from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p') and not relispartition and not relrowsecurity and has_table_privilege('anon', oid, 'select, insert, update, delete') order by 1")).rows.map((x) => x.t);
      return { ok: true, version, nom: n, sauvegarde_avant: sauvegarde, ...(nues.length && { URGENT: `Ouvertes à tout Internet, sans protection par ligne : ${nues.join(', ')}. Ajoutez « alter table … enable row level security » et leurs règles.` }) };
    });
  }
  async function liste() {
    const c = new pg.Client({ ...connexion, application_name: 'millions-migration', connectionTimeoutMillis: 4000 }); c.on('error', () => {}); await c.connect();
    try { return (await c.query('select version, name nom, left(array_to_string(statements, E\';\\n\'), 4000) sql from supabase_migrations.schema_migrations order by version desc limit 100')).rows; } catch (e) { if (['42P01', '3F000'].includes(e.code)) return []; throw e; } finally { c.end().catch(() => {}); }
  }
  return { essayer, appliquer, liste };
}
