// Mot de passe oublié : un lien reçu par e-mail, valable 1 heure et une seule fois.
const express = require('express');
const U = require('../util');
const S = require('../security');
const A = require('../auth');
const M = require('../accountmail');
const providers = require('../providers');
const { publicLayout } = require('../views');

const LINK_MINUTES = 60;
const MIN = 10;

module.exports = (db) => {
  const r = express.Router();
  // Au plus 5 demandes par connexion internet et 3 par adresse e-mail et par heure.
  const byIp = S.limiter({ windowMs: 3600000, max: 5 }), byEmail = S.limiter({ windowMs: 3600000, max: 3 });
  const tries = S.limiter({ windowMs: 3600000, max: 20 });
  const box = (title, inner) => publicLayout(title, `<div class="card" style="max-width:440px;margin:40px auto"><h1>${title}</h1>${inner}</div>`, { legal: true });
  const err = (t) => (t ? `<div class="flash err" role="alert">${U.esc(t)}</div>` : '');
  const askForm = (e = '', email = '') => box('Mot de passe oublié', `${err(e)}<p>Indiquez l'e-mail de votre compte : vous recevez un lien pour choisir un nouveau mot de passe.</p>
<form method="post" action="/mot-de-passe-oublie"><label for="email">E-mail</label><input id="email" name="email" type="email" required autofocus autocomplete="username" value="${U.esc(email)}"><p><button class="btn" style="width:100%">Recevoir le lien</button></p></form>
<p class="small"><a href="/connexion">Retour à la connexion</a></p>`);

  /** Compte concerné par un lien encore valable. */
  function accountFor(token) {
    if (!/^[\w-]{20,100}$/.test(String(token || ''))) return null;
    return db.prepare(`SELECT a.* FROM password_resets p JOIN accounts a ON a.id=p.account_id WHERE p.token_hash=? AND p.expires_at>?`).get(S.sha256(token), U.iso(new Date())) || null;
  }

  r.get('/mot-de-passe-oublie', (req, res) => res.send(askForm()));
  r.post('/mot-de-passe-oublie', A.sameOrigin, (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).send(askForm('Cette adresse e-mail semble incorrecte.', email));
    if (byIp.blocked(req.ip) || byEmail.blocked(email)) return res.status(429).send(askForm('Trop de demandes. Réessayez dans une heure.', email));
    byIp.add(req.ip); byEmail.add(email);
    // Compte administrateur : exclu, il donne accès à tous les artisans. Même réponse dans tous les cas : on ne dit pas si un compte existe.
    const a = db.prepare('SELECT * FROM accounts WHERE email=? AND is_admin=0 AND COALESCE(is_demo,0)=0').get(email);
    if (a) {
      const token = U.token(32), now = new Date();
      db.prepare('DELETE FROM password_resets WHERE account_id=? OR expires_at<=?').run(a.id, U.iso(now));
      db.prepare('INSERT INTO password_resets (token_hash, account_id, expires_at) VALUES (?,?,?)').run(S.sha256(token), a.id, U.iso(new Date(+now + LINK_MINUTES * 60000)));
      const href = `${(process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '')}/nouveau-mot-de-passe/${token}`;
      const text = `${M.hello(a)}\n\nVous avez demandé un nouveau mot de passe pour votre compte ${M.APP()} (${a.company_name}). Le lien ci-dessous marche une seule fois, pendant 1 heure.\n\nVous n'avez rien demandé ? Ignorez cet e-mail : votre mot de passe ne change pas.`;
      // Envoi direct, sans passer par la liste des messages : le lien ne doit rester écrit nulle part.
      providers.sendEmail(M.sender(db), { to: a.email, subject: 'Choisir un nouveau mot de passe', html: M.compose(db, text, [{ label: 'Choisir mon nouveau mot de passe', href }]), text: `${text}\n\n${href}` })
        .catch((e) => console.error('[mot de passe oublié] e-mail non parti :', e.message));
    }
    // Quelqu'un de l'équipe : même principe, avec le lien « choisir mon mot de passe ».
    const m = a ? null : db.prepare('SELECT m.* FROM members m JOIN accounts x ON x.id=m.account_id WHERE m.email=? AND x.active=1').get(email);
    if (m) {
      const EQ = require('./equipe');
      EQ.mail(db, m, 'Choisir un nouveau mot de passe', `Bonjour ${m.name},\n\nVous avez demandé un nouveau mot de passe. Le lien ci-dessous marche une seule fois, pendant 1 heure.\n\nVous n'avez rien demandé ? Ignorez cet e-mail.`, 'Choisir mon nouveau mot de passe', EQ.invite(db, m, 1));
    }
    res.send(box('Regardez vos e-mails', `<p>Si un compte existe pour <b>${U.esc(email)}</b>, un lien vient de partir. Il est valable 1 heure.</p><p class="small muted">Rien après quelques minutes ? Regardez dans les courriers indésirables, ou vérifiez l'adresse.</p><p><a class="btn sec" href="/mot-de-passe-oublie">Essayer une autre adresse</a></p>`));
  });

  const expired = (res) => res.status(410).send(box('Ce lien ne marche plus', '<p>Il a déjà servi ou il date de plus d\'une heure.</p><p><a class="btn" href="/mot-de-passe-oublie">Recevoir un nouveau lien</a></p>'));
  const newForm = (token, a, e = '') => box('Nouveau mot de passe', `${err(e)}<p class="muted small">${U.esc(a.company_name)} · ${U.esc(a.email)}</p>
<form method="post" action="/nouveau-mot-de-passe/${U.esc(token)}"><input type="email" name="email" value="${U.esc(a.email)}" autocomplete="username" hidden><label for="pw">Nouveau mot de passe (${MIN} caractères minimum)</label><input id="pw" type="password" name="password" minlength="${MIN}" maxlength="200" required autofocus autocomplete="new-password">
<p><button class="btn" style="width:100%">Enregistrer</button></p></form>`);
  r.get('/nouveau-mot-de-passe/:token', (req, res) => {
    const a = accountFor(req.params.token); if (!a) return expired(res);
    res.setHeader('Cache-Control', 'no-store');
    res.send(newForm(req.params.token, a));
  });
  r.post('/nouveau-mot-de-passe/:token', A.sameOrigin, (req, res) => {
    if (tries.hit(req.ip)) return res.status(429).send(box('Trop d\'essais', '<p>Réessayez dans une heure.</p>'));
    const a = accountFor(req.params.token); if (!a) return expired(res);
    const pw = String(req.body.password || '');
    if (pw.length < MIN || pw.length > 200) return res.status(400).send(newForm(req.params.token, a, pw.length < MIN ? `Le mot de passe doit faire au moins ${MIN} caractères.` : 'Mot de passe trop long (200 caractères maximum).'));
    db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(U.hashPassword(pw), a.id);
    db.prepare('DELETE FROM password_resets WHERE account_id=?').run(a.id);
    db.prepare('DELETE FROM sessions WHERE account_id=? AND admin_id IS NULL AND member_id IS NULL').run(a.id); // tous les appareils sont déconnectés
    M.passwordChanged(db, a);
    require('../engine').processDue(db).catch(() => {});
    res.redirect('/connexion?ok=1');
  });
  return r;
};
