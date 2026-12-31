// Simule des visiteurs en même temps et mesure l'attente. N'utilisez que vos propres adresses.
//   node charge.mjs 250 40 https://www.exemple.fr/ "https://api.exemple.fr/rest/v1/projets?select=*&limit=20"
// CLE=sb_publishable_... pour les adresses de l'API.
const [gens = 250, secondes = 40, ...adresses] = process.argv.slice(2).map((x, i) => (i < 2 ? Number(x) : x));
if (!adresses.length) { console.error('Indiquez au moins une adresse.'); process.exit(1); }
const temps = []; let rates = 0; let octets = 0; const fin = Date.now() + secondes * 1000; const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const headers = process.env.CLE ? { apikey: process.env.CLE } : {};
await Promise.all(Array.from({ length: gens }, async (_, i) => {
  await pause(Math.random() * 3000);
  for (let n = i; Date.now() < fin; n++) {
    const t = performance.now();
    try { const r = await fetch(adresses[n % adresses.length], { headers, signal: AbortSignal.timeout(15000) }); octets += (await r.arrayBuffer()).byteLength; if (!r.ok) rates++; } catch { rates++; }
    temps.push(performance.now() - t); await pause(1000 + Math.random() * 2000);
  }
}));
temps.sort((a, b) => a - b); const p = (x) => Math.round(temps[Math.floor(temps.length * x)]);
console.log(`${gens} visiteurs, ${temps.length} demandes en ${secondes} s, ${rates} ratées`);
console.log(`Attente : la moitié sous ${p(0.5)} ms, 95 % sous ${p(0.95)} ms, 99 % sous ${p(0.99)} ms. Débit : ${(octets * 8 / secondes / 1e6).toFixed(1)} Mbit/s`);
process.exit(rates / temps.length > 0.01 ? 1 : 0);
