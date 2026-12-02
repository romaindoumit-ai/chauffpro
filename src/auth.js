const U = require('./util');
const providers = require('./providers');

const COOKIE = 'sid';
const parseCookies = (h = '') => Object.fromEntries(h.split(';').map((c) => c.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const secure = () => (process.env.BASE_URL || '').startsWith('https');

// Durée de connexion : avec « Rester connecté » (par défaut), 1 an, prolongé à chaque utilisation :
// un artisan qui ouvre l'appli régulièrement ne retape jamais son mot de passe.
// Sans la case : connexion jusqu'à la fermeture du navigateur (24 h au plus).
const LONG_DAYS = 365;
const cookieFor = (id, days, persist) => `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax${persist ? `; Max-Age=${days * 86400}` : ''}${secure() ? '; Secure' : ''}`;
function createSession(db, res, accountId, adminId = null, { remember = true } = {}) {
  const id = U.token(32);
  const days = remember ? LONG_DAYS : 1;
  db.prepare('INSERT INTO sessions (id, account_id, admin_id, expires_at, days, persist) VALUES (?,?,?,?,?,?)').run(id, accountId, adminId, U.iso(U.addDays(new Date(), days)), days, remember ? 1 : 0);
  res.setHeader('Set-Cookie', cookieFor(id, days, remember));
  return id;
}
function destroySession(db, req, res) {
  const sid = parseCookies(req.headers.cookie)[COOKIE];
  if (sid) db.prepare('DELETE FROM sessions WHERE id=?').run(sid);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}
const loadSession = (db) => (req, res, next) => {
  const sid = parseCookies(req.headers.cookie)[COOKIE];
  if (sid) {
    const now = new Date();
    const s = db.prepare('SELECT * FROM sessions WHERE id=? AND expires_at>?').get(sid, U.iso(now));
    if (s) {
      const a = db.prepare('SELECT * FROM accounts WHERE id=?').get(s.account_id);
      if (a && (a.active || s.admin_id)) {
        req.account = a; req.sessionId = sid; req.adminId = s.admin_id;
        // Session glissante : prolongée (au plus une fois par jour) tant que l'appli est utilisée.
        const days = s.days || 30;
        if (new Date(s.expires_at) - now < (days - 1) * 86400000) {
          db.prepare('UPDATE sessions SET expires_at=? WHERE id=?').run(U.iso(U.addDays(now, days)), sid);
          if (s.persist !== 0 && !res.getHeader('Set-Cookie')) res.setHeader('Set-Cookie', cookieFor(sid, days, true));
        }
        // Dernière visite de l'artisan (pas quand l'administrateur ouvre son compte), notée au plus toutes les 10 min.
        if (!s.admin_id && (!a.last_seen_at || now - new Date(a.last_seen_at) > 600000)) db.prepare('UPDATE accounts SET last_seen_at=? WHERE id=?').run(U.iso(now), a.id);
      }
    }
  }
  const m = providers.providerMode();
  req.simulation = m.sms === 'simulation' || m.email === 'simulation';
  next();
};
const requireLogin = (req, res, next) => (req.account ? next() : res.redirect('/connexion'));
const requireAdmin = (db) => (req, res, next) => {
  if (req.account && req.account.is_admin) return next();
  if (req.adminId) { const ad = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=1').get(req.adminId); if (ad) { req.realAdmin = ad; return next(); } }
  res.status(403).send('Accès réservé à l\'administrateur');
};

// Protection CSRF : les formulaires de l'espace connecté doivent venir du même site.
const sameOrigin = (req, res, next) => {
  if (req.method !== 'POST') return next();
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

module.exports = { createSession, destroySession, loadSession, requireLogin, requireAdmin, sameOrigin, ensureAdmin };
