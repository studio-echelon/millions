// Toutes les façons d'entrer, sur une vraie installation : un vrai fournisseur d'identité (Keycloak), une connexion d'entreprise signée,
// un code par téléphone, un contrôle anti-robot. Et l'équipe de la console, avec l'accord donné à claude.ai.
// Un fournisseur public (Google, Apple…) passe par le même chemin, mais demande un vrai compte : pas essayé ici.
import fs from 'node:fs'; import assert from 'node:assert/strict'; import { api, bilan, con, dit, dort, entre, env, jusqua, lance, sql, tente } from './vraie.mjs';
const A = env.MILLIONS_API; const C = env.MILLIONS_CONSOLE; const KC = 'http://keycloak:8180/realms/essai'; const SITE = 'http://site.localhost/fini'; const FICHE = `${A}/auth/v1/sso/saml/metadata`; const ACS = `${A}/auth/v1/sso/saml/acs`;
const regle = async (v) => { const { id } = await con('POST', 'reglages', v); return jusqua('réglage', async () => { const r = await con('GET', `reglages/${id}`).catch(async (e) => { await entre().catch(() => {}); throw e; }); if (r.etat === 'erreur') return r; assert.equal(r.etat, 'ok'); return r; }, 200); };
const bien = async (v) => { const r = await regle(v); assert.equal(r.etat, 'ok', r.texte); await jusqua('comptes', async () => assert.equal((await api('/auth/v1/health')).s, 200)); };
/** Un navigateur tout simple : il garde ses biscuits et remplit le formulaire de Keycloak. */
function navigateur() {
  const pot = new Map();
  const va = async (u, o = {}) => { const h = new URL(u).host; const r = await fetch(u, { ...o, redirect: 'manual', headers: { ...o.headers, cookie: [...(pot.get(h) || new Map())].map(([k, v]) => `${k}=${v}`).join('; ') } }); for (const c of r.headers.getSetCookie()) { const [k, ...v] = c.split(';')[0].split('='); if (!pot.has(h)) pot.set(h, new Map()); pot.get(h).set(k, v.join('=')); } return { s: r.status, vers: r.headers.get('location') && new URL(r.headers.get('location'), u).href, t: await r.text() }; };
  const suis = async (u, o) => { let r = await va(u, o); for (let i = 0; i < 8 && r.vers && !r.vers.startsWith(SITE); i++) r = await va(r.vers); return r; };
  const net = (x) => x.replaceAll('&amp;', '&').replaceAll('&#x3a;', ':').replaceAll('&#x2f;', '/').replaceAll('&#x3d;', '=').replaceAll('&#x2b;', '+');
  const forme = (t) => ({ action: net(/<form[^>]*action="([^"]+)"/i.exec(t)?.[1] ?? ''), champs: Object.fromEntries([...t.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"/gi)].map((m) => [m[1], net(m[2])])) });
  const poste = (u, d) => suis(u, { method: 'POST', body: new URLSearchParams(d), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  return { suis, forme, async entre(u, nom, mdp) { const page = await suis(u); const f = forme(page.t); assert.ok(f.action, `pas de formulaire : ${page.s} ${page.t.slice(0, 300)}`); return poste(f.action, { username: nom, password: mdp, credentialId: '' }); }, poste };
}
const jetonDe = (r) => { assert.ok(r.vers?.startsWith(SITE), `pas revenu au site : ${r.s} ${r.vers} ${r.t.slice(0, 300)}`); const t = new URLSearchParams(new URL(r.vers).hash.slice(1)); assert.ok(t.get('access_token'), r.vers.slice(0, 300)); return t.get('access_token'); };

await entre();
const royaume = { realm: 'essai', enabled: true, sslRequired: 'none',
  users: [['lea', 'lea@exemple.fr', 'Léa'], ['hugo', 'hugo@entreprise.fr', 'Hugo']].map(([username, email, firstName]) => ({ username, email, firstName, lastName: 'Essai', enabled: true, emailVerified: true, credentials: [{ type: 'password', value: `mot-de-passe-${username}`, temporary: false }] })),
  clients: [{ clientId: 'millions', protocol: 'openid-connect', secret: 'secret-keycloak-essai', publicClient: false, standardFlowEnabled: true, redirectUris: [`${A}/auth/v1/callback`] },
    { clientId: FICHE, protocol: 'saml', redirectUris: [ACS], attributes: { 'saml.assertion.signature': 'true', 'saml.server.signature': 'true', 'saml.client.signature': 'false', saml_assertion_consumer_url_post: ACS, saml_name_id_format: 'email', saml_force_name_id_format: 'true', 'saml.authnstatement': 'true', 'saml.force.post.binding': 'true' }, protocolMappers: [{ name: 'email', protocol: 'saml', protocolMapper: 'saml-user-property-mapper', config: { 'user.attribute': 'email', 'attribute.name': 'email', 'attribute.nameformat': 'Basic', 'friendly.name': 'email' } }] }] };
fs.mkdirSync('/tmp/keycloak', { recursive: true }); fs.writeFileSync('/tmp/keycloak/essai-realm.json', JSON.stringify(royaume)); fs.chmodSync('/tmp/keycloak', 0o755);
dit('docker', 'run', '-d', '--name', 'keycloak', '--network', 'supabase_default', '-p', '127.0.0.1:8180:8180', '-v', '/tmp/keycloak:/opt/keycloak/data/import:ro', 'quay.io/keycloak/keycloak:26.4', 'start-dev', '--import-realm', '--http-port=8180');

await tente('les réglages se posent dans la console, secret compris', async () => {
  await bien({ KEYCLOAK_ENABLED: 'true', KEYCLOAK_CLIENT_ID: 'millions', KEYCLOAK_SECRET: 'secret-keycloak-essai', KEYCLOAK_URL: KC, ADDITIONAL_REDIRECT_URLS: 'http://site.localhost/**', ENABLE_EMAIL_AUTOCONFIRM: 'true', SAML_ENABLED: 'true', ENABLE_PHONE_SIGNUP: 'true', SMS_TEST_OTP: '33600000000:123456' });
  const { reglages } = await con('GET', 'reglages'); assert.ok(!JSON.stringify(reglages).includes('secret-keycloak')); assert.equal(reglages.find((x) => x.nom === 'KEYCLOAK_SECRET').rempli, true); const e = (await api('/auth/v1/settings')).d; assert.equal(e.external.keycloak, true); assert.equal(e.external.phone, true); assert.equal(e.saml_enabled, true);
});
await tente('chaque connexion mène chez le bon fournisseur, avec l’identifiant donné', async () => {
  // Éteintes, elles refusent. Allumées, elles envoient chez le fournisseur : un vrai compte y manque pour aller au bout.
  const ou = { google: ['GOOGLE', 'accounts.google.com'], apple: ['APPLE', 'appleid.apple.com'], github: ['GITHUB', 'github.com'], azure: ['AZURE', 'login.microsoftonline.com'], facebook: ['FACEBOOK', 'www.facebook.com'], discord: ['DISCORD', 'discord.com'], twitch: ['TWITCH', 'id.twitch.tv'], x: ['X', 'x.com'], linkedin_oidc: ['LINKEDIN_OIDC', 'api.linkedin.com'], slack_oidc: ['SLACK_OIDC', 'slack.com'], gitlab: ['GITLAB', 'gitlab.com'], bitbucket: ['BITBUCKET', 'bitbucket.org'], notion: ['NOTION', 'api.notion.com'], spotify: ['SPOTIFY', 'accounts.spotify.com'], figma: ['FIGMA', 'www.figma.com'], zoom: ['ZOOM', 'zoom.us'], snapchat: ['SNAPCHAT', 'accounts.snapchat.com'], kakao: ['KAKAO', 'kauth.kakao.com'], workos: ['WORKOS', 'api.workos.com'], fly: ['FLY', 'api.fly.io'] };
  const va = async (n) => { const r = await fetch(`${A}/auth/v1/authorize?provider=${n}${n === 'workos' ? '&workos_provider=GoogleOAuth' : ''}`, { redirect: 'manual' }); return { s: r.status, l: r.headers.get('location') ?? '', t: await r.text() }; };
  for (const n of Object.keys(ou)) assert.equal((await va(n)).s, 400, n);
  await bien(Object.fromEntries(Object.values(ou).flatMap(([v]) => [[`${v}_ENABLED`, 'true'], [`${v}_CLIENT_ID`, `essai-${v.toLowerCase()}`], [`${v}_SECRET`, 'secret-essai']])));
  const faux = []; for (const [n, [v, hote]] of Object.entries(ou)) { const r = await va(n); const u = r.l ? new URL(r.l) : null; if (r.s !== 302 || u?.host !== hote || u.searchParams.get('client_id') !== `essai-${v.toLowerCase()}` || u.searchParams.get('redirect_uri') !== `${A}/auth/v1/callback`) faux.push(`${n} : ${r.s} ${r.l.slice(0, 200)} ${r.t.slice(0, 200)}`); } assert.deepEqual(faux, []);
  await bien(Object.fromEntries(Object.values(ou).map(([v]) => [`${v}_ENABLED`, 'false']))); assert.equal((await va('google')).s, 400);
});
await tente('entrer avec un autre compte, du bouton jusqu’à la session', async () => {
  await jusqua('Keycloak', async () => { const r = await fetch(`${KC}/.well-known/openid-configuration`); assert.equal(r.status, 200); }, 150); const n = navigateur();
  const r = await n.entre(`${A}/auth/v1/authorize?provider=keycloak&scopes=openid&redirect_to=${encodeURIComponent(SITE)}`, 'lea', 'mot-de-passe-lea'); const jeton = jetonDe(r); const moi = await api('/auth/v1/user', {}, jeton); assert.equal(moi.d.email, 'lea@exemple.fr'); assert.equal(moi.d.app_metadata.provider, 'keycloak');
  assert.ok((await con('GET', 'comptes?texte=lea')).comptes.some((c) => c.courriel === 'lea@exemple.fr')); const faux = await navigateur().entre(`${A}/auth/v1/authorize?provider=keycloak&scopes=openid&redirect_to=${encodeURIComponent(SITE)}`, 'lea', 'faux'); assert.ok(!faux.vers?.includes('access_token'));
  const ailleurs = await navigateur().entre(`${A}/auth/v1/authorize?provider=keycloak&scopes=openid&redirect_to=${encodeURIComponent('https://mechant.fr/vol')}`, 'lea', 'mot-de-passe-lea').catch((e) => ({ vers: String(e.cause ?? e) })); assert.ok(!/mechant/.test(ailleurs.vers ?? ''), 'le jeton est parti ailleurs');
});
await tente('une entreprise branchée depuis la console', async () => {
  const s = await con('GET', 'entreprises'); assert.equal(s.ouvert, true); assert.equal(s.fiche, FICHE); const sp = await (await fetch(FICHE)).text(); assert.match(sp, new RegExp(`entityID="${FICHE}"`)); assert.ok(sp.includes(ACS));
  const xml = await (await fetch(`${KC}/protocol/saml/descriptor`)).text(); await assert.rejects(con('POST', 'entreprises', { domaines: 'pas un domaine', fiche: xml })); await con('POST', 'entreprises', { domaines: 'entreprise.fr', fiche: xml }); assert.deepEqual((await con('GET', 'entreprises')).entreprises[0].domaines, ['entreprise.fr']);
  const d = (domain) => api('/auth/v1/sso', { method: 'POST', body: JSON.stringify({ domain, redirect_to: SITE, skip_http_redirect: true }) }); assert.equal((await d('inconnue.fr')).s, 404); const url = (await d('entreprise.fr')).d.url; assert.ok(url?.startsWith(KC), url);
  const n = navigateur(); const page = await n.entre(url, 'hugo', 'mot-de-passe-hugo'); const f = n.forme(page.t); assert.equal(f.action, ACS, page.t.slice(0, 300)); assert.ok(f.champs.SAMLResponse);
  const jeton = jetonDe(await n.poste(f.action, f.champs)); const moi = await api('/auth/v1/user', {}, jeton); assert.equal(moi.d.email, 'hugo@entreprise.fr'); assert.match(moi.d.app_metadata.provider, /^sso:/);
  // La même réponse rejouée, ou retouchée, n'ouvre rien.
  const rejouee = await navigateur().poste(f.action, f.champs); assert.ok(!rejouee.vers?.includes('access_token'), 'rejouée'); const autre = Buffer.from(Buffer.from(f.champs.SAMLResponse, 'base64').toString().replaceAll('hugo@entreprise.fr', 'chef@entreprise.fr')).toString('base64'); const truquee = await navigateur().poste(f.action, { ...f.champs, SAMLResponse: autre }); assert.ok(!truquee.vers?.includes('access_token'), 'retouchée');
  await con('DELETE', `entreprises/${(await con('GET', 'entreprises')).entreprises[0].id}`); assert.equal((await d('entreprise.fr')).s, 404);
});
await tente('un code par téléphone', async () => {
  const phone = '+33600000000'; const r = await api('/auth/v1/otp', { method: 'POST', body: JSON.stringify({ phone }) }); assert.equal(r.s, 200, JSON.stringify(r.d)); const v = (token) => api('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: 'sms', phone, token }) }); assert.notEqual((await v('000000')).s, 200); const ok = await v('123456'); assert.equal(ok.s, 200, JSON.stringify(ok.d)); assert.equal(ok.d.user.phone, '33600000000');
});
await tente('l’anti-robot : sans preuve, personne n’entre ; avec, oui', async () => {
  // Les clés d'essai que Cloudflare publie : celle-ci accepte toujours, l'autre refuse toujours.
  const entrer = (jeton) => api('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email: `robot${Date.now()}@exemple.fr`, password: 'essai-complet-1', ...(jeton && { gotrue_meta_security: { captcha_token: jeton } }) }) });
  await bien({ CAPTCHA_ENABLED: 'true', CAPTCHA_PROVIDER: 'turnstile', CAPTCHA_SECRET: '1x0000000000000000000000000000000AA' }); assert.equal((await entrer()).s, 400); const r = await entrer('XXXX.DUMMY.TOKEN.XXXX'); assert.equal(r.s, 200, JSON.stringify(r.d)); await bien({ CAPTCHA_SECRET: '2x0000000000000000000000000000000AA' }); assert.equal((await entrer('XXXX.DUMMY.TOKEN.XXXX')).s, 400); await bien({ CAPTCHA_ENABLED: 'false' }); assert.equal((await entrer()).s, 200);
});
await tente('un réglage qui empêcherait le service de démarrer est annulé tout seul', async () => { const r = await regle({ CAPTCHA_ENABLED: 'true', CAPTCHA_SECRET: '   ' }); if (r.etat === 'ok') { await bien({ CAPTCHA_ENABLED: 'false' }); } await jusqua('comptes', async () => assert.equal((await api('/auth/v1/health')).s, 200)); assert.equal((await api('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: 'a@b.fr', password: 'x' }) })).s, 400); });

await tente('une invitée regarde, sans rien pouvoir changer', async () => {
  const { lien } = await con('POST', 'equipe', { nom: 'Léa', role: 'lecteur' }); assert.ok(lien.startsWith(`${C}/invitation#`)); assert.match(await (await fetch(`${C}/invitation`)).text(), /<div id="app">/);
  const w = async (m, p, d, b = '') => { const r = await fetch(`${C}/api/${p}`, { method: m, headers: { 'x-millions': '1', cookie: b }, body: d && JSON.stringify(d) }); return { s: r.status, d: await r.json(), b: r.headers.get('set-cookie')?.split(';')[0] }; };
  const { b } = await w('POST', 'invitation', { jeton: lien.split('#')[1], motDePasse: 'mot-de-passe-de-lea' }); assert.ok(b); assert.equal((await w('GET', 'moi', null, b)).d.role, 'lecteur'); assert.equal((await w('POST', 'requete', { sql: 'select count(*) from auth.users' }, b)).s, 200); await sql('create table public.garde(id int)');
  for (const q of ['drop table public.garde', 'commit; drop table public.garde', 'select encrypted_password from auth.users', 'select decrypted_secret from vault.decrypted_secrets']) assert.equal((await w('POST', 'requete', { sql: q }, b)).s, 400, q); assert.equal((await w('GET', 'reglages', null, b)).s, 403); assert.equal((await w('POST', 'branchement', {}, b)).s, 403); assert.equal((await w('GET', 'sauvegardes/base-20270101-0000.dump', null, b)).s, 403);
  await con('DELETE', `equipe/${(await con('GET', 'equipe')).membres[0].id}`); assert.equal((await w('GET', 'moi', null, b)).s, 401);
});
await tente('claude.ai trouve tout seul où demander son accès', async () => {
  const r = await fetch(`${C}/mcp`, { method: 'POST', body: '{}' }); assert.equal(r.status, 401); const u = /resource_metadata="([^"]+)"/.exec(r.headers.get('www-authenticate'))[1]; const f = await (await fetch(u)).json(); assert.equal(f.resource, `${C}/mcp`); const s = await (await fetch(`${f.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json(); assert.equal(s.authorization_endpoint, `${C}/autoriser`);
  const a = await (await fetch(s.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }) })).json(); assert.ok(a.client_id); assert.match(await (await fetch(`${C}/autoriser?client_id=${a.client_id}`)).text(), /<div id="app">/);
});
void dort; void lance; bilan('Toutes les portes s’ouvrent, et seulement à qui il faut.');
