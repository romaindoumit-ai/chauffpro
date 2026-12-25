// Sauvegarde chaque nuit hors de Render : copie saine de la base, compressée, chiffrée, envoyée vers un stockage
// compatible S3 (Scaleway, OVH…), puis retéléchargée et relue pour prouver qu'elle est restaurable.
// Désactivée tant que les variables BACKUP_* ne sont pas toutes remplies. Restauration : scripts/restaurer.js.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { DatabaseSync } = require('node:sqlite');
const U = require('./util');

const KEEP_DAYS = 30;  // une sauvegarde par jour, gardée 30 jours
const KEEP_MIN = 7;    // les 7 plus récentes restent toujours, même si les sauvegardes se sont arrêtées
const PREFIX = 'ouvrago/';
const MAGIC = Buffer.from('OUVRAGO1');
const HEAD = MAGIC.length + 16 + 12, TAG = 16; // en-tête : marque, sel, vecteur ; fin : sceau d'authenticité

const VARS = ['BACKUP_S3_ENDPOINT', 'BACKUP_S3_REGION', 'BACKUP_S3_BUCKET', 'BACKUP_S3_KEY', 'BACKUP_S3_SECRET', 'BACKUP_PASSPHRASE'];
const missing = () => VARS.filter((k) => !String(process.env[k] || '').trim());
const enabled = () => missing().length === 0;
const env = (k) => String(process.env[k] || '').trim();

// ---------- Chiffrement (AES-256-GCM, clé dérivée de la phrase secrète) ----------
const keyOf = (pass, salt) => crypto.scryptSync(pass, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

async function encryptFile(src, dest, pass) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyOf(pass, salt), iv);
  let first = true;
  const frame = new Transform({
    transform(chunk, _, cb) { if (first) { first = false; this.push(Buffer.concat([MAGIC, salt, iv])); } cb(null, chunk); },
    flush(cb) { this.push(cipher.getAuthTag()); cb(); },
  });
  await pipeline(fs.createReadStream(src), zlib.createGzip(), cipher, frame, fs.createWriteStream(dest, { mode: 0o600 }));
}

async function decryptFile(src, dest, pass) {
  const size = fs.statSync(src).size;
  const fd = fs.openSync(src, 'r');
  const head = Buffer.alloc(HEAD), tag = Buffer.alloc(TAG);
  try {
    if (size <= HEAD + TAG) throw new Error('fichier de sauvegarde trop court');
    fs.readSync(fd, head, 0, HEAD, 0); fs.readSync(fd, tag, 0, TAG, size - TAG);
  } finally { fs.closeSync(fd); }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("ce fichier n'est pas une sauvegarde Ouvrago");
  const d = crypto.createDecipheriv('aes-256-gcm', keyOf(pass, head.subarray(8, 24)), head.subarray(24, HEAD));
  d.setAuthTag(tag);
  try {
    await pipeline(fs.createReadStream(src, { start: HEAD, end: size - TAG - 1 }), d, zlib.createGunzip(), fs.createWriteStream(dest, { mode: 0o600 }));
  } catch (e) { fs.rmSync(dest, { force: true }); throw new Error(`déchiffrement impossible (phrase secrète différente ou fichier abîmé) : ${e.message}`); }
}

/** Ouvre une copie de la base et vérifie qu'elle est saine. Renvoie le nombre de comptes et de fiches. */
function checkDb(file) {
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    const r = d.prepare('PRAGMA integrity_check').get();
    if (!r || r.integrity_check !== 'ok') throw new Error('copie de la base abîmée');
    const n = (t) => d.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
    return { comptes: n('accounts'), fiches: n('leads'), messages: n('messages') };
  } finally { d.close(); }
}

// ---------- Stockage compatible S3 (signature AWS v4, sans dépendance) ----------
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function sign({ method, key = '', query = {}, payloadHash, at = new Date() }) {
  const url = new URL(env('BACKUP_S3_ENDPOINT').replace(/\/+$/, ''));
  const uri = `${url.pathname.replace(/\/$/, '')}/${enc(env('BACKUP_S3_BUCKET'))}${key ? `/${key.split('/').map(enc).join('/')}` : ''}`;
  const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&');
  const stamp = at.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = stamp.slice(0, 8);
  const scope = `${day}/${env('BACKUP_S3_REGION')}/s3/aws4_request`;
  const signed = 'host;x-amz-content-sha256;x-amz-date';
  const canonical = [method, uri, qs, `host:${url.host}`, `x-amz-content-sha256:${payloadHash}`, `x-amz-date:${stamp}`, '', signed, payloadHash].join('\n');
  const k = ['s3', 'aws4_request'].reduce(hmac, hmac(hmac(`AWS4${env('BACKUP_S3_SECRET')}`, day), env('BACKUP_S3_REGION')));
  const signature = crypto.createHmac('sha256', k).update(['AWS4-HMAC-SHA256', stamp, scope, sha(canonical)].join('\n')).digest('hex');
  return {
    url: `${url.origin}${uri}${qs ? `?${qs}` : ''}`,
    headers: { 'x-amz-content-sha256': payloadHash, 'x-amz-date': stamp, authorization: `AWS4-HMAC-SHA256 Credential=${env('BACKUP_S3_KEY')}/${scope}, SignedHeaders=${signed}, Signature=${signature}` },
  };
}

async function s3(method, { key, query, file } = {}) {
  const payloadHash = file ? await hashFile(file) : sha('');
  const { url, headers } = sign({ method, key, query, payloadHash });
  const r = await fetch(url, {
    method, headers: { ...headers, ...(file ? { 'content-length': String(fs.statSync(file).size), 'content-type': 'application/octet-stream' } : {}) },
    ...(file ? { body: Readable.toWeb(fs.createReadStream(file)), duplex: 'half' } : {}),
    signal: AbortSignal.timeout(10 * 60000),
  });
  if (!r.ok) {
    const code = ((await r.text().catch(() => '')).match(/<Code>([^<]+)/) || [])[1] || '';
    throw new Error(`stockage ${method} ${r.status}${code ? ` ${code}` : ''}`);
  }
  return r;
}
async function hashFile(file) {
  const h = crypto.createHash('sha256');
  for await (const c of fs.createReadStream(file)) h.update(c);
  return h.digest('hex');
}

/** Sauvegardes présentes dans le stockage, de la plus récente à la plus ancienne. */
async function list() {
  const out = [];
  let token;
  do {
    const x = await (await s3('GET', { query: { 'list-type': '2', prefix: PREFIX, ...(token ? { 'continuation-token': token } : {}) } })).text();
    for (const m of x.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = (m[1].match(/<Key>([^<]+)/) || [])[1];
      // Seuls nos propres fichiers sont listés (et donc effaçables) : tout autre fichier du stockage est ignoré.
      const t = key && key.match(/^ouvrago\/ouvrago-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.db\.gz\.enc$/);
      if (t) out.push({ key, size: Number((m[1].match(/<Size>(\d+)/) || [])[1] || 0), at: new Date(`${t[1]}T${t[2]}:${t[3]}:${t[4]}Z`) });
    }
    token = /<IsTruncated>true/.test(x) ? (x.match(/<NextContinuationToken>([^<]+)/) || [])[1] : null;
  } while (token);
  return out.sort((a, b) => b.at - a.at);
}

async function download(key, dest) {
  const r = await s3('GET', { key });
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(dest, { mode: 0o600 }));
}

// ---------- État, gardé dans la base ----------
const readState = (db) => { try { return JSON.parse(db.prepare("SELECT value FROM app_config WHERE key='sauvegarde'").get().value); } catch { return {}; } };
const writeState = (db, s) => db.prepare("INSERT INTO app_config (key, value) VALUES ('sauvegarde', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(s));

let running = false;
/** Fait une sauvegarde complète et la vérifie. Lève une erreur si une étape échoue ; l'état est noté dans tous les cas. */
async function run(db, at = new Date()) {
  if (!enabled()) throw new Error(`réglages manquants : ${missing().join(', ')}`);
  if (running) throw new Error('une sauvegarde est déjà en cours');
  running = true;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ouvrago-sauvegarde-'));
  const f = (n) => path.join(dir, n);
  try {
    db.prepare('VACUUM INTO ?').run(f('copie.db'));
    const counts = checkDb(f('copie.db'));
    await encryptFile(f('copie.db'), f('envoi'), env('BACKUP_PASSPHRASE'));
    const key = `${PREFIX}ouvrago-${at.toISOString().slice(0, 19).replace(/:/g, '-')}Z.db.gz.enc`;
    await s3('PUT', { key, file: f('envoi') });
    // Essai de restauration : le fichier est relu depuis le stockage, déchiffré et comparé à la copie de départ.
    await download(key, f('retour'));
    await decryptFile(f('retour'), f('relu.db'), env('BACKUP_PASSPHRASE'));
    if ((await hashFile(f('relu.db'))) !== (await hashFile(f('copie.db')))) throw new Error('la sauvegarde relue est différente de la base');
    const size = fs.statSync(f('envoi')).size;
    writeState(db, { okAt: U.iso(at), key, size, ...counts });
    // Ménage : jamais avant qu'une nouvelle sauvegarde vérifiée soit en place.
    try {
      const limit = U.addDays(at, -KEEP_DAYS);
      for (const old of (await list()).slice(KEEP_MIN).filter((x) => x.at < limit)) await s3('DELETE', { key: old.key });
    } catch (e) { console.error('[sauvegarde] ménage', e.message); }
    return { key, size, ...counts };
  } catch (e) {
    writeState(db, { ...readState(db), errorAt: U.iso(at), error: String(e.message).slice(0, 300) });
    throw e;
  } finally {
    running = false;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const day = (d) => new Date(d).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
/** Vrai une fois par jour à partir de 3 h (heure de Bruxelles) ; après un échec, nouvel essai toutes les heures. */
function due(db, at = new Date()) {
  if (!enabled() || running || U.parisParts(at).h % 24 < 3) return false;
  const s = readState(db);
  if (s.okAt && day(s.okAt) === day(at)) return false;
  return !s.errorAt || at - new Date(s.errorAt) >= 3600000;
}
/** Plus de 48 h sans sauvegarde réussie alors qu'elles sont activées. */
const late = (db, at = new Date()) => { const s = readState(db); return enabled() && (s.okAt ? at - new Date(s.okAt) > 48 * 3600000 : !!s.errorAt); };

module.exports = { VARS, KEEP_DAYS, enabled, missing, encryptFile, decryptFile, checkDb, sign, list, download, run, due, late, readState };
