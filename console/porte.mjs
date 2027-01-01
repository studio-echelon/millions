// La porte d'entrée mène-t-elle à chaque service ? Un service en marche peut rester injoignable pour les sites.
// Lancé seul, à la fin d'une installation : attend que tout réponde, et rate sinon.
import { fileURLToPath } from 'node:url';
const PORTE = process.env.MILLIONS_PORTE || 'http://api-gw:8000'; const CLE = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.ANON_KEY || '';
// Une table qui n'existe pas : l'API répond 404 sans déranger la base, et on sait qu'elle est là.
const CHEMINS = { comptes: '/auth/v1/health', api: '/rest/v1/millions_sonde', fichiers: '/storage/v1/status' };
export async function parLaPorte(service) {
  if (!CHEMINS[service]) return true;
  try { const r = await fetch(PORTE + CHEMINS[service], { headers: { apikey: CLE }, signal: AbortSignal.timeout(4000) }); await r.arrayBuffer(); return r.status < 500; } catch { return false; }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fin = Date.now() + 90e3; let bas;
  do { bas = []; for (const s of Object.keys(CHEMINS)) if (!await parLaPorte(s)) bas.push(s); if (bas.length) await new Promise((ok) => { setTimeout(ok, 2000); }); } while (bas.length && Date.now() < fin);
  if (bas.length) { console.error(`Vos sites n'atteindraient pas : ${bas.join(', ')}.`); process.exit(1); }
}
