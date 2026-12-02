// Point d'entrée : `npm start`
process.removeAllListeners('warning');
const path = require('node:path');
const express = require('express');
const { openDb } = require('./db');
const A = require('./auth');
const E = require('./engine');
const U = require('./util');
const { publicLayout, APP_NAME } = require('./views');
const S = require('./security');

function createApp(db) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(S.headers);
  // Stripe signe ses messages : il faut le corps brut, avant le décodage JSON.
  app.post('/webhooks/stripe', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
    const B = require('./billing');
    if (!B.enabled() || !process.env.STRIPE_WEBHOOK_SECRET) return res.status(404).json({ ok: false });
    let event;
    try { event = B.client().webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET); } catch (e) { return res.status(400).json({ ok: false, error: 'signature' }); }
    try { res.json({ ok: true, handled: B.handleEvent(db, event) }); } catch (e) { console.error('[stripe]', e); res.status(500).json({ ok: false }); }
  });
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  app.use(express.json({ limit: '200kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    maxAge: '1h',
    // Le service worker et le manifeste doivent être relus à chaque visite pour que les mises à jour arrivent vite.
    setHeaders: (res, file) => { if (/(sw\.js|manifest\.webmanifest|offline\.html)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); },
  }));
  app.use(A.loadSession(db));

  app.get('/health', (req, res) => res.json({ ok: true }));
  app.get('/', (req, res) => res.redirect(req.account ? (req.account.is_admin ? '/admin' : '/app') : '/connexion'));

  const loginPage = (err = '') => publicLayout(`Connexion · ${APP_NAME()}`, `<div class="card" style="max-width:420px;margin:40px auto"><h1>${U.esc(APP_NAME())}</h1><p class="muted">Espace artisan</p>
${err ? `<div class="flash err">${U.esc(err)}</div>` : ''}<form method="post" action="/connexion"><label>E-mail</label><input name="email" type="email" required autofocus autocomplete="username"><label>Mot de passe</label><input name="password" type="password" required autocomplete="current-password"><label class="check" style="display:flex;gap:8px;align-items:center;font-weight:400;margin-top:10px"><input type="checkbox" name="remember" value="1" checked style="width:auto;margin:0"> Rester connecté sur cet appareil</label><p><button class="btn" style="width:100%">Se connecter</button></p></form><p class="small muted" style="text-align:center">Pas encore client ? <a href="/demo">Voir la démo</a> · <a href="/inscription">S'inscrire</a></p></div>`, { app: true, legal: true });
  app.get('/connexion', (req, res) => res.send(loginPage()));
  // Anti-devinette : 10 essais ratés par connexion internet et 8 par compte, puis 15 minutes d'attente.
  const byIp = S.limiter({ windowMs: 900000, max: 10 }), byEmail = S.limiter({ windowMs: 900000, max: 8 });
  const DUMMY = U.hashPassword(U.token(12)); // même temps de réponse que le compte existe ou non
  app.post('/connexion', A.sameOrigin, (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
    if (byIp.blocked(req.ip) || byEmail.blocked(email)) return res.status(429).send(loginPage('Trop de tentatives, réessayez dans 15 minutes.'));
    const a = db.prepare('SELECT * FROM accounts WHERE email=?').get(email);
    const ok = U.checkPassword(String(req.body.password || '').slice(0, 200), a ? a.password_hash : DUMMY);
    if (!a || !ok) {
      byIp.add(req.ip); byEmail.add(email);
      if (a && byEmail.blocked(email)) console.warn(`[sécurité] connexion bloquée 15 min pour ${email} (trop d'essais ratés)`);
      return res.status(401).send(loginPage('E-mail ou mot de passe incorrect.'));
    }
    byEmail.reset(email);
    if (!a.active && a.billing_status === 'en_attente_paiement' && require('./billing').enabled()) return require('./billing').checkoutUrl(db, a).then((u) => res.redirect(303, u)).catch(() => res.status(503).send(loginPage('Paiement indisponible pour le moment, réessayez dans un instant.')));
    if (!a.active && a.billing_status === 'a_valider') return res.status(403).send(loginPage('Votre inscription est bien reçue : nous vous appelons très vite pour activer votre compte.'));
    if (!a.active) return res.status(403).send(loginPage('Compte suspendu. Contactez votre prestataire.'));
    A.createSession(db, res, a.id, null, { remember: req.body.remember === '1' });
    res.redirect(a.is_admin ? '/admin' : '/app');
  });
  // ---- Démo en ligne : chaque visiteur reçoit son propre compte fictif (effacé après 24 h) ----
  const demoHits = S.limiter({ windowMs: 3600000, max: 10 });
  app.get('/demo', (req, res) => {
    const { head, icon, MARK, TRADE_ICON } = require('./views');
    const TRS = require('./trades');
    const sel = TRS.tradeKey(req.query.metier);
    const metiers = Object.entries(TRS.TRADES).map(([k, t]) => `<label class="metier"><input type="radio" name="metier" value="${k}" ${k === sel ? 'checked' : ''}><span class="sic">${icon(TRADE_ICON[k] || 'tool')}</span>${U.esc(t.label === 'Entreprise de rénovation' ? 'Rénovation' : t.label)}</label>`).join('');
    const seen = ['Les demandes du mois : formulaire, site et appels manqués rattrapés par SMS', 'Des devis détaillés avec TVA 6 % ou 21 %, acceptés en ligne par le client', 'Les relances J+2, J+7, J+14 qui partent toutes seules', "L'agenda des visites et des chantiers, les avis Google et le bilan du mois"];
    res.send(`${head(`Démo · ${APP_NAME()}`)}<body><div class="demo-page"><div class="demo-l">
<a class="brand" href="https://ouvrago.be"><span class="mark">${MARK}</span>${U.esc(APP_NAME())}</a>
<div><h1>Essayez ${U.esc(APP_NAME())} avec un vrai compte d'artisan</h1></div>
<p class="lead">Vous entrez dans l'espace d'une entreprise bruxelloise fictive, avec un mois d'activité : 22 clients, des devis en cours, un agenda rempli. Cliquez partout, rien n'est envoyé.</p>
<form method="post" action="/demo" style="display:grid;gap:18px"><fieldset class="metiers"><legend>Votre métier</legend>${metiers}</fieldset>
<button class="btn">Ouvrir la démo ${icon('right')}</button></form>
<ul class="seen">${seen.map((x) => `<li>${icon('check')}<span>${U.esc(x)}</span></li>`).join('')}</ul>
<p class="demo-note">Clients et montants fictifs. Aucun SMS ni e-mail n'est envoyé. Votre compte de démonstration s'efface tout seul après 24 heures. Sans inscription.</p>
</div><div class="demo-r" aria-hidden="true"><img src="/demo-apercu.webp" alt="" width="960" loading="eager"></div></div>${require('./legal').footer()}</body></html>`);
  });
  app.post('/demo', async (req, res, next) => {
    try {
      if (demoHits.blocked(req.ip)) return res.status(429).send(publicLayout('Démo', '<div class="card">Trop de démos ouvertes depuis votre connexion. Réessayez dans une heure.</div>'));
      demoHits.add(req.ip);
      const a = await require('./demo').createDemoAccount(db, req.body && req.body.metier);
      A.createSession(db, res, a.id, null, { remember: false });
      res.redirect('/app');
    } catch (e) { next(e); }
  });
  app.post('/deconnexion', A.sameOrigin, (req, res) => { A.destroySession(db, req, res); res.redirect('/connexion'); });

  const navCounts = (req, res, next) => { try { req.navCounts = { nouveau: db.prepare("SELECT COUNT(*) n FROM leads WHERE account_id=? AND status='nouveau'").get(req.account.id).n }; } catch { req.navCounts = {}; } next(); };
  app.use('/app', A.requireLogin, A.sameOrigin, navCounts, require('./routes/agenda')(db), require('./routes/chauffage')(db), require('./routes/import')(db), require('./routes/app')(db));
  app.use('/admin', A.requireLogin, A.sameOrigin, A.requireAdmin(db), require('./routes/admin')(db));
  app.use('/', require('./legal').routes());
  app.use('/', require('./routes/signup')(db));
  app.use('/', require('./routes/chauffage').publicRoutes(db));
  app.use('/', require('./routes/public')(db));
  app.use((req, res) => res.status(404).send(publicLayout('Page introuvable', '<div class="card"><h1>Page introuvable</h1><p><a href="/">Retour</a></p></div>')));
  app.use((err, req, res, next) => { console.error(err); res.status(500).send(publicLayout('Erreur', '<div class="card"><h1>Oups, une erreur est survenue</h1><p>Réessayez dans un instant.</p></div>')); });
  return app;
}

if (require.main === module) {
  const db = openDb();
  A.ensureAdmin(db);
  const port = process.env.PORT || 3000;
  createApp(db).listen(port, () => {
    const m = require('./providers').providerMode();
    console.log(`${APP_NAME()} démarré sur ${E.BASE()} (port ${port}) · SMS : ${m.sms} · e-mail : ${m.email}`);
  });
  E.startScheduler(db);
}

module.exports = { createApp };
