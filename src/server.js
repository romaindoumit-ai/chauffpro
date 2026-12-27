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
  app.use(S.clientIp);
  app.use(S.headers);
  app.use(require('./domaine').middleware(db)); // visites par le domaine d'un artisan : son mini-site seulement
  // Stripe signe ses messages : il faut le corps brut, avant le décodage JSON.
  app.post('/webhooks/stripe', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
    const B = require('./billing');
    if (!B.enabled() || !process.env.STRIPE_WEBHOOK_SECRET) return res.status(404).json({ ok: false });
    let event;
    try { event = B.client().webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET); } catch (e) { return res.status(400).json({ ok: false, error: 'signature' }); }
    try { res.json({ ok: true, handled: B.handleEvent(db, event) }); } catch (e) { console.error('[stripe]', e); res.status(500).json({ ok: false }); }
  });
  // Devis reçus par e-mail (copie cachée ou transfert) : le service de réception envoie l'e-mail en JSON, pièces jointes comprises.
  // La clé est vérifiée AVANT de lire l'e-mail : un inconnu ne peut pas occuper la mémoire avec de gros envois.
  const IN = require('./inbound');
  const inboundGuard = (req, res, next) => (!IN.enabled() ? res.status(404).json({ ok: false }) : S.inboundKeyOk(req) ? next() : res.status(403).json({ ok: false }));
  app.post('/webhooks/email-entrant', inboundGuard, express.json({ limit: '20mb' }), async (req, res) => {
    const out = [];
    for (const mail of IN.normalize(req.body)) {
      try { out.push(await IN.handle(db, mail)); } catch (e) { console.error('[e-mail entrant]', e); out.push({ ok: false, reason: 'erreur' }); }
    }
    E.processDue(db).catch(() => {});
    res.json({ ok: true, results: out }); // toujours 200 : sinon le service renverrait le même e-mail en boucle
  });
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  app.use(express.json({ limit: '200kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    maxAge: '1h',
    // Le service worker et le manifeste doivent être relus à chaque visite pour que les mises à jour arrivent vite.
    setHeaders: (res, file) => { if (/(sw\.js|manifest\.webmanifest|offline\.html)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); },
  }));
  app.use(require('./routes/visites').publicRoute(db)); // avant la session : une visite du site n'est pas une connexion de l'artisan
  app.use(A.loadSession(db));
  // Démo : aucun lien « Appeler », « SMS » ou « WhatsApp » ne part vers un numéro fictif.
  app.use((req, res, next) => {
    const send = res.send.bind(res);
    res.send = (body) => send(typeof body === 'string' && body.includes('324700000') ? require('./demo').neutralize(body) : body);
    const redirect = res.redirect.bind(res);
    res.redirect = (...args) => redirect(...args.map((x) => (typeof x === 'string' ? x.replace(/^https:\/\/wa\.me\/324700000\d\d\?/, '/demo/contact?via=whatsapp&') : x)));
    next();
  });

  const EQ = require('./routes/equipe');
  // /health : lu par Render, qui relance l'appli s'il échoue. Seulement la base, pour ne pas relancer en boucle pour autre chose.
  // /etat : lu par la surveillance extérieure, qui prévient Romain. Base, moteur d'envoi et disque.
  const H = require('./health');
  app.get('/health', (req, res) => { const ok = H.baseOk(db); res.status(ok ? 200 : 503).json({ ok }); });
  app.get('/etat', (req, res) => {
    const s = H.status(db);
    res.set('Cache-Control', 'no-store').status(s.ok ? 200 : 503).json({ ok: s.ok, ...Object.fromEntries(Object.entries(s.checks).map(([k, v]) => [k, v ? 'ok' : 'probleme'])) });
  });
  app.get('/', (req, res) => res.redirect(req.account ? (req.account.is_admin ? '/admin' : '/app') : '/connexion'));

  const loginPage = (err = '', ok = '') => publicLayout(`Connexion · ${APP_NAME()}`, `<div class="card" style="max-width:420px;margin:40px auto"><h1>${U.esc(APP_NAME())}</h1><p class="muted">Espace artisan</p>
${ok ? `<div class="flash">${U.esc(ok)}</div>` : ''}${err ? `<div class="flash err">${U.esc(err)}</div>` : ''}<form method="post" action="/connexion"><label>E-mail</label><input name="email" type="email" required autofocus autocomplete="username"><label>Mot de passe</label><input name="password" type="password" required autocomplete="current-password"><label class="check" style="display:flex;gap:8px;align-items:center;font-weight:400;margin-top:10px"><input type="checkbox" name="remember" value="1" checked style="width:auto;margin:0"> Rester connecté sur cet appareil</label><p><button class="btn" style="width:100%">Se connecter</button></p></form><p style="text-align:center"><a href="/mot-de-passe-oublie">Mot de passe oublié ?</a></p><p class="small muted" style="text-align:center">Pas encore client ? <a href="/demo">Voir la démo</a> · <a href="/inscription">S'inscrire</a></p></div>`, { app: true, legal: true });
  app.get('/connexion', (req, res) => res.send(loginPage('', req.query.ok === '1' ? 'Votre nouveau mot de passe est enregistré. Connectez-vous.' : '')));
  // Anti-devinette : 10 essais ratés par connexion internet et 8 par compte, puis 15 minutes d'attente.
  const byIp = S.limiter({ windowMs: 900000, max: 10 }), byEmail = S.limiter({ windowMs: 900000, max: 8 });
  const T = require('./totp');
  const PENDING_MS = 5 * 60000, pending = new Map(); // mot de passe accepté, code attendu
  const codeHits = S.limiter({ windowMs: 900000, max: 10 });
  const codePage = (id, err = '') => publicLayout(`Code de connexion · ${APP_NAME()}`, `<div class="card" style="max-width:420px;margin:40px auto"><h1>Code de connexion</h1><p class="muted">Ouvrez votre appli d'authentification et tapez le code à 6 chiffres d'Ouvrago.</p>
${err ? `<div class="flash err">${U.esc(err)}</div>` : ''}<form method="post" action="/connexion/code"><input type="hidden" name="etape" value="${U.esc(id)}"><label>Code</label><input name="code" required autofocus autocomplete="one-time-code" inputmode="text" maxlength="20"><p><button class="btn" style="width:100%">Valider</button></p></form><p class="small muted">Téléphone perdu ? Tapez un de vos codes de secours. <a href="/connexion">Recommencer</a></p></div>`, { app: true });
  const DUMMY = U.hashPassword(U.token(12)); // même temps de réponse que le compte existe ou non
  app.post('/connexion', A.sameOrigin, (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
    if (byIp.blocked(req.ip) || byEmail.blocked(email)) return res.status(429).send(loginPage('Trop de tentatives, réessayez dans 15 minutes.'));
    const a = db.prepare('SELECT * FROM accounts WHERE email=?').get(email);
    const ok = U.checkPassword(String(req.body.password || '').slice(0, 200), a ? a.password_hash : DUMMY);
    // Pas un compte d'artisan : peut-être quelqu'un de son équipe.
    const m = a ? null : db.prepare('SELECT m.*, x.active FROM members m JOIN accounts x ON x.id=m.account_id WHERE m.email=? AND m.password_hash IS NOT NULL').get(email);
    if (m && U.checkPassword(String(req.body.password || '').slice(0, 200), m.password_hash)) {
      byEmail.reset(email);
      if (!m.active) return res.status(403).send(loginPage('Le compte de votre entreprise est suspendu. Parlez-en à votre patron.'));
      A.createSession(db, res, m.account_id, null, { remember: req.body.remember === '1', member: m.id });
      return res.redirect(m.role === 'associe' ? '/app' : '/equipe');
    }
    if (!a || !ok) {
      byIp.add(req.ip); byEmail.add(email);
      if (a && byEmail.blocked(email)) console.warn(`[sécurité] connexion bloquée 15 min pour ${email} (trop d'essais ratés)`);
      return res.status(401).send(loginPage('E-mail ou mot de passe incorrect.'));
    }
    byEmail.reset(email);
    if (!a.active && a.billing_status === 'en_attente_paiement' && require('./billing').enabled()) return require('./billing').checkoutUrl(db, a).then((u) => res.redirect(303, u)).catch(() => res.status(503).send(loginPage('Paiement indisponible pour le moment, réessayez dans un instant.')));
    if (!a.active && a.billing_status === 'a_valider') return res.status(403).send(loginPage('Votre inscription est bien reçue : nous vous appelons pour ouvrir votre compte. Vous recevrez un e-mail dès que c\'est fait.'));
    if (!a.active) return res.status(403).send(loginPage('Compte suspendu. Écrivez-nous à contact@ouvrago.be ou appelez le 0478 75 36 18.'));
    const remember = req.body.remember === '1';
    if (a.is_admin && T.active(a)) {
      const id = U.token(24);
      for (const [k, v] of pending) if (Date.now() - v.at > PENDING_MS) pending.delete(k);
      pending.set(id, { accountId: a.id, remember, tries: 0, at: Date.now() });
      return res.set('Cache-Control', 'no-store').send(codePage(id));
    }
    A.createSession(db, res, a.id, null, { remember });
    res.redirect(a.is_admin ? '/admin' : '/app');
  });
  // Deuxième étape pour l'administrateur : le code de son appli d'authentification (ou un code de secours).
  app.post('/connexion/code', A.sameOrigin, (req, res) => {
    const id = String(req.body.etape || ''), p = pending.get(id);
    if (!p || Date.now() - p.at > PENDING_MS) { pending.delete(id); return res.status(401).send(loginPage('Délai dépassé : reconnectez-vous.')); }
    if (codeHits.blocked(p.accountId)) return res.status(429).send(loginPage('Trop de codes faux, réessayez dans 15 minutes.'));
    if (!T.verify(db, p.accountId, req.body.code)) {
      codeHits.add(p.accountId);
      if (++p.tries >= 5) { pending.delete(id); return res.status(401).send(loginPage('Trop de codes faux : reconnectez-vous.')); }
      return res.status(401).set('Cache-Control', 'no-store').send(codePage(id, T.refusal(db.prepare('SELECT * FROM accounts WHERE id=?').get(p.accountId), req.body.code)));
    }
    pending.delete(id); codeHits.reset(p.accountId);
    A.createSession(db, res, p.accountId, null, { remember: p.remember, mfa: true });
    res.redirect('/admin');
  });
  // ---- Démo en ligne : chaque visiteur reçoit son propre compte fictif (effacé après 24 h) ----
  const demoHits = S.limiter({ windowMs: 3600000, max: 10 });
  app.get('/demo', (req, res) => {
    const { head, icon, MARK } = require('./views');
    const TRS = require('./trades');
    const steps = [['Un devis sans réponse', 'Les relances sont parties toutes seules, à J+2, J+7 et J+14.'], ['Ce que voit votre client', 'Le devis sur son téléphone. Il répond en un clic.'], ['Votre mois en euros', 'Devis envoyés, signés, et ceux signés après une relance.']];
    const meta = `<meta name="description" content="Essayez Ouvrago sans inscription : le compte d'un artisan fictif, avec ses demandes, ses devis relancés et son bilan du mois."><link rel="canonical" href="${E.BASE()}/demo">`;
    res.send(`${head(`Démo du logiciel pour artisans · ${APP_NAME()}`, null, { meta })}<body><div class="demo-page"><div class="demo-l">
<a class="brand" href="https://ouvrago.be"><span class="mark">${MARK}</span>${U.esc(APP_NAME())}</a>
<div><h1>Faites le tour en 60 secondes</h1></div>
<p class="lead">Vous entrez dans le compte d'un artisan fictif, après un mois d'activité. Sans inscription.</p>
<form method="post" action="/demo" class="demo-form"><label for="metier">Votre métier</label><select id="metier" name="metier">${TRS.tradeOptions(req.query.metier)}</select>
<button class="btn">Ouvrir la démo ${icon('right')}</button></form>
<div><p class="demo-t">Trois choses à regarder</p><ol class="demo-steps">${steps.map(([t, d]) => `<li><b>${U.esc(t)}</b><span>${U.esc(d)}</span></li>`).join('')}</ol></div>
<p class="demo-note">Clients, numéros et montants fictifs. Aucun message n'est envoyé. Votre démo s'efface toute seule après 24 heures.</p>
<p class="demo-note">Une question ? <a href="/rappelez-moi?de=demo">Romain vous rappelle</a>, ou appelez le <a href="tel:+32478753618">0478 75 36 18</a>.</p>
</div><div class="demo-r" aria-hidden="true"><img src="/demo-apercu.webp" alt="" width="960" loading="eager"></div></div>${require('./legal').footer()}</body></html>`);
  });
  // Pages d'arrêt de la démo : un bouton « Appeler », « WhatsApp » ou « Avis Google » ne contacte jamais personne.
  const demoStop = (title, text) => publicLayout(`${title} · ${APP_NAME()}`, `<div class="card"><h1>${title}</h1>${text}<p><a class="btn" href="/app" onclick="if(history.length>1){history.back();return false}window.close()">Revenir à la démo</a></p></div>`, { meta: '<meta name="robots" content="noindex">' });
  app.get('/demo/contact', (req, res) => {
    const via = req.query.via, msg = String(req.query.text || '').slice(0, 1500);
    res.send(demoStop('Ce client est fictif', `<p>${via === 'whatsapp' ? "Dans votre compte, ce bouton ouvre WhatsApp sur votre téléphone, avec le message déjà écrit. Vous n'avez plus qu'à l'envoyer." : via === 'sms' ? 'Dans votre compte, ce bouton ouvre vos SMS, avec le message déjà écrit.' : 'Dans votre compte, ce bouton lance l\'appel depuis votre téléphone.'}</p>${msg ? `<blockquote class="demo-msg">${U.esc(msg)}</blockquote>` : ''}`));
  });
  app.get('/demo/avis-google', (req, res) => res.send(demoStop('Ici s\'ouvre votre fiche Google', "<p>Dans votre compte, le client arrive directement sur la page pour laisser un avis sur votre entreprise. L'avis reste sur votre fiche Google, même si vous arrêtez Ouvrago.</p>")));
  app.post('/demo', async (req, res, next) => {
    try {
      if (demoHits.blocked(req.ip)) return res.status(429).send(publicLayout('Démo', '<div class="card">Trop de démos ouvertes depuis votre connexion. Réessayez dans une heure.</div>'));
      demoHits.add(req.ip);
      const a = await require('./demo').createDemoAccount(db, req.body && req.body.metier);
      A.createSession(db, res, a.id, null, { remember: false });
      res.redirect('/app');
    } catch (e) { next(e); }
  });
  // ---- Démo au nom d'un prospect (lien créé par Romain dans /admin/demos) ----
  // Page d'accueil puis bouton : les robots qui affichent un aperçu du lien (WhatsApp, Gmail…) ne créent rien et ne comptent pas comme une ouverture.
  app.get('/demo/p/:token', (req, res) => {
    const D = require('./demo'), link = D.getDemoLink(db, req.params.token);
    if (!link) return res.status(404).send(publicLayout('Démo', `<div class="card"><h1>Ce lien de démo a expiré</h1><p>Vous pouvez ouvrir la démo générale : <a href="/demo">${U.esc(E.BASE().replace(/^https?:\/\//, ''))}/demo</a>, ou appeler Romain au 0478 75 36 18.</p></div>`, { legal: true }));
    const { icon } = require('./views');
    const first = (link.owner_name || '').split(' ')[0];
    const T = require('./trades').tradeOf({ trade: link.trade });
    const meta = `<meta name="robots" content="noindex"><meta property="og:title" content="${U.esc(`${link.company_name} avec ${APP_NAME()} : votre démo`)}"><meta property="og:description" content="Vos demandes, vos devis relancés automatiquement et vos avis Google, au nom de ${U.esc(link.company_name)}.">`;
    res.send(publicLayout(`Démo ${link.company_name} · ${APP_NAME()}`, `<div class="card"><div class="muted small">${U.esc(APP_NAME())} · démo préparée pour vous</div>
<h1>${first ? `Bonjour ${U.esc(first)}, voici` : 'Voici'} ${U.esc(link.company_name)} avec ${U.esc(APP_NAME())}</h1>
<p>Un espace déjà au nom de ${U.esc(link.company_name)} (${U.esc(T.label.toLowerCase())}${link.city ? `, ${U.esc(link.city)}` : ''}) : votre mini-site, votre formulaire « Demander un devis », des devis relancés tout seuls, l'agenda et les avis Google. Le tour prend 60 secondes.</p>
<ul class="small" style="line-height:1.8;padding-left:18px"><li>Les clients et les montants sont fictifs.</li><li>Aucun message n'est envoyé : cliquez partout sans risque.</li><li>Rien à installer, aucune inscription.</li></ul>
<form method="post"><button class="btn" style="width:100%">Ouvrir ma démo ${icon('right')}</button></form>
<p class="small muted" style="margin-top:14px">Une question ? Romain, ${U.esc(APP_NAME())} : <a href="tel:+32478753618">0478 75 36 18</a> (appel ou WhatsApp).</p></div>`, { meta, legal: true }));
  });
  app.post('/demo/p/:token', async (req, res, next) => {
    try {
      const D = require('./demo'), link = D.getDemoLink(db, req.params.token);
      if (!link) return res.redirect(`/demo/p/${encodeURIComponent(req.params.token)}`);
      if (demoHits.blocked(req.ip)) return res.status(429).send(publicLayout('Démo', '<div class="card">Trop de démos ouvertes depuis votre connexion. Réessayez dans une heure.</div>'));
      demoHits.add(req.ip);
      const a = await D.personalDemoAccount(db, link);
      const t = U.iso(new Date());
      db.prepare('UPDATE demo_links SET opens=COALESCE(opens,0)+1, first_opened_at=COALESCE(first_opened_at, ?), last_opened_at=? WHERE token=?').run(t, t, link.token);
      // Romain est prévenu (e-mail + téléphone) : bon moment pour appeler. Au plus une fois toutes les 6 heures par lien.
      if (!link.last_opened_at || new Date(link.last_opened_at) < U.addHours(new Date(), -6)) {
        const admin = db.prepare('SELECT * FROM accounts WHERE is_admin=1 ORDER BY id LIMIT 1').get();
        if (admin) E.notifyArtisan(db, admin, null, `${link.company_name} a ouvert sa démo`, `${link.owner_name || link.company_name} vient d'ouvrir la démo préparée à son nom (${link.opens ? `${link.opens + 1}e ouverture` : 'première ouverture'}).${link.phone ? `\nTél : ${U.displayPhone(link.phone)}` : ''}${link.note ? `\nNote : ${link.note}` : ''}\nC'est le bon moment pour appeler.`);
      }
      A.createSession(db, res, a.id, null, { remember: false });
      res.redirect('/app');
    } catch (e) { next(e); }
  });
  app.post('/deconnexion', A.sameOrigin, (req, res) => { A.destroySession(db, req, res); res.redirect('/connexion'); });

  // Pastilles du menu : nouvelles demandes d'un artisan, ou artisans intéressés pour le fondateur.
  const navCounts = (req, res, next) => { try { req.navCounts = req.account.is_admin ? { interesses: require('./fondateur').waitingCount(db) } : { nouveau: db.prepare("SELECT COUNT(*) n FROM leads WHERE account_id=? AND status='nouveau'").get(req.account.id).n }; } catch { req.navCounts = {}; } next(); };
  app.use(EQ.join(db), require('./ical').publicRoute(db));
  app.use('/equipe', A.requireLogin, A.sameOrigin, EQ.worker(db));
  // L'appli installée sur le téléphone s'ouvre sur /app : le fondateur arrive dans son espace, pas dans celui d'un artisan.
  app.get('/app', (req, res, next) => (req.account && req.account.is_admin ? res.redirect('/admin') : next()));
  app.use('/app', A.requireLogin, A.sameOrigin, EQ.gate, navCounts, EQ.owner(db), require('./ical').appRoutes(db), require('./routes/agenda')(db), require('./routes/chauffage')(db), require('./routes/import')(db), require('./routes/clients')(db), require('./routes/reglages')(db), require('./routes/abonnement')(db), require('./routes/domaine')(db), require('./routes/export')(db), require('./routes/devis').app(db), require('./routes/app')(db));
  app.use('/admin', A.requireLogin, A.sameOrigin, A.requireAdmin(db), navCounts, require('./routes/devis').admin(db), require('./routes/systeme')(db), require('./routes/contact').adminRoutes(db), require('./routes/visites').adminRoutes(db), require('./routes/admin')(db));
  app.use('/', require('./legal').routes());
  app.use('/', require('./routes/password')(db));
  app.use('/', require('./routes/signup')(db));
  app.use('/', require('./routes/contact').publicRoutes(db));
  app.use('/', require('./routes/chauffage').publicRoutes(db));
  app.use('/', require('./routes/devis').publicPages(db));
  app.use('/', require('./routes/public')(db));
  app.use((req, res) => res.status(404).send(publicLayout('Page introuvable', '<div class="card"><h1>Page introuvable</h1><p><a href="/">Retour</a></p></div>')));
  app.use((err, req, res, next) => {
    if (err.status === 413 || err.type === 'entity.too.large') return res.status(413).send(publicLayout('Fichier trop lourd', '<div class="card"><h1>Fichier trop lourd</h1><p>Réduisez sa taille, ou envoyez moins de photos, puis réessayez.</p><p lang="nl">Het bestand is te zwaar. Verstuur minder of kleinere foto\'s.</p></div>'));
    console.error(err); res.status(500).send(publicLayout('Erreur', '<div class="card"><h1>Oups, une erreur est survenue</h1><p>Réessayez dans un instant.</p></div>')); });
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
  // Demandes « Rappelez-moi » : effacées au bout d'un an.
  const purgeCallbacks = () => { try { require('./routes/contact').purge(db); } catch (e) { console.error('[rappels]', e); } };
  purgeCallbacks(); setInterval(purgeCallbacks, 86400000);
  require('./nightly').start(db);
}

module.exports = { createApp };
