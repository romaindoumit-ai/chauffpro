// Double connexion de l'administrateur : code à 6 chiffres d'une appli (Google Authenticator, trousseau iPhone…), norme TOTP (RFC 6238).
const crypto = require('node:crypto');
const { sha256 } = require('./security');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;

function toBase32(buf) {
  let bits = '', out = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}
function fromBase32(s) {
  const bits = [...String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) || []).map((x) => parseInt(x, 2)));
}
const newSecret = () => toBase32(crypto.randomBytes(20));

function codeAt(secret, step) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', fromBase32(secret)).update(c).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** Numéro de la période si le code est bon (30 s de tolérance avant et après), sinon null. `after` : un code ne sert qu'une fois. */
function match(secret, code, after = 0, at = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const s = Math.floor(at / 1000 / STEP);
  for (const x of [s, s - 1, s + 1]) if (x > after && same(codeAt(secret, x), c)) return x;
  return null;
}

const active = (a) => !!(a && a.totp_secret && a.totp_enabled_at) && process.env.ADMIN_2FA_OFF !== '1'; // secours : ADMIN_2FA_OFF=1 dans Render
const uri = (secret, email) => `otpauth://totp/Ouvrago:${encodeURIComponent(email)}?secret=${secret}&issuer=Ouvrago`;
function qrSvg(text) {
  const q = require('qrcode-generator')(0, 'M');
  q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 5, margin: 4, scalable: true });
}

const cleanRecovery = (c) => String(c || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
/** Active la double connexion et renvoie 8 codes de secours (seule leur empreinte est gardée). */
function enable(db, accountId, secret, step) {
  const codes = Array.from({ length: 8 }, () => toBase32(crypto.randomBytes(10)).slice(0, 12).replace(/(.{4})(?=.)/g, '$1-'));
  db.prepare('UPDATE accounts SET totp_secret=?, totp_enabled_at=?, totp_last=?, totp_recovery=? WHERE id=?')
    .run(secret, new Date().toISOString(), step, JSON.stringify(codes.map((c) => sha256(cleanRecovery(c)))), accountId);
  return codes;
}
const disable = (db, accountId) => db.prepare('UPDATE accounts SET totp_secret=NULL, totp_enabled_at=NULL, totp_last=0, totp_recovery=NULL WHERE id=?').run(accountId);
const recoveryLeft = (a) => { try { return JSON.parse(a.totp_recovery || '[]').length; } catch { return 0; } };

/**
 * Clé proposée à l'écran d'activation. Gardée en base : une mise en ligne au milieu de l'activation ne la change pas,
 * sinon le téléphone garde deux entrées « Ouvrago » dont une seule donne le bon code.
 */
function setupSecret(db, accountId) {
  const a = db.prepare('SELECT totp_secret, totp_enabled_at FROM accounts WHERE id=?').get(accountId);
  if (a.totp_secret && !a.totp_enabled_at) return a.totp_secret;
  const secret = newSecret();
  db.prepare('UPDATE accounts SET totp_secret=?, totp_enabled_at=NULL WHERE id=?').run(secret, accountId);
  return secret;
}
/** Pourquoi ce code est refusé, dit simplement (après un `verify` ou un `match` raté). */
function refusal(a, code, at = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (a && a.totp_secret && /^\d{6}$/.test(c)) {
    if (match(a.totp_secret, c, 0, at)) return 'Ce code a déjà servi. Attendez que votre appli affiche le suivant (30 secondes au plus), puis tapez-le.';
    const now = Math.floor(at / 1000 / STEP);
    for (let d = 2; d <= 20; d++) if (same(codeAt(a.totp_secret, now + d), c) || same(codeAt(a.totp_secret, now - d), c)) return "Ce code est périmé, ou l'heure de votre appareil est décalée. Réglez l'heure sur automatique, puis tapez le code affiché maintenant.";
  }
  return "Ce code ne correspond pas. S'il y a plusieurs entrées Ouvrago dans votre appli d'authentification, essayez le code de l'autre (en général, la dernière ajoutée est la bonne).";
}

/** Vérifie un code de l'appli ou un code de secours, et le consomme. */
function verify(db, accountId, code) {
  const a = db.prepare('SELECT * FROM accounts WHERE id=?').get(accountId);
  if (!a || !a.totp_secret) return false;
  const step = match(a.totp_secret, code, a.totp_last || 0);
  if (step) { db.prepare('UPDATE accounts SET totp_last=? WHERE id=?').run(step, a.id); return true; }
  const c = cleanRecovery(code);
  if (c.length !== 12) return false;
  const left = JSON.parse(a.totp_recovery || '[]'), h = sha256(c);
  if (!left.includes(h)) return false;
  db.prepare('UPDATE accounts SET totp_recovery=? WHERE id=?').run(JSON.stringify(left.filter((x) => x !== h)), a.id);
  return true;
}

module.exports = { newSecret, codeAt, match, active, uri, qrSvg, enable, disable, verify, setupSecret, refusal, recoveryLeft, fromBase32, toBase32 };
