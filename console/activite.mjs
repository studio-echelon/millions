// L'activité du serveur, une mesure par minute, gardée 24 heures en mémoire. Rien n'est écrit sur le disque.
export function creerActivite({ bassin, memoire, cpu, periode = 60000, garde = 1440 }) {
  const points = []; let avant = null;
  async function mesure() {
    const t = Date.now(); const m = await memoire().catch(() => null);
    const b = await bassin.query("select (xact_commit+xact_rollback)::float8 n, (select count(*)::int from pg_stat_activity where backend_type='client backend') connexions from pg_stat_database where datname=current_database()").then((r) => r.rows[0], () => null);
    // un compteur qui recule, c'est PostgreSQL qui a redémarré : pas de chiffre plutôt qu'un chiffre faux
    const requetes = b && avant && b.n >= avant.n ? Math.round((b.n - avant.n) / (t - avant.t) * 60000) : null; const premier = !avant; avant = b && { n: b.n, t };
    if (!premier) { points.push({ t, requetes, connexions: b?.connexions ?? null, processeur: Math.round(cpu() * 100), memoire: m && Math.round(m.utilise / m.total * 100) }); if (points.length > garde) points.shift(); }
  }
  let court = false; const tour = async () => { if (court) return; court = true; try { await mesure(); } catch {} finally { court = false; } };
  tour(); setInterval(tour, periode).unref();
  return { lire: () => ({ periode, points }) };
}
