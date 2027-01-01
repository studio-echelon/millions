// Un service en marche mais injoignable pour les sites doit se voir.
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { spawn } from 'node:child_process';
let casse = ''; const s = http.createServer((q, r) => { r.writeHead(casse && q.url.startsWith(casse) ? 503 : 404); r.end('{}'); }); await new Promise((ok) => { s.listen(0, ok); });
process.env.MILLIONS_PORTE = `http://localhost:${s.address().port}`; const { parLaPorte } = await import('../console/porte.mjs'); test.after(() => { s.close(); s.closeAllConnections(); });
test('tout répond', async () => { for (const x of ['api', 'comptes', 'fichiers', 'direct']) assert.equal(await parLaPorte(x), true, x); });
test('l’API tourne mais la porte d’entrée ne la joint pas', async () => { casse = '/rest/'; assert.equal(await parLaPorte('api'), false); assert.equal(await parLaPorte('comptes'), true); casse = ''; });
test('à la fin d’une installation : il attend ce qui démarre encore, puis passe', { timeout: 30000 }, async () => { casse = '/storage/'; const p = spawn(process.execPath, ['../console/porte.mjs'], { stdio: 'ignore' }); let fini = null; p.on('exit', (c) => { fini = c; }); await new Promise((ok) => { setTimeout(ok, 2500); }); assert.equal(fini, null, 'il n’a pas attendu'); casse = ''; await new Promise((ok) => { p.on('exit', ok); }); assert.equal(fini, 0); });
