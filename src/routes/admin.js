// Administration (vous, le prestataire) : création et suivi des comptes artisans.
const express = require('express');
const U = require('../util');
const E = require('../engine');
const { appLayout } = require('../views');
const { createSession } = require('../auth');
const B = require('../billing');
const TR = require('../trades');

module.exports = (db) => {
  const r = express.Router();
  r.get('/', (req, res) => {
    const ym = E.currentMonth(); const [f, t] = E.monthRange(ym);
    const accounts = db.prepare('SELECT * FROM accounts WHERE is_admin=0 AND COALESCE(is_demo,0)=0 ORDER BY created_at DESC').all();
    const mrr = accounts.filter((a) => a.active).reduce((s, a) => s + (a.monthly_price || 0), 0);
    const sent = db.prepare(`SELECT channel, COUNT(*) n FROM messages WHERE status IN ('envoye','simule') AND sent_at>=? AND sent_at<? AND kind<>'notif' AND account_id NOT IN (SELECT id FROM accounts WHERE is_demo<>0) GROUP BY channel`).all(U.iso(f), U.iso(t));
    const sms = sent.find((x) => x.channel === 'sms')?.n || 0, mails = sent.find((x) => x.channel === 'email')?.n || 0;
    const fails = db.prepare(`SELECT COUNT(*) n FROM messages WHERE status='echec' AND created_at>=?`).get(U.iso(U.addDays(new Date(), -7))).n;
    const rows = accounts.map((a) => {
      const st = E.stats(db, a.id, f, t);
      return `<tr><td><b>${U.esc(a.company_name)}</b> <span class="small muted">${U.esc(TR.tradeOf(a).label)}</span><div class="small muted">${U.esc(a.owner_name || '')} · ${U.esc(a.email)} · ${U.esc(U.displayPhone(a.phone))}</div></td>
<td>${a.active ? '<span class="badge st-ok">Actif</span>' : a.billing_status === 'a_valider' ? '<span class="badge st-rappel">À valider</span>' : a.billing_status === 'en_attente_paiement' ? '<span class="badge st-warn">Paiement en attente</span>' : '<span class="badge st-mut">Suspendu</span>'}${a.billing_status === 'impaye' ? ' <span class="badge st-err">Impayé</span>' : ''}<div class="small">${U.esc((B.PLANS[a.plan] || { name: a.plan }).name)} · ${a.monthly_price} €/mois${a.setup_fee ? ` + ${a.setup_fee} € de mise en place` : ' · mise en place offerte'}</div>${a.stripe_subscription_id ? '' : `<form method="post" action="/admin/comptes/${a.id}/tarif" class="small" style="display:flex;gap:4px;align-items:center;margin-top:4px"><input name="monthly_price" type="number" min="0" step="1" value="${a.monthly_price}" style="width:70px" aria-label="Prix mensuel"> €/mois + <input name="setup_fee" type="number" min="0" step="1" value="${a.setup_fee || 0}" style="width:70px" aria-label="Mise en place"> € <button class="btn sm sec">OK</button></form>`}${a.stripe_customer_id ? `<div class="small"><a href="https://dashboard.stripe.com/${B.testMode() ? 'test/' : ''}customers/${U.esc(a.stripe_customer_id)}" target="_blank" rel="noopener">Voir dans Stripe</a></div>` : ''}</td>
<td class="small">${st.demandes} demandes · ${st.devis} devis<br>${st.relances} relances · ${st.signes} signés (${U.euros(st.ca)})<br>${st.avisDemandes} avis demandés</td>
<td class="actions"><form method="post" action="/admin/comptes/${a.id}/connexion"><button class="btn sm">Ouvrir</button></form>
<form method="post" action="/admin/comptes/${a.id}/actif"><button class="btn sm ${a.billing_status === 'a_valider' ? '' : 'sec'}">${a.active ? 'Suspendre' : a.billing_status === 'a_valider' ? 'Valider' : 'Réactiver'}</button></form>
<form method="post" action="/admin/comptes/${a.id}/mot-de-passe"><button class="btn sm sec">Nouveau mot de passe</button></form></td></tr>`;
    }).join('');
    const pw = req.query.pw ? `<div class="flash">Identifiants à transmettre à l'artisan : <b>${U.esc(req.query.email)}</b> / mot de passe <b>${U.esc(req.query.pw)}</b> · connexion sur ${E.BASE()}/connexion</div>` : '';
    res.send(appLayout(req, 'Administration', `<h1>Administration</h1>${pw}
<div class="grid g4"><div class="card kpi"><div class="v">${accounts.filter((a) => a.active).length}</div><div class="l">artisans actifs</div></div><div class="card kpi"><div class="v">${U.euros(mrr)}</div><div class="l">revenu mensuel récurrent</div></div>
<div class="card kpi"><div class="v">${sms}</div><div class="l">SMS envoyés ce mois</div></div><div class="card kpi"><div class="v">${mails}</div><div class="l">e-mails envoyés ce mois</div></div></div>
${fails ? `<div class="banner" style="margin-top:12px">⚠ ${fails} envoi(s) en échec ces 7 derniers jours : ouvrez les comptes concernés, onglet Messages › Échec.</div>` : ''}
<h2>Artisans</h2>${rows ? `<table><tr><th>Artisan</th><th>Abonnement</th><th>Ce mois-ci</th><th></th></tr>${rows}</table>` : '<div class="card muted">Aucun artisan pour l\'instant.</div>'}
<h2>Ajouter un artisan</h2><div class="card" style="max-width:720px"><form method="post" action="/admin/comptes">
<div class="row"><div><label>Entreprise *</label><input name="company_name" required></div><div><label>Nom du gérant</label><input name="owner_name"></div></div>
<div class="row"><div><label>E-mail *</label><input name="email" type="email" required></div><div><label>Mobile</label><input name="phone"></div><div><label>Métier</label><select name="trade">${TR.tradeOptions()}</select></div></div>
<div class="row"><div><label>Ville</label><input name="city"></div><div><label>Pays</label><select name="country">${Object.entries(U.COUNTRIES).map(([k, c]) => `<option value="${k}" ${U.DEFAULT_COUNTRY() === k ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div><div><label>Formule</label><select name="plan">${Object.entries(B.PLANS).map(([k, p]) => `<option value="${k}" ${k === 'complet' ? 'selected' : ''}>${p.name} (${p.monthly} €/mois)</option>`).join('')}</select></div><div><label>Prix spécial (€/mois, facultatif)</label><input name="monthly_price" type="number" placeholder="prix de la formule"></div></div>
<label>Lien avis Google</label><input name="google_review_url">
<p><button class="btn">Créer le compte</button></p></form></div>`, 'admin'));
  });
  // ---------- Factures Ouvrago (celles que Stripe crée à chaque paiement) ----------
  const monthOf = (q) => (/^\d{4}-\d{2}$/.test(q || '') ? q : E.currentMonth());
  const shift = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
  const secs = (ym) => E.monthRange(ym).map((d) => Math.floor(d.getTime() / 1000));
  const fileName = (inv) => `${String(inv.number || inv.id).replace(/[^\w.-]+/g, '-')}_${U.slugify(inv.customer_name || 'client')}.pdf`;
  r.get('/factures', async (req, res, next) => {
    try {
      const ym = monthOf(req.query.mois);
      const nav = `<p><a class="btn sm sec" href="/admin/factures?mois=${shift(ym, -1)}">← Mois précédent</a> <b style="margin:0 10px">${U.esc(ym)}</b> <a class="btn sm sec" href="/admin/factures?mois=${shift(ym, 1)}">Mois suivant →</a></p>`;
      if (!B.enabled()) return res.send(appLayout(req, 'Factures', `<h1>Factures Ouvrago</h1><div class="card muted">Stripe n'est pas encore branché (STRIPE_SECRET_KEY vide). Dès qu'il l'est, chaque paiement d'un artisan crée sa facture et elle apparaît ici.</div>`, 'factures'));
      const [from, to] = secs(ym);
      const list = await B.paidInvoices(from, to);
      const total = list.reduce((s, x) => s + x.amount_paid, 0);
      const rows = list.map((x) => `<tr><td>${U.esc(x.number || x.id)}</td><td>${U.esc(new Date(((x.status_transitions && x.status_transitions.paid_at) || x.created) * 1000).toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels' }))}</td><td>${U.esc(x.customer_name || x.customer_email || '')}</td><td style="text-align:right">${B.euros(x.amount_paid)}</td><td>${x.invoice_pdf ? `<a href="${U.esc(x.invoice_pdf)}" target="_blank" rel="noopener">PDF</a>` : ''}</td></tr>`).join('');
      res.send(appLayout(req, 'Factures', `<h1>Factures Ouvrago</h1>
<p class="muted">Une facture est créée automatiquement par Stripe à chaque paiement (mise en place et abonnement), avec la mention de franchise TVA. ${B.testMode() ? '<b>Mode test : ce ne sont pas de vraies factures.</b>' : ''}</p>${nav}
<div class="grid g4"><div class="card kpi"><div class="v">${list.length}</div><div class="l">factures payées</div></div><div class="card kpi"><div class="v">${B.euros(total)}</div><div class="l">encaissé ce mois</div></div></div>
${list.length ? `<p><a class="btn" href="/admin/factures/zip?mois=${ym}">Télécharger les ${list.length} PDF (ZIP)</a> <a class="btn sec" href="/admin/factures/csv?mois=${ym}">Liste pour le comptable (CSV)</a></p>
<table><tr><th>N°</th><th>Payée le</th><th>Client</th><th style="text-align:right">Montant</th><th></th></tr>${rows}</table>` : '<div class="card muted">Aucune facture payée ce mois-ci.</div>'}`, 'factures'));
    } catch (e) { next(e); }
  });
  r.get('/factures/zip', async (req, res, next) => {
    try {
      if (!B.enabled()) return res.redirect('/admin/factures');
      const ym = monthOf(req.query.mois), [from, to] = secs(ym);
      const list = (await B.paidInvoices(from, to)).filter((x) => x.invoice_pdf);
      const files = [];
      for (const inv of list) files.push({ name: fileName(inv), data: await B.invoicePdf(inv) });
      res.set('content-type', 'application/zip').set('content-disposition', `attachment; filename="factures-ouvrago-${ym}.zip"`).send(require('../zip').zip(files));
    } catch (e) { next(e); }
  });
  r.get('/factures/csv', async (req, res, next) => {
    try {
      if (!B.enabled()) return res.redirect('/admin/factures');
      const ym = monthOf(req.query.mois), [from, to] = secs(ym);
      const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const lines = [['Numéro', 'Date de paiement', 'Client', 'E-mail', 'N° TVA client', 'Montant (€)', 'TVA', 'PDF'].map(q).join(';')];
      for (const x of await B.paidInvoices(from, to)) {
        const vat = (x.customer_tax_ids || []).map((t) => t.value).join(' ');
        lines.push([x.number || x.id, new Date(((x.status_transitions && x.status_transitions.paid_at) || x.created) * 1000).toISOString().slice(0, 10), x.customer_name || '', x.customer_email || '', vat, (x.amount_paid / 100).toFixed(2).replace('.', ','), 'Franchise (0 %)', x.invoice_pdf || ''].map(q).join(';'));
      }
      res.set('content-type', 'text/csv; charset=utf-8').set('content-disposition', `attachment; filename="factures-ouvrago-${ym}.csv"`).send('﻿' + lines.join('\r\n'));
    } catch (e) { next(e); }
  });
  r.post('/comptes', (req, res) => {
    const b = req.body;
    const email = String(b.email || '').trim().toLowerCase();
    if (db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email)) return res.redirect('/admin?err=' + encodeURIComponent('Cet e-mail existe déjà.'));
    let slug = U.slugify(b.company_name), i = 1;
    while (db.prepare('SELECT 1 FROM accounts WHERE slug=?').get(slug)) slug = `${U.slugify(b.company_name)}-${++i}`;
    const pw = U.token(6);
    const country = U.COUNTRIES[b.country] ? b.country : U.DEFAULT_COUNTRY();
    db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, phone, city, google_review_url, monthly_price, webhook_token, created_at, country, plan, setup_fee, trade) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(slug, b.company_name, b.owner_name || '', email, U.hashPassword(pw), U.normalizePhone(b.phone, country), b.city || '', b.google_review_url || '', +b.monthly_price || (B.PLANS[b.plan] || B.PLANS.complet).monthly, U.token(), U.iso(new Date()), country, B.PLANS[b.plan] ? b.plan : 'complet', (B.PLANS[b.plan] || B.PLANS.complet).setup, TR.tradeKey(b.trade));
    res.redirect(`/admin?email=${encodeURIComponent(email)}&pw=${encodeURIComponent(pw)}`);
  });
  const adminId = (req) => (req.account.is_admin ? req.account.id : req.adminId);
  r.post('/comptes/:id/connexion', (req, res) => {
    const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!a) return res.redirect('/admin');
    db.prepare('DELETE FROM sessions WHERE id=?').run(req.sessionId);
    createSession(db, res, a.id, adminId(req));
    res.redirect('/app');
  });
  r.post('/retour', (req, res) => {
    const id = adminId(req);
    db.prepare('DELETE FROM sessions WHERE id=?').run(req.sessionId);
    createSession(db, res, id, null);
    res.redirect('/admin');
  });
  r.post('/comptes/:id/actif', (req, res) => {
    db.prepare('UPDATE accounts SET active=1-active WHERE id=? AND is_admin=0').run(req.params.id);
    db.prepare(`UPDATE accounts SET billing_status='manuel' WHERE id=? AND active=1 AND billing_status='a_valider'`).run(req.params.id); res.redirect('/admin?ok=' + encodeURIComponent('Compte mis à jour.')); });
  // Prix d'un artisan avant son premier paiement (ex. mise en place offerte = 0 €). Ensuite, se gère dans Stripe.
  r.post('/comptes/:id/tarif', (req, res) => {
    const n = (v) => Math.min(100000, Math.max(0, Math.round(Number(v) || 0)));
    const monthly = n(req.body.monthly_price);
    if (!monthly) return res.redirect('/admin?err=' + encodeURIComponent('Le prix mensuel doit être supérieur à 0 €.'));
    db.prepare(`UPDATE accounts SET monthly_price=?, setup_fee=? WHERE id=? AND is_admin=0 AND COALESCE(stripe_subscription_id,'')=''`).run(monthly, n(req.body.setup_fee), req.params.id);
    res.redirect('/admin?ok=' + encodeURIComponent('Prix enregistrés : ils seront appliqués au paiement en ligne.'));
  });
  r.post('/comptes/:id/mot-de-passe', (req, res) => {
    const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!a) return res.redirect('/admin');
    const pw = U.token(6);
    db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(U.hashPassword(pw), a.id);
    db.prepare('DELETE FROM sessions WHERE account_id=? AND admin_id IS NULL').run(a.id);
    res.redirect(`/admin?email=${encodeURIComponent(a.email)}&pw=${encodeURIComponent(pw)}`);
  });
  return r;
};
