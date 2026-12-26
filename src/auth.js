const U = require('./util');
const providers = require('./providers');
const { sha256 } = require('./security');
const T = require('./totp');

const COOKIE = 'sid';
const parseCookies = (h = '') => Object.fromEntries(h.split(';').map((c) => c.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const secure = () => (process.env.BASE_URL || '').startsWith('https');

// Durée de connexion : avec « Rester connecté » (par défaut), 1 an, prolongé à chaque utilisation :
// un artisan qui ouvre l'appli régulièrement ne retape jamais son mot de passe.
// Sans la case : connexion jusqu'à la fermeture du navigateur (24 h au plus).
// Le compte administrateur (accès à tous les artisans) garde une connexion plus courte : 30 jours.
// En base, on ne garde que l'empreinte du jeton : une copie de la base ne permet pas de se connecter.
const LONG_DAYS = 365;
const ADMIN_DAYS = 30;
const cookieFor = (id, days, persist) => `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax${persist ? `; Max-Age=${days * 86400}` : ''}${secure() ? '; Secure' : ''}`;
function createSession(db, res, accountId, adminId = null, { remember = true, mfa = false, member = null } = {}) {
  const id = U.token(32);
  const isAdmin = !!db.prepare('SELECT 1 FROM accounts WHERE id=? AND is_admin=1').get(accountId);
  const days = remember ? (isAdmin ? ADMIN_DAYS : LONG_DAYS) : 1;
  db.prepare('INSERT INTO sessions (id, account_id, admin_id, expires_at, days, persist, mfa) VALUES (?,?,?,?,?,?,?)').run(sha256(id), accountId, adminId, U.iso(U.addDays(new Date(), days)), days, remember ? 1 : 0, mfa ? 1 : 0);
  if (member) db.prepare('UPDATE sessions SET member_id=? WHERE id=?').run(member, sha256(id));
  res.setHeader('Set-Cookie', cookieFor(id, days, remember));
  return sha256(id);
}
function destroySession(db, req, res) {
  const sid = parseCookies(req.headers.cookie)[COOKIE];
  if (sid) db.prepare('DELETE FROM sessions WHERE id IN (?,?)').run(sha256(sid), sid);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure() ? '; Secure' : ''}`);
}
/** Déconnecte les autres appareils d'un compte (après un changement de mot de passe). */
function dropOtherSessions(db, accountId, keepKey) {
  db.prepare('DELETE FROM sessions WHERE account_id=? AND admin_id IS NULL AND member_id IS NULL AND id<>?').run(accountId, keepKey || '');
}
/** E-mail déjà pris par un artisan ou par quelqu'un de son équipe (`except` : compte qui le garde). */
const emailTaken = (db, email, except = 0) => !!(db.prepare('SELECT 1 FROM accounts WHERE email=? AND id<>?').get(email, except) || db.prepare('SELECT 1 FROM members WHERE email=?').get(email));
let lastPurge = 0;
const loadSession = (db) => (req, res, next) => {
  const sid = parseCookies(req.headers.cookie)[COOKIE];
  const now = new Date();
  // Ménage : les connexions expirées sont effacées (au plus une fois par heure).
  if (now - lastPurge > 3600000) { lastPurge = +now; try { db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(U.iso(now)); } catch {} }
  if (sid && sid.length <= 100) {
    let s = db.prepare('SELECT * FROM sessions WHERE id=? AND expires_at>?').get(sha256(sid), U.iso(now));
    if (!s) {
      // Connexion ouverte avant cette mise à jour (jeton gardé en clair) : on la convertit en empreinte.
      s = db.prepare('SELECT * FROM sessions WHERE id=? AND expires_at>?').get(sid, U.iso(now));
      if (s) { db.prepare('UPDATE sessions SET id=? WHERE id=?').run(sha256(sid), sid); s.id = sha256(sid); }
    }
    if (s) {
      const a = db.prepare('SELECT * FROM accounts WHERE id=?').get(s.account_id);
      // Accès d'équipe : la personne doit toujours faire partie du compte.
      const member = s.member_id ? db.prepare('SELECT id, account_id, name, email, role, last_seen_at FROM members WHERE id=? AND account_id=?').get(s.member_id, s.account_id) : null;
      // Double connexion activée : une connexion d'administrateur ouverte sans le code ne donne accès à rien,
      // quel que soit l'écran qui l'a créée (y compris quand l'administrateur a ouvert le compte d'un artisan).
      const admin = a && a.is_admin ? a : s.admin_id ? db.prepare('SELECT * FROM accounts WHERE id=?').get(s.admin_id) : null;
      const needsCode = admin && T.active(admin) && !s.mfa;
      if (a && (a.active || s.admin_id) && !needsCode && (!s.member_id || member)) {
        req.member = member;
        req.account = a; req.sessionId = s.id; req.adminId = s.admin_id; req.mfa = !!s.mfa;
        // Session glissante : prolongée (au plus une fois par jour) tant que l'appli est utilisée.
        const days = a.is_admin ? Math.min(s.days || 30, ADMIN_DAYS) : s.days || 30;
        const left = new Date(s.expires_at) - now;
        if (left < (days - 1) * 86400000 || left > days * 86400000) {
          db.prepare('UPDATE sessions SET expires_at=? WHERE id=?').run(U.iso(U.addDays(now, days)), s.id);
          if (s.persist !== 0 && !res.getHeader('Set-Cookie')) res.setHeader('Set-Cookie', cookieFor(sid, days, true));
        }
        // Dernière visite de l'artisan (pas quand l'administrateur ouvre son compte), notée au plus toutes les 10 min.
        if (member) { if (!member.last_seen_at || now - new Date(member.last_seen_at) > 600000) db.prepare('UPDATE members SET last_seen_at=? WHERE id=?').run(U.iso(now), member.id); } else if (!s.admin_id && (!a.last_seen_at || now - new Date(a.last_seen_at) > 600000)) db.prepare('UPDATE accounts SET last_seen_at=? WHERE id=?').run(U.iso(now), a.id);
      }
    }
  }
  const m = providers.providerMode();
  req.simulation = m.sms === 'simulation' || m.email === 'simulation';
  next();
};
/** Compte connecté sur ce navigateur, sans rien changer à sa session ni à sa dernière visite. */
function knownAccount(db, req) {
  const sid = parseCookies(req.headers.cookie)[COOKIE];
  return (sid && sid.length <= 100 && db.prepare('SELECT a.* FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.id=? AND s.expires_at>?').get(sha256(sid), U.iso(new Date()))) || null;
}
const requireLogin = (req, res, next) => (req.account ? next() : res.redirect('/connexion'));
const requireAdmin = (db) => (req, res, next) => {
  if (req.account && req.account.is_admin && !req.member) return next();
  if (req.adminId) { const ad = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=1').get(req.adminId); if (ad) { req.realAdmin = ad; return next(); } }
  res.status(403).send('Accès réservé à l\'administrateur');
};

// Protection CSRF : les formulaires de l'espace connecté doivent venir du même site.
// 1) Les navigateurs récents disent d'où vient la requête (Sec-Fetch-Site) : un autre site est refusé.
// 2) Sinon on compare l'origine (ou la page précédente) avec notre adresse.
const sameOrigin = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return res.status(403).send('Requête refusée');
  const o = req.headers.origin || req.headers.referer || '';
  if (!o) return next();
  try { if (new URL(o).host === req.headers.host) return next(); } catch {}
  res.status(403).send('Requête refusée');
};

function ensureAdmin(db) {
  const email = (process.env.ADMIN_EMAIL || 'admin@exemple.fr').toLowerCase();
  const exists = db.prepare('SELECT id FROM accounts WHERE is_admin=1').get();
  if (exists) return;
  const pw = process.env.ADMIN_PASSWORD || U.token(9);
  db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, webhook_token, is_admin, monthly_price) VALUES ('admin', ?, 'Administrateur', ?, ?, ?, 1, 0)`)
    .run(process.env.APP_NAME || 'Ouvrago', email, U.hashPassword(pw), U.token());
  if (!process.env.ADMIN_PASSWORD) console.log(`\n>>> Compte administrateur créé : ${email} / mot de passe : ${pw}\n`);
}

module.exports = { emailTaken, createSession, destroySession, dropOtherSessions, ADMIN_DAYS, loadSession, knownAccount, requireLogin, requireAdmin, sameOrigin, ensureAdmin };
