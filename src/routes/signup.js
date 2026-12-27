// Inscription en libre-service : l'artisan choisit sa formule, crée son compte et paie en ligne.
const express = require('express');
const U = require('../util');
const B = require('../billing');
const { publicLayout, APP_NAME } = require('../views');
const { createSession } = require('../auth');
const TR = require('../trades');
const M = require('../accountmail');

const hits = require('../security').limiter({ windowMs: 3600000, max: 6 });
const limited = (ip) => hits.hit(ip);

module.exports = (db) => {
  const r = express.Router();
  const eur = (n) => `${U.prix(n)} €`;

  function page(values = {}, error = '') {
    const v = (k) => U.esc(values[k] || '');
    const plan = B.PLANS[values.plan] ? values.plan : 'complet';
    const left = B.pioneersLeft(db);
    const cards = Object.entries(B.PLANS).map(([k, p]) => `<label class="plan${k === plan ? ' on' : ''}"><input type="radio" name="plan" value="${k}" ${k === plan ? 'checked' : ''}>
<div class="plan-n">${p.name}</div><div class="plan-p"><b>${eur(p.monthly)}</b> /mois</div>${left ? `<div class="small"><b>1er mois et mise en place offerts</b> (offre Pionniers, encore ${left} place${left > 1 ? 's' : ''})</div>` : `<div class="small muted">+ ${eur(p.setup)} de mise en place (une fois)</div>`}
<ul>${p.features.map((f) => `<li>${U.esc(f)}</li>`).join('')}</ul></label>`).join('');
    const test = B.enabled() && B.testMode() ? '<div class="banner info">Mode test : aucun vrai paiement. Utilisez la carte <b>4242 4242 4242 4242</b>, une date future et n\'importe quel code.</div>' : '';
    const noPay = !B.enabled() ? '<p class="small muted">Votre compte sera activé après un rapide appel de mise en place. Aucun paiement n\'est demandé maintenant.</p>' : '<p class="small muted">Paiement sécurisé par Stripe. Résiliable chaque mois depuis votre espace.</p>';
    return publicLayout(`Inscription · ${APP_NAME()}`, `<div class="card"><h1>Démarrer avec ${U.esc(APP_NAME())}</h1>
<p class="muted">Vous préférez en parler d'abord ? <a href="/rappelez-moi?de=inscription">Romain vous rappelle</a> · <a href="/demo">Voir la démo</a></p>${test}
${left ? `<div class="banner info">${U.esc(B.OFFER.short)}</div>` : ''}
${error ? `<div class="flash err">${U.esc(error)}</div>` : ''}
<form method="post" action="/inscription"><div class="plans">${cards}</div>
<h2>Votre entreprise</h2>
<div class="row"><div><label>Nom de l'entreprise *</label><input name="company_name" required value="${v('company_name')}"></div><div><label>Votre nom *</label><input name="owner_name" required autocomplete="name" value="${v('owner_name')}"></div></div>
<div class="row"><div><label>E-mail *</label><input name="email" type="email" required autocomplete="email" value="${v('email')}"></div><div><label>Mobile *</label><input name="phone" type="tel" required autocomplete="tel" placeholder="${U.C(null).mobileExample}" value="${v('phone')}"></div></div>
<label>Numéro d'entreprise (BCE / TVA) *</label><input name="siret" inputmode="text" placeholder="BE 0123.456.789" value="${v('siret')}"><div class="small muted" style="margin-top:-6px;margin-bottom:10px">Il figure sur vos factures. Il nous sert à vous envoyer les factures Ouvrago par Peppol (facturation électronique obligatoire entre entreprises).</div>
<div class="row"><div><label>Votre métier *</label><select name="trade" required>${TR.tradeOptions(values.trade)}</select></div>
<div><label>Autre métier (facultatif)</label><select name="trade2"><option value="">Aucun</option>${Object.entries(TR.TRADES).sort((x, y) => x[1].label.localeCompare(y[1].label, 'fr')).map(([k, t]) => `<option value="${k}" ${values.trade2 === k ? 'selected' : ''}>${U.esc(t.label)}</option>`).join('')}</select></div></div>
<div class="row"><div><label>Commune</label><input name="city" value="${v('city')}"></div><div><label>Pays</label><select name="country">${Object.entries(U.COUNTRIES).map(([k, c]) => `<option value="${k}" ${(values.country || U.DEFAULT_COUNTRY()) === k ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div></div>
<label>Mot de passe * (10 caractères minimum)</label><input name="password" type="password" minlength="10" maxlength="200" required autocomplete="new-password">
<input class="hp" name="ne_pas_remplir" tabindex="-1" autocomplete="off">
<label class="chk"><input type="checkbox" name="cgv" value="1" required ${values.cgv ? 'checked' : ''}> <span>J'accepte les <a href="/conditions-generales" target="_blank" rel="noopener">conditions générales d'abonnement</a> et j'ai lu la <a href="/confidentialite" target="_blank" rel="noopener">politique de confidentialité</a>.</span></label>
<p><button class="btn" style="width:100%">${B.enabled() ? 'Continuer vers le paiement' : 'Créer mon compte'}</button></p>${noPay}
<p class="small muted">Abonnement au mois, sans engagement. Aucune TVA n'est ajoutée à ces prix.${B.enabled() ? ' Une facture vous est envoyée après chaque paiement.' : ''}</p></form></div>`, { legal: true, meta: '<meta name="description" content="Créez votre compte Ouvrago : 49 € par mois, sans engagement. Relances de devis, demandes en ligne et avis Google pour les artisans du bâtiment.">' });
  }

  r.get('/inscription', (req, res) => res.send(page({ plan: req.query.formule, trade: req.query.metier })));
  r.post('/inscription', async (req, res, next) => {
    try {
      const b = req.body || {};
      if (b.ne_pas_remplir) return res.redirect('/inscription');
      if (limited(req.ip)) return res.status(429).send(page(b, 'Trop de tentatives. Réessayez dans une heure.'));
      const email = String(b.email || '').trim().toLowerCase();
      const country = U.COUNTRIES[b.country] ? b.country : U.DEFAULT_COUNTRY();
      let error = '';
      if (!b.company_name || !b.owner_name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) error = 'Merci de remplir tous les champs obligatoires.';
      else if (country === 'BE' && !B.normalizeBce(b.siret)) error = "Le numéro d'entreprise (BCE) semble incorrect. Il compte 10 chiffres, par exemple 0123.456.789.";
      else if (country !== 'BE' && !String(b.siret || '').trim()) error = "Merci d'indiquer votre numéro d'entreprise.";
      else if (!U.normalizePhone(b.phone, country)) error = 'Le numéro de mobile semble incorrect.';
      else if (String(b.password || '').length < 8) error = 'Le mot de passe doit faire au moins 8 caractères.';
      else if (!b.cgv) error = 'Merci d\'accepter les conditions générales.';
      else if (require('../auth').emailTaken(db, email)) error = 'Un compte existe déjà avec cet e-mail. Connectez-vous ou contactez-nous.';
      if (error) return res.status(400).send(page(b, error));
      let a = B.createAccount(db, { ...b, email, country, active: 0, billing_status: B.enabled() ? 'en_attente_paiement' : 'a_valider' });
      // Trace de l'acceptation des conditions : date + version des textes.
      db.prepare('UPDATE accounts SET cgv_accepted=? WHERE id=?').run(`${U.iso(new Date())} · version du ${require('../legal').VERSION}`, a.id);
      if (b.trade2) { db.prepare('UPDATE accounts SET trades_extra=? WHERE id=?').run(TR.cleanExtra([b.trade2], a.trade), a.id); a = db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id); }
      if (B.enabled()) return res.redirect(303, await B.checkoutUrl(db, a));
      B.notifyAdmin(db, `Nouvelle inscription à valider : ${a.company_name}`, `${a.company_name} (${a.owner_name}, ${a.email}, ${U.displayPhone(a.phone)}) s'est inscrit en formule ${B.PLANS[a.plan].name}. Validez le compte dans l'administration.`);
      M.signupReceived(db, a);
      require('../engine').processDue(db).catch(() => {});
      res.send(publicLayout('Inscription reçue', `<div class="card" style="max-width:560px;margin:40px auto"><h1>✅ Merci, c'est noté !</h1><p>Nous vous appelons ${M.CALL_DELAY()} pour mettre votre compte en place ensemble (environ 20 minutes).</p><p>Un e-mail de confirmation part maintenant vers <b>${U.esc(a.email)}</b>, et un autre dès que votre compte est ouvert. Rien reçu ? Regardez dans les courriers indésirables.</p><p><a href="/demo">En attendant, découvrez la démo</a></p></div>`));
    } catch (e) { next(e); }
  });

  // Retour de Stripe après paiement
  r.get('/inscription/merci', async (req, res, next) => {
    try {
      if (!B.enabled() || !/^cs_[A-Za-z0-9_]+$/.test(req.query.session_id || '')) return res.redirect('/connexion');
      const session = await B.client().checkout.sessions.retrieve(req.query.session_id);
      const a = B.activateFromSession(db, session);
      if (!a) return res.send(publicLayout('Paiement en cours', '<div class="card" style="max-width:560px;margin:40px auto"><h1>Paiement en cours de validation</h1><p>Votre paiement n\'est pas encore confirmé. Vous recevrez un e-mail dès que c\'est fait. <a href="/connexion">Se connecter</a></p></div>'));
      createSession(db, res, a.id);
      res.redirect('/app?ok=' + encodeURIComponent('Bienvenue ! Votre compte est actif. Commencez par Réglages : votre lien d\'avis Google et votre nom d\'expéditeur SMS.'));
    } catch (e) { next(e); }
  });
  r.get('/inscription/annule', (req, res) => res.send(publicLayout('Paiement annulé', `<div class="card" style="max-width:560px;margin:40px auto"><h1>Paiement annulé</h1><p>Rien n'a été débité. Vous pouvez reprendre quand vous voulez en vous connectant avec votre e-mail et votre mot de passe.</p><p><a class="btn" href="/connexion">Reprendre le paiement</a></p></div>`)));

  return r;
};
