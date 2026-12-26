// Abonnements : inscription en libre-service et paiement par Stripe.
// Sans STRIPE_SECRET_KEY : les inscriptions arrivent « à valider » dans l'administration (rien n'est encaissé).
// Avec une clé de test (sk_test_…) : vrai parcours de paiement, avec de fausses cartes (4242 4242 4242 4242).
const U = require('./util');

// Décisions de Romain : tout compris à 49 €/mois (17/12/2026), ou 74,99 €/mois avec le mini-site sur le domaine de l'artisan (26/12/2026).
// Les comptes créés avec l'ancienne formule « essentiel » gardent leur prix et leur formule enregistrés (rien ne change pour eux).
const PLANS = {
  complet: {
    name: 'Complet', monthly: 49, setup: 45,
    features: ['Formulaire de devis et mini-site à votre nom (FR/NL)', 'Devis dans l\'appli ou faits ailleurs, acceptés en ligne', 'Relances automatiques des devis', "Demandes d'avis Google", 'Agenda, rendez-vous et rappels d\'entretien', 'Pack métier inclus', 'Appli sur le téléphone + notifications', 'Bilan mensuel en euros'],
  },
  domaine: {
    name: 'Complet + votre domaine', monthly: 74.99, setup: 45,
    features: ['Toute la formule Complet', 'Mini-site sur votre propre adresse, par exemple plomberie-dupont.be', 'Branchement du domaine fait avec vous', 'Domaine à votre nom, à payer au vendeur (environ 10 € par an)'],
  },
};

// Phrase de l'offre de lancement à l'inscription, affichée tant que pioneersLeft() > 0.
// Le site vitrine (site/index.html) reprend la même offre : modifier les deux ensemble.
const OFFER = {
  short: 'Pour les 5 premiers artisans : mise en place offerte (au lieu de 45 €), premier mois offert, prix garanti 12 mois.',
};

// Mentions des factures : Ouvrago est en régime de franchise TVA (aucune TVA facturée).
const INVOICE_FOOTER = () => process.env.INVOICE_FOOTER || 'Régime particulier de franchise des petites entreprises. TVA non applicable.';

/** Numéro d'entreprise belge (BCE) : renvoie « BE0123456789 » s'il est valide (contrôle modulo 97), sinon null. */
function normalizeBce(raw) {
  let d = String(raw || '').toUpperCase().replace(/^\s*BE/, '').replace(/\D/g, '');
  if (d.length === 9) d = '0' + d;
  if (!/^[01]\d{9}$/.test(d)) return null;
  return 97 - (Number(d.slice(0, 8)) % 97) === Number(d.slice(8)) ? 'BE' + d : null;
}
const displayBce = (v) => { const n = normalizeBce(v); return n ? `${n.slice(2, 6)}.${n.slice(6, 9)}.${n.slice(9)}` : String(v || ''); };

// Programme Pionniers (décisions de Romain, 17 et 25/12/2026) : mise en place et 1er mois offerts aux 5 premiers clients.
// PIONEER_PLACES change le nombre de places (0 = offre terminée).
const PIONEER = { setup: 0, trial: 30 };
/** Places restantes. Une inscription jamais payée ni validée ne prend pas de place ; un client résilié garde la sienne. */
function pioneersLeft(db) {
  const env = String(process.env.PIONEER_PLACES ?? '').trim();
  const places = env === '' ? 5 : Math.max(0, Number(env) || 0);
  const used = db.prepare("SELECT COUNT(*) n FROM accounts WHERE pioneer=1 AND (active=1 OR activated_at IS NOT NULL OR billing_status='a_valider')").get().n;
  return Math.max(0, places - used);
}
/** L'offre est notée sur le compte dès sa création : elle ne change plus ensuite pour ce client. */
const makePioneer = (db, id) => db.prepare('UPDATE accounts SET pioneer=1, setup_fee=?, trial_days=? WHERE id=?').run(PIONEER.setup, PIONEER.trial, id);

const key = () => process.env.STRIPE_SECRET_KEY || '';
const liveKey = () => /^(sk|rk)_live_/.test(key());
/** Clé réelle sans n° d'entreprise valide : paiement bloqué, on ne peut pas encaisser ni facturer avant l'inscription à la BCE. */
const blocked = () => liveKey() && !normalizeBce(process.env.INVOICE_ISSUER_BCE);
const enabled = () => (!!key() && !blocked()) || !!module.exports._stripe;
const testMode = () => key().startsWith('sk_test_') || key().startsWith('rk_test_');
let stripe = null;
function client() {
  if (module.exports._stripe) return module.exports._stripe; // tests
  if (!stripe) { const Stripe = require('stripe'); stripe = new Stripe(key()); }
  return stripe;
}
const BASE = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

/** Crée le compte artisan (inactif tant que le paiement ou la validation n'est pas fait). */
function createAccount(db, { company_name, owner_name, email, phone, password, plan, country, city, trade, siret, active = 0, billing_status = 'en_attente' }) {
  const p = PLANS[plan] || PLANS.complet;
  let slug = U.slugify(company_name), i = 1;
  while (db.prepare('SELECT 1 FROM accounts WHERE slug=?').get(slug)) slug = `${U.slugify(company_name)}-${++i}`;
  const cc = U.COUNTRIES[country] ? country : U.DEFAULT_COUNTRY();
  const pioneer = pioneersLeft(db) > 0; // compté avant d'ajouter ce compte
  const r = db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, phone, city, webhook_token, country, plan, monthly_price, setup_fee, active, billing_status, created_at, trade)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(slug, company_name, owner_name || '', email, U.hashPassword(password), U.normalizePhone(phone, cc), city || '', U.token(), cc,
    PLANS[plan] ? plan : 'complet', p.monthly, p.setup, active, billing_status, U.iso(new Date()), require('./trades').tradeKey(trade));
  if (pioneer) makePioneer(db, Number(r.lastInsertRowid));
  if (siret) db.prepare('UPDATE accounts SET siret=? WHERE id=?').run(normalizeBce(siret) ? displayBce(siret) : String(siret).trim(), Number(r.lastInsertRowid));
  return db.prepare('SELECT * FROM accounts WHERE id=?').get(Number(r.lastInsertRowid));
}

/**
 * Client Stripe de l'artisan, créé avant le paiement pour que chaque facture porte :
 * son numéro de TVA (nécessaire pour l'envoi Peppol), la mention de franchise TVA et le numéro BCE d'Ouvrago.
 */
async function ensureCustomer(db, account) {
  if (account.stripe_customer_id) return account.stripe_customer_id;
  const vat = account.country === 'BE' ? normalizeBce(account.siret) : null;
  const fields = process.env.INVOICE_ISSUER_BCE ? [{ name: "N° d'entreprise Ouvrago", value: process.env.INVOICE_ISSUER_BCE }] : [];
  const c = await client().customers.create({
    email: account.email,
    name: account.company_name,
    preferred_locales: ['fr'],
    metadata: { account_id: String(account.id) },
    ...(vat ? { tax_id_data: [{ type: 'eu_vat', value: vat }] } : {}),
    invoice_settings: { footer: INVOICE_FOOTER(), ...(fields.length ? { custom_fields: fields } : {}) },
  });
  db.prepare('UPDATE accounts SET stripe_customer_id=? WHERE id=?').run(c.id, account.id);
  return c.id;
}

/** Prix appliqués à un compte : ceux enregistrés sur le compte, sinon ceux de la formule. */
function prices(account) {
  const p = PLANS[account.plan] || PLANS.complet;
  const n = (v, d) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Math.max(0, Number(v)));
  return { monthly: n(account.monthly_price, p.monthly) || p.monthly, setup: n(account.setup_fee, p.setup) };
}

/** Jours offerts au début de l'abonnement, notés sur le compte (Pionniers, ou geste réglé dans l'administration). */
function trialDays(account) {
  const n = Number(account && account.trial_days);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 365) : 0;
}

/** Page de paiement Stripe : mise en place (une fois) + abonnement mensuel. */
async function checkoutUrl(db, account, retried = false) {
  const p = PLANS[account.plan] || PLANS.complet;
  const { monthly, setup } = prices(account);
  const trial = trialDays(account);
  const customer = await ensureCustomer(db, account);
  let s;
  try { s = await client().checkout.sessions.create({
    mode: 'subscription',
    locale: 'fr',
    customer,
    // Adresse de facturation obligatoire (mention légale sur la facture), enregistrée sur le client Stripe.
    billing_address_collection: 'required',
    customer_update: { address: 'auto', name: 'auto' },
    client_reference_id: String(account.id),
    metadata: { account_id: String(account.id) },
    // Mois offert : la carte ou le compte Bancontact est enregistré, le premier prélèvement part à la fin de l'essai.
    subscription_data: { metadata: { account_id: String(account.id) }, ...(trial ? { trial_period_days: trial } : {}) },
    // Prix du compte (modifiable dans l'administration : ex. prix spécial ou mise en place à 0 €).
    line_items: [
      { quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(monthly * 100), recurring: { interval: 'month' }, product_data: { name: `${process.env.APP_NAME || 'Ouvrago'} ${p.name} (abonnement mensuel)` } } },
      ...(setup > 0 ? [{ quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(setup * 100), product_data: { name: `${process.env.APP_NAME || 'Ouvrago'} ${p.name} : mise en place` } } }] : []),
    ],
    success_url: `${BASE()}/inscription/merci?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${BASE()}/inscription/annule?compte=${account.id}`,
  }); } catch (e) {
    // Client Stripe créé avec les clés de test puis passage aux clés réelles : on en recrée un.
    if (!retried && e && e.code === 'resource_missing' && e.param === 'customer') {
      db.prepare("UPDATE accounts SET stripe_customer_id=NULL WHERE id=?").run(account.id);
      return checkoutUrl(db, { ...account, stripe_customer_id: null }, true);
    }
    throw e;
  }
  return s.url;
}

/** Active le compte après un paiement confirmé par Stripe. Renvoie le compte ou null. */
function activateFromSession(db, session) {
  const id = Number(session.client_reference_id || (session.metadata && session.metadata.account_id));
  const a = id && db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(id);
  if (!a) return null;
  // « unpaid » : paiement encore en route (ou échoué plus tard). « no_payment_required » : mois offert.
  const paid = session.payment_status ? session.payment_status !== 'unpaid' : session.status === 'complete';
  if (!paid) return null;
  const first = a.billing_status !== 'actif';
  db.prepare(`UPDATE accounts SET active=1, billing_status='actif', cancel_requested_at=NULL, cancel_on=NULL, activated_at=COALESCE(activated_at, ?), stripe_customer_id=?, stripe_subscription_id=? WHERE id=?`)
    .run(U.iso(new Date()), String(session.customer || a.stripe_customer_id || ''), String(session.subscription || a.stripe_subscription_id || ''), a.id);
  if (first) notifyAdmin(db, `🎉 Nouveau client payé : ${a.company_name}`, `${a.company_name} (${a.email}) vient de s'abonner à la formule ${(PLANS[a.plan] || PLANS.complet).name}. Le compte est actif.`);
  if (first && !a.active) require('./accountmail').accountOpen(db, a);
  return db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id);
}

/** Événements envoyés par Stripe (paiement, impayé, résiliation). */
function handleEvent(db, event) {
  const o = event.data && event.data.object ? event.data.object : {};
  const bySub = (subId, custId) => db.prepare('SELECT * FROM accounts WHERE (stripe_subscription_id=? AND stripe_subscription_id<>\'\') OR (stripe_customer_id=? AND stripe_customer_id<>\'\')').get(String(subId || '-'), String(custId || '-'));
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      return !!activateFromSession(db, o);
    case 'checkout.session.async_payment_failed': {
      const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(Number(o.client_reference_id || 0)); if (!a) return false;
      notifyAdmin(db, `⚠ Premier paiement refusé : ${a.company_name}`, `Le premier paiement de ${a.company_name} (${a.email}) n'est pas passé. Le compte n'a pas été activé.`);
      return true;
    }
    case 'customer.subscription.trial_will_end': { // 3 jours avant la fin du mois offert
      const a = bySub(o.id, o.customer); if (!a) return false;
      const end = o.trial_end ? new Date(o.trial_end * 1000).toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'long' }) : 'dans 3 jours';
      require('./engine').notifyArtisan(db, a, null, `Votre période offerte se termine ${o.trial_end ? `le ${end}` : end}`,
        `Votre abonnement Ouvrago continue ensuite à ${U.prix(prices(a).monthly)} € par mois, prélevé automatiquement. Rien à faire si cela vous convient. Pour arrêter avant, ouvrez la page Abonnement : ${BASE()}/app/abonnement`);
      return true;
    }
    case 'invoice.payment_failed': {
      const a = bySub(o.subscription, o.customer); if (!a) return false;
      db.prepare(`UPDATE accounts SET billing_status='impaye' WHERE id=?`).run(a.id);
      notifyAdmin(db, `⚠ Paiement refusé : ${a.company_name}`, `Le prélèvement de ${a.company_name} (${a.email}) a échoué. Stripe va réessayer automatiquement ; le compte reste actif pour l'instant.`);
      return true;
    }
    case 'invoice.paid': {
      const a = bySub(o.subscription, o.customer); if (!a) return false;
      if (a.billing_status === 'impaye') db.prepare(`UPDATE accounts SET billing_status='actif', active=1 WHERE id=?`).run(a.id);
      // Enregistré dans les revenus du tableau de bord (une seule fois par facture, même si Stripe renvoie l'événement).
      if (o.amount_paid > 0) {
        const paidAt = new Date((((o.status_transitions && o.status_transitions.paid_at) || o.created || Date.now() / 1000)) * 1000);
        db.prepare(`INSERT OR IGNORE INTO payments (account_id, paid_on, amount_cents, kind, method, note, stripe_invoice_id) VALUES (?,?,?,?,?,?,?)`)
          .run(a.id, paidAt.toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' }), Math.round(o.amount_paid), 'abonnement', 'stripe',
            `Facture ${o.number || ''}${o.billing_reason === 'subscription_create' ? ' (1er mois + mise en place)' : ''}`.trim(), String(o.id || o.number || `${a.id}-${o.amount_paid}-${paidAt.getTime()}`));
      }
      // Copie de chaque facture payée dans la boîte mail de l'administrateur (libellé Gmail « Factures Ouvrago »).
      if (o.amount_paid > 0) notifyAdmin(db, `Facture Ouvrago ${o.number || ''} : ${a.company_name}`.replace(/\s+/g, ' '),
        `Facture ${o.number || ''} payée par ${a.company_name} : ${euros(o.amount_paid)}.\nPDF : ${o.invoice_pdf || o.hosted_invoice_url || '(voir Stripe)'}\nToutes les factures : ${BASE()}/admin/factures`);
      return true;
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const a = bySub(o.id, o.customer); if (!a) return false;
      if (event.type === 'customer.subscription.deleted' || ['canceled', 'unpaid', 'incomplete_expired'].includes(o.status)) {
        db.prepare(`UPDATE accounts SET active=0, billing_status='resilie' WHERE id=?`).run(a.id);
        notifyAdmin(db, `Abonnement arrêté : ${a.company_name}`, `L'abonnement de ${a.company_name} (${a.email}) est arrêté (${o.status || 'résilié'}). Le compte est suspendu.`);
      }
      return true;
    }
    default: return false;
  }
}

const euros = (cents) => `${(Number(cents || 0) / 100).toFixed(2).replace('.', ',')} €`;

/** Factures payées d'une période (dates en secondes Unix), les plus récentes d'abord. */
async function paidInvoices(fromSec, toSec) {
  const out = []; let starting_after;
  for (let i = 0; i < 20; i++) {
    const page = await client().invoices.list({ status: 'paid', limit: 100, created: { gte: fromSec, lt: toSec }, ...(starting_after ? { starting_after } : {}) });
    out.push(...page.data.filter((x) => x.amount_paid > 0));
    if (!page.has_more || !page.data.length) break;
    starting_after = page.data[page.data.length - 1].id;
  }
  return out;
}

/** Télécharge le PDF d'une facture Stripe. */
async function invoicePdf(inv) {
  if (module.exports._fetchPdf) return module.exports._fetchPdf(inv);
  const r = await fetch(inv.invoice_pdf);
  if (!r.ok) throw new Error(`PDF ${inv.number} : ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

function notifyAdmin(db, subject, text) {
  const admin = db.prepare('SELECT * FROM accounts WHERE is_admin=1 ORDER BY id LIMIT 1').get();
  if (admin) require('./engine').notifyArtisan(db, admin, null, subject, text);
}

/** Lien vers l'espace client Stripe (carte bancaire, factures, résiliation). */
async function portalUrl(account) {
  const s = await client().billingPortal.sessions.create({ customer: account.stripe_customer_id, return_url: `${BASE()}/app/abonnement` });
  return s.url;
}

module.exports = { OFFER, PLANS, PIONEER, pioneersLeft, makePioneer, prices, trialDays, blocked, enabled, testMode, createAccount, ensureCustomer, checkoutUrl, activateFromSession, handleEvent, portalUrl, notifyAdmin, client, normalizeBce, displayBce, paidInvoices, invoicePdf, euros, INVOICE_FOOTER, _stripe: null, _fetchPdf: null };
