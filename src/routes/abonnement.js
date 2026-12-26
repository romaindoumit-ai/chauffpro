// Page Abonnement : formule, paiement par carte, et résiliation en un bouton (conditions générales, article 5).
const express = require('express');
const U = require('../util');
const B = require('../billing');
const M = require('../accountmail');
const E = require('../engine');
const { appLayout, pageHead } = require('../views');

const TZ = { timeZone: 'Europe/Brussels' };
const ymdOf = (d) => new Date(d).toLocaleDateString('fr-CA', TZ);
const dateFr = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('fr-BE', { day: 'numeric', month: 'long', year: 'numeric' });
/** Même jour N mois plus tard (31 janvier + 1 mois = 28 ou 29 février). */
function addMonths(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number), x = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(d, last));
  return x.toISOString().slice(0, 10);
}
/** Compte payé hors Stripe : fin du mois déjà payé, ou du mois en cours depuis l'ouverture du compte. */
function endOfPaid(db, a, today = ymdOf(new Date())) {
  const free = B.trialDays(a), start = ymdOf(U.addDays(a.activated_at || a.created_at, free)); // les jours offerts décalent le premier paiement
  const paid = db.prepare("SELECT COALESCE(SUM(COALESCE(months,1)),0) n FROM payments WHERE account_id=? AND kind='abonnement'").get(a.id).n;
  let n = free ? paid : Math.max(1, paid);
  while (addMonths(start, n) < today && n < 1200) n++;
  return addMonths(start, n);
}

module.exports = (db) => {
  const r = express.Router();
  const set = (id, at, on) => db.prepare('UPDATE accounts SET cancel_requested_at=?, cancel_on=? WHERE id=?').run(at, on, id);
  const go = (res, k, t) => res.redirect(`/app/abonnement?${k}=${encodeURIComponent(t)}`);

  r.get('/abonnement', (req, res) => {
    const a = req.account, p = B.PLANS[a.plan] || B.PLANS.complet;
    const st = { actif: 'Actif', impaye: 'Dernier paiement refusé : mettez à jour votre carte', resilie: 'Résilié', manuel: 'Actif' }[a.billing_status] || 'Actif';
    const pr = B.prices(a);
    // Compte activé à la main (avant le branchement de Stripe) : l'artisan peut passer au paiement par carte.
    const canStart = B.enabled() && !a.stripe_subscription_id && !a.is_demo && !a.cancel_requested_at;
    const stop = a.is_demo || a.is_admin ? '' : a.cancel_requested_at
      ? `<div class="card" style="max-width:560px;margin-top:14px"><h3>Résiliation demandée</h3><p>Votre abonnement s'arrête le <b>${dateFr(a.cancel_on)}</b>. D'ici là, tout continue de marcher.</p><p class="small">Pensez à <a href="/app/export">télécharger vos données</a> avant cette date. Vos données sont ensuite supprimées sous 30 jours.</p><form method="post" action="/app/abonnement/garder"><button class="btn sec">Finalement, je reste</button></form></div>`
      : `<div class="card" style="max-width:560px;margin-top:14px"><h3>Arrêter</h3><p class="small">Sans engagement : vous arrêtez quand vous voulez, et votre compte marche jusqu'à la fin du mois déjà payé.</p><p><a class="btn sec" href="/app/abonnement/resilier">Résilier mon abonnement</a></p></div>`;
    res.send(appLayout(req, 'Abonnement', `${pageHead('Mon abonnement')}<div class="card" style="max-width:560px"><p>Formule <b>${U.esc(p.name)}</b> · ${U.prix(pr.monthly)} €/mois</p><p><span class="badge st-${a.billing_status === 'impaye' ? 'err' : 'ok'}">${U.esc(st)}</span></p>
${canStart ? `<form method="post" action="/app/abonnement/activer"><button class="btn">Activer le paiement mensuel</button></form><p class="small muted">${B.trialDays(a) ? `${B.trialDays(a)} jours offerts, puis ` : ''}${U.prix(pr.monthly)} €/mois${pr.setup ? ` + ${pr.setup} € de mise en place (une fois)` : ''}. Paiement sécurisé par Stripe, résiliable chaque mois.</p>`
    : a.stripe_customer_id && B.enabled() ? '<form method="post" action="/app/abonnement/portail"><button class="btn">Gérer ma carte et mes factures</button></form>' : ''}
<p class="small muted">Une question ? Romain : <a href="tel:+32478753618">0478 75 36 18</a> ou <a href="mailto:contact@ouvrago.be">contact@ouvrago.be</a>.</p></div>${stop}`, 'abonnement'));
  });
  r.post('/abonnement/activer', async (req, res, next) => {
    try {
      if (!B.enabled() || req.account.stripe_subscription_id || req.account.is_demo || req.adminId) return res.redirect('/app/abonnement');
      res.redirect(303, await B.checkoutUrl(db, req.account));
    } catch (e) { next(e); }
  });
  r.post('/abonnement/portail', async (req, res, next) => {
    try {
      if (!req.account.stripe_customer_id || !B.enabled()) return res.redirect('/app/abonnement');
      res.redirect(303, await B.portalUrl(req.account));
    } catch (e) { next(e); }
  });

  // ---------- Résiliation ----------
  const blocked = (req) => req.account.is_demo || req.account.is_admin;
  r.get('/abonnement/resilier', (req, res) => {
    const a = req.account;
    if (blocked(req) || a.cancel_requested_at) return res.redirect('/app/abonnement');
    const pending = db.prepare("SELECT COUNT(*) n FROM messages WHERE account_id=? AND status='en_attente' AND kind<>'notif'").get(a.id).n;
    const end = a.stripe_subscription_id ? 'à la fin du mois déjà payé' : `le <b>${dateFr(endOfPaid(db, a))}</b>`;
    res.send(appLayout(req, 'Résilier', `${pageHead('Résilier mon abonnement')}<div class="card" style="max-width:560px"><p>Votre abonnement s'arrêtera ${end}. D'ici là, rien ne change.</p>
<p>Après cette date :</p><ul><li>votre formulaire et votre mini-site ne seront plus en ligne&nbsp;;</li><li>les messages prévus ne partiront plus${pending ? ` (${pending} en ce moment)` : ''}&nbsp;;</li><li>vos données seront supprimées sous 30 jours.</li></ul>
<p><a href="/app/export">Télécharger mes données d'abord</a></p>
<form method="post" action="/app/abonnement/resilier"><label for="why">Qu'est-ce qui n'a pas été ? (facultatif)</label><textarea id="why" name="why" maxlength="1000"></textarea>
<div class="actions"><button class="btn danger">Confirmer la résiliation</button><a class="btn sec" href="/app/abonnement">Annuler</a></div></form></div>`, 'abonnement'));
  });
  r.post('/abonnement/resilier', async (req, res) => {
    const a = req.account;
    if (blocked(req) || a.cancel_requested_at) return res.redirect('/app/abonnement');
    let end = endOfPaid(db, a);
    if (a.stripe_subscription_id) {
      if (!B.enabled()) return go(res, 'err', 'Résiliation impossible pour le moment. Écrivez à contact@ouvrago.be : votre demande compte dès aujourd\'hui.');
      try {
        const sub = await B.client().subscriptions.update(a.stripe_subscription_id, { cancel_at_period_end: true });
        const sec = sub.cancel_at || sub.current_period_end || (sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].current_period_end);
        if (sec) end = ymdOf(sec * 1000);
      } catch (e) {
        console.error('[résiliation]', e.message);
        B.notifyAdmin(db, `⚠️ Résiliation à faire à la main : ${a.company_name}`, `${a.company_name} (${a.email}) veut résilier, mais Stripe a refusé la demande (${e.message}). Arrêtez l'abonnement dans Stripe.`);
        return go(res, 'err', "La résiliation n'a pas pu être enregistrée automatiquement. Nous sommes prévenus et nous vous confirmons la fin par e-mail.");
      }
    }
    set(a.id, U.iso(new Date()), end);
    const why = String((req.body && req.body.why) || '').trim().slice(0, 1000);
    B.notifyAdmin(db, `Résiliation demandée : ${a.company_name}`, `${a.company_name} (${a.owner_name || ''}, ${U.displayPhone(a.phone)}, ${a.email}) arrête le ${dateFr(end)}.\nRaison : ${why || 'non précisée'}\n${a.stripe_subscription_id ? "Stripe arrête l'abonnement tout seul à cette date." : 'Compte payé hors Stripe : suspendez-le après cette date.'}`);
    M.queue(db, a, `Votre abonnement ${M.APP()} s'arrête le ${dateFr(end)}`, `${M.hello(a)}\n\nVotre résiliation est bien enregistrée. Votre abonnement s'arrête le ${dateFr(end)} ; d'ici là, tout continue de marcher.\n\nAvant cette date, téléchargez vos données depuis Réglages. Elles sont ensuite supprimées sous 30 jours.\n\nVous changez d'avis ? Un bouton « Finalement, je reste » vous attend dans la page Abonnement.\n\nMerci d'avoir essayé ${M.APP()}.`, [{ label: 'Télécharger mes données', href: `${E.BASE()}/app/export` }]);
    E.processDue(db).catch(() => {});
    go(res, 'ok', `Résiliation enregistrée : votre abonnement s'arrête le ${dateFr(end)}. Un e-mail de confirmation part vers ${a.email}.`);
  });
  r.post('/abonnement/garder', async (req, res) => {
    const a = req.account;
    if (!a.cancel_requested_at) return res.redirect('/app/abonnement');
    if (a.stripe_subscription_id) {
      try { await B.client().subscriptions.update(a.stripe_subscription_id, { cancel_at_period_end: false }); } catch (e) {
        console.error('[résiliation annulée]', e.message);
        return go(res, 'err', 'Impossible de reprendre automatiquement. Appelez-nous au 0478 75 36 18, nous le faisons avec vous.');
      }
    }
    set(a.id, null, null);
    B.notifyAdmin(db, `${a.company_name} reste finalement`, `${a.company_name} (${a.email}) a annulé sa demande de résiliation.`);
    M.queue(db, a, 'Votre abonnement continue', `${M.hello(a)}\n\nVotre résiliation est annulée : votre abonnement ${M.APP()} continue normalement.\n\nMerci de votre confiance.`);
    E.processDue(db).catch(() => {});
    go(res, 'ok', 'Votre abonnement continue. Merci !');
  });
  return r;
};
module.exports.endOfPaid = endOfPaid;
