// Transfert depuis Supabase. La base est copiée par serveur/transfert.sh, dans le conteneur sauvegarde.
// Ici : le contrôle des accès, puis la copie des fichiers. Rien n'est supprimé, ni là-bas ni ici.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const MODE = process.env.MILLIONS_TRANSFERT_SSL || 'require';
/** Supabase signe avec sa propre autorité : on la connaît, et on refuse quiconque se ferait passer pour lui. Une autre base est seulement chiffrée. */
export const ssl = (hote) => (MODE === 'disable' ? false : MODE === 'require' && /\.supabase\.(co|com)$/.test(hote) ? { ca: fs.readFileSync(process.env.SUPABASE_CA || '/supabase-ca.crt', 'utf8'), rejectUnauthorized: true } : { rejectUnauthorized: false });

/** Découpe l'adresse, même si le mot de passe contient des @ ou des / non encodés. */
export function decoupe(texte) {
  const m = /^postgres(?:ql)?:\/\/([^:]+):(.*)@([a-z0-9.-]+)(?::(\d+))?\/([^?/]+)(?:\?.*)?$/i.exec(String(texte || '').trim());
  if (!m || /[\r\n\0]/.test(m[2])) return null;
  let mdp = m[2]; try { mdp = decodeURIComponent(mdp); } catch {}
  const pooler = /\.pooler\.supabase\.com$/i.test(m[3]);
  return { utilisateur: decodeURIComponent(m[1]), mdp, hote: m[3].toLowerCase(), port: Number(pooler ? 5432 : m[4] || 5432), base: m[5], ref: /^postgres\.([a-z0-9]{15,25})$/.exec(m[1])?.[1] || /^db\.([a-z0-9]{15,25})\.supabase\.co$/i.exec(m[3])?.[1] || null };
}

export function creerTransfert({ dossier, stockage, cle, bassin, refuse }) {
  const F = (n) => path.join(dossier, n); const lit = (n) => fsp.readFile(F(n), 'utf8').catch(() => '');
  let fichiers = null; let occupe = false; const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const pose = async (v) => { fichiers = v; await fsp.writeFile(F('.transfert-fichiers'), JSON.stringify(v)).catch(() => {}); };

  async function etat() {
    const [e, t, r, attente] = await Promise.all([lit('.transfert-etat'), lit('.transfert-tables'), lit('.transfert-remarques'), fsp.access(F('.transfert')).then(() => true, () => false)]);
    if (!fichiers) { fichiers = JSON.parse(await lit('.transfert-fichiers') || 'null'); if (fichiers?.etat === 'encours' || fichiers?.etat === 'attente') fichiers = { ...fichiers, etat: 'coupe' }; }
    if (attente) return { etape: 'attente', enCours: true };
    if (!e) return { etape: null, enCours: false };
    const [etape, fait, total, message] = e.trimEnd().split('\x1f'); const fini = etape === 'ok' || etape === 'erreur';
    return {
      etape, fait: Number(fait), total: Number(total), message, enCours: occupe || !fini,
      tables: fini ? t.split('\n').filter(Boolean).map((l) => { const [nom, lues, absentes, note, plus, recues] = l.split('\x1f'); return { nom, lues: Number(lues), absentes: Number(absentes), note, plus: Number(plus) || 0, recues: Number(recues) || 0 }; }) : [],
      remarques: fini ? r.split('\n').filter(Boolean).slice(0, 50) : [], fichiers,
    };
  }

  async function copieFichiers(a, d) {
    // Chaque lecture ouvre et ferme sa connexion : une longue copie ne tient pas à un seul fil. Sans row_security, un compte bridé ne verrait qu'une partie des fichiers sans le dire.
    const laBas = async (sql, valeurs) => {
      const c = new pg.Client(a.pg); c.on('error', () => {}); await c.connect();
      try { await c.query('set default_transaction_read_only = on; set row_security = off'); return (await c.query(sql, valeurs)).rows; } finally { c.end().catch(() => {}); }
    };
    const cleDe = (f) => `${f.seau}/${f.nom}`; const PAGE = 5000;
    const bilan = { etat: 'encours', fait: 0, total: (await laBas('select count(*)::int n from storage.objects'))[0].n, copies: 0, rates: [], ratesEnTout: 0 }; await pose(bilan);
    for (let l, apres = ['', '']; (l = await laBas("select bucket_id seau, name nom, coalesce((metadata->>'size')::bigint,0) taille, metadata->>'mimetype' type, metadata->>'cacheControl' cache, updated_at date, to_jsonb(o)->>'owner_id' proprio from storage.objects o where (bucket_id, name) > ($1, $2) order by bucket_id, name limit $3", [...apres, PAGE])).length; apres = [l.at(-1).seau, l.at(-1).nom]) {
      const deja = new Map((await bassin.query("select o.bucket_id seau, o.name nom, coalesce((o.metadata->>'size')::bigint,0) taille, o.updated_at date from unnest($1::text[], $2::text[]) x(s, n) join storage.objects o on o.bucket_id = x.s and o.name = x.n", [l.map((f) => f.seau), l.map((f) => f.nom)])).rows.map((f) => [cleDe(f), f])); const file = [...l];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let f; (f = file.shift()); bilan.fait++) {
          const x = deja.get(cleDe(f)); if (x && (d.garder || (x.taille === f.taille && x.date >= f.date))) continue;
          const url = `/object/${[f.seau, ...f.nom.split('/')].map(encodeURIComponent).join('/')}`;
          try {
            if ([f.seau, ...f.nom.split('/')].some((x) => x === '..' || x === '.')) throw new Error('nom piégé, laissé de côté');
            const r = await fetch(`${a.adresse}/storage/v1${url}`, { headers: a.entetes }); if (!r.ok) throw new Error(`lecture refusée (${r.status})`);
            const e = await fetch(stockage + url, { method: 'POST', body: r.body, duplex: 'half', headers: { authorization: `Bearer ${cle}`, apikey: cle, 'content-type': f.type || 'application/octet-stream', 'cache-control': f.cache || 'max-age=3600', 'x-upsert': 'true' } });
            if (!e.ok) throw new Error(`écriture refusée (${e.status}) ${(await e.text()).slice(0, 120)}`);
            // Vos règles « chacun ses fichiers » s'appuient sur le propriétaire : il doit suivre.
            if (f.proprio) await bassin.query('update storage.objects set owner_id = $3 where bucket_id = $1 and name = $2', [f.seau, f.nom, f.proprio]);
            bilan.copies++;
          } catch (e) { bilan.ratesEnTout++; if (bilan.rates.length < 200) bilan.rates.push(`${cleDe(f)} : ${e.message}`); }
        }
      }));
    }
    await pose({ ...bilan, etat: 'fini' });
  }

  /** suivi : « doublon » ou « copie » quand c'est le doublon qui lance, avec fini(etat) à la fin. neuf : oublier les passages d'avant. */
  async function lancer(d, { suivi = null, neuf = false, fini } = {}) {
    if (occupe || (await etat()).enCours) refuse(409, 'Un transfert est déjà en cours.');
    const b = decoupe(d.base); if (!b) refuse(400, 'Cette adresse n’est pas complète. Elle commence par postgresql:// et se copie dans Supabase, bouton Connect, Session pooler.');
    if (/^\[.*\]$/.test(b.mdp)) refuse(400, 'Remplacez [YOUR-PASSWORD] par le mot de passe de la base.');
    occupe = true;
    try {
      const a = { pg: { host: b.hote, port: b.port, user: b.utilisateur, password: b.mdp, database: b.base, ssl: ssl(b.hote), connectionTimeoutMillis: 15000 } };
      const c = new pg.Client(a.pg); c.on('error', () => {});
      try { await c.connect(); await c.query('select 1 from auth.users limit 1'); } catch (e) {
        refuse(400, /CERT|certificate/i.test(`${e.code} ${e.message}`) ? 'Ce serveur ne prouve pas qu’il est Supabase : je n’envoie pas le mot de passe. Vérifiez l’adresse.' : e.code === '28P01' || /password|SASL/i.test(e.message) ? 'Supabase refuse ce mot de passe.' : /ENOTFOUND|ENETUNREACH|EHOSTUNREACH|timeout/i.test(`${e.code} ${e.message}`) ? 'Supabase est injoignable à cette adresse. Prenez celle de « Session pooler », pas « Direct connection ».' : `Connexion à Supabase impossible : ${e.message}`);
      } finally { c.end().catch(() => {}); }
      if (d.cle) {
        a.adresse = String(d.adresse || (b.ref ? `https://${b.ref}.supabase.co` : '')).trim().replace(/\/+$/, ''); a.entetes = { apikey: d.cle.trim(), authorization: `Bearer ${d.cle.trim()}` };
        if (!URL.canParse(a.adresse) || (MODE !== 'disable' && !a.adresse.startsWith('https://'))) refuse(400, 'Indiquez aussi l’adresse du projet, en https://');
        const r = await fetch(`${a.adresse}/storage/v1/bucket`, { headers: a.entetes, signal: AbortSignal.timeout(15000) }).catch(() => null);
        if (!r?.ok) refuse(400, r ? 'Supabase refuse cette clé secrète.' : 'L’adresse du projet ne répond pas.');
      }
      await pose(d.cle ? { etat: 'attente' } : { etat: 'sans' });
      await fsp.rm(F('.transfert-etat'), { force: true }); if (neuf) await fsp.rm(F('.doublon-tables'), { force: true });
      await fsp.writeFile(F('.tmp-transfert'), `${[suivi || (d.garder ? 'garder' : 'maj'), b.hote, b.port, b.utilisateur, b.mdp, b.base].join('\n')}\n`, { mode: 0o600 }); await fsp.rename(F('.tmp-transfert'), F('.transfert'));
      suite(a, d).catch(async (e) => { console.error('Transfert des fichiers :', e.message); await pose({ etat: 'rate', message: e.message }); }).finally(async () => { occupe = false; await fini?.(await etat()); }).catch((e) => console.error('Fin du transfert :', e.message));
    } catch (e) { occupe = false; throw e; }
    return { ok: true };
  }
  async function suite(a, d) {
    for (;;) { await pause(1000); const e = (await lit('.transfert-etat')).split('\x1f')[0]; if (e === 'erreur') { await pose({ etat: 'sans' }); return; } if (e === 'ok') break; }
    if (d.cle) await copieFichiers(a, d);
  }
  return { etat, lancer };
}
