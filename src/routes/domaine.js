// Page « Mon nom de domaine » de l'artisan : ce que comprend la formule, où en est son domaine, et sa demande.
const express = require('express');
const U = require('../util');
const B = require('../billing');
const D = require('../domaine');
const { appLayout, pageHead } = require('../views');

module.exports = (db) => {
  const r = express.Router();
  const show = (req, error = '', typed = '') => {
    const a = req.account, p = B.PLANS[D.PLAN], has = D.included(a), wish = a.domain || a.domain_wish || '';
    const state = D.live(a) ? `<p><span class="badge st-ok">En ligne</span> Votre mini-site est sur <a href="https://${U.esc(a.domain)}" target="_blank" rel="noopener">${U.esc(a.domain)}</a>.</p>`
      : wish ? `<p><span class="badge st-warn">En préparation</span> <b>${U.esc(wish)}</b>. Romain vous contacte pour le brancher avec vous. En attendant, votre mini-site reste à son adresse actuelle.</p>` : '';
    const form = a.is_demo ? '<p class="small muted">Démo : aucune demande n\'est envoyée.</p>' : D.live(a) ? '' : `<form method="post" action="/app/domaine"><label for="domain">${wish ? 'Changer de nom' : 'Le nom que vous avez, ou que vous aimeriez'}</label><input id="domain" name="domain" required maxlength="200" value="${U.esc(typed)}" placeholder="plomberie-dupont.be" autocapitalize="none" autocomplete="off" inputmode="url">
<p><button class="btn">${has ? 'Envoyer' : 'Demander cette formule'}</button></p>${has ? '' : '<p class="small muted">Rien ne change tout de suite : Romain vous appelle, et votre prix ne change qu\'avec votre accord.</p>'}</form>`;
    return appLayout(req, 'Mon nom de domaine', `${pageHead('Votre mini-site à votre adresse', 'Par exemple plomberie-dupont.be, sur votre camionnette et vos cartes de visite.')}<div class="card" style="max-width:560px">
${error ? `<div class="flash err" role="alert">${U.esc(error)}</div>` : ''}${has ? '' : `<p><b>${U.prix(p.monthly)} € par mois</b> au lieu de ${U.prix(B.prices(a).monthly)} €, sans engagement. Tout votre abonnement actuel, plus votre propre adresse.</p>`}${state}
<ul><li>Un nom en .be est compris : Ouvrago l'achète et paie son renouvellement tant que vous gardez cette formule.</li><li>Il est enregistré à votre nom. Si vous arrêtez, vous le gardez et vous payez la suite au vendeur, environ 10 € par an.</li><li>Vous avez déjà un domaine ? On le branche, et il reste chez votre vendeur actuel.</li><li>Nous faisons le branchement avec vous. Vos adresses e-mail ne changent pas.</li></ul>${form}</div>`, 'integration');
  };
  r.get('/domaine', (req, res) => res.send(show(req)));
  r.post('/domaine', (req, res) => {
    const a = req.account; if (a.is_demo || a.is_admin || D.live(a)) return res.redirect('/app/domaine');
    const raw = String((req.body && req.body.domain) || ''), d = D.normalize(raw);
    if (!d) return res.status(400).send(show(req, "Ce nom n'est pas valable. Écrivez par exemple : plomberie-dupont.be", raw.slice(0, 200)));
    if (d !== a.domain_wish) {
      db.prepare('UPDATE accounts SET domain_wish=? WHERE id=?').run(d, a.id);
      B.notifyAdmin(db, `Nom de domaine demandé : ${a.company_name}`, `${a.company_name} (${a.owner_name || ''}, ${U.displayPhone(a.phone)}, ${a.email}) veut son mini-site sur ${d}.\nFormule actuelle : ${(B.PLANS[a.plan] || B.PLANS.complet).name}, ${U.prix(a.monthly_price)} € par mois.\nSa fiche : ${(process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '')}/admin/comptes/${a.id}#domaine`);
    }
    res.redirect(`/app/domaine?ok=${encodeURIComponent('Demande envoyée. Romain vous contacte.')}`);
  });
  return r;
};
