// Réglages, découpés en 4 petites pages : Mon entreprise, Mon mini-site, Mes messages, Textes et options.
// Chaque page n'enregistre que ses propres champs. En cas d'erreur, la page revient avec tout ce qui a été tapé.
const express = require('express');
const U = require('../util');
const E = require('../engine');
const QV = require('../quoteversions');
const V = require('../visits');
const TR = require('../trades');
const CH = require('./chauffage');
const IM = require('../images');
const { appLayout, pageHead } = require('../views');
const { DEFAULT_SETTINGS, KINDS, reviewTextIssue } = require('../defaults');

const PAGES = [
  ['', 'Mon entreprise', 'Vos coordonnées, votre métier et votre mot de passe.'],
  ['/site', 'Mon mini-site', 'Ce que vos clients voient : adresse du site, présentation, formulaire et créneaux de visite.'],
  ['/messages', 'Mes messages', 'Ce qui part tout seul vers vos clients, et les alertes que vous recevez.'],
  ['/textes', 'Textes et options', 'Pour aller plus loin : changer les textes envoyés. Tout marche déjà sans y toucher.'],
];
const DAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
const back = (res, url, ok) => res.redirect(`${url}?ok=${encodeURIComponent(ok)}`);
const phoneIssue = (v, c) => (U.phoneIssue ? U.phoneIssue(v, c) : v && !U.normalizePhone(v, c) ? 'Ce numéro de téléphone semble incomplet ou incorrect.' : '');
/** Lien collé sans « https:// » : on l'ajoute, plutôt que de refuser. */
const asUrl = (v) => { const t = String(v || '').trim(); return /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(t) ? `https://${t}` : t; };
const isUrl = (v) => /^https:\/\/[^\s<>"']+\.[^\s<>"']+$/i.test(v);

// Noms des textes, tels que l'artisan les lit.
const TEXT_LABEL = {
  accord: 'Devis accepté : confirmation au client', acompte: "Demande d'acompte", retractation: 'Accusé de rétractation',
  relance_1: '1re relance du devis', relance_2: '2e relance du devis', relance_3: '3e et dernière relance', devis: 'Envoi du devis', confirmation: 'Demande bien reçue',
  avis: "Demande d'avis Google", avis_relance: "Rappel de la demande d'avis", visite: 'Visite confirmée', visite_attente: 'Visite demandée, à confirmer par vous', visite_refusee: 'Vous n\'êtes pas libre pour la visite', rappel_visite: 'Rappel la veille de la visite',
  intervention: 'Date du chantier confirmée', rappel_intervention: 'Rappel la veille du chantier', attestation: "Attestation d'entretien",
  entretien: "Rappel d'entretien (chaudière, boiler, clim…)", suivi: 'Nouvelles après un autre chantier', appel: 'Après un appel manqué',
};
/** Textes regroupés par moment : { relance_1: ['relance_1_sms', 'relance_1_email_subject', …] } */
function textGroups(templates) {
  const g = {};
  for (const k of Object.keys(templates)) if (k !== 'appel_vocal') (g[k.replace(/_(sms|whatsapp|email|email_subject)$/, '')] ||= []).push(k);
  return g;
}
const fieldLabel = (k) => (k.endsWith('_sms') ? 'SMS' : k.endsWith('_whatsapp') ? 'WhatsApp' : k.endsWith('_subject') ? "Objet de l'e-mail" : 'E-mail');
const WORDS = [['{prenom}', 'le prénom du client'], ['{travaux}', 'son projet'], ['{montant}', 'le montant du devis'], ['{ref}', 'le n° du devis'], ['{lien}', 'le lien vers son devis'], ['{lien_rdv}', 'le lien pour prendre rendez-vous'], ['{lien_avis}', 'le lien vers votre page Google'], ['{artisan}', 'votre prénom'], ['{entreprise}', 'votre entreprise'], ['{tel}', 'votre téléphone']];

module.exports = (db) => {
  const r = express.Router();

  // values : ce qui vient d'être tapé (après une erreur). Sinon, ce qui est enregistré.
  function page(req, idx, body, { error = '' } = {}) {
    const [path, title, sub] = PAGES[idx];
    if (error) req.query = { err: error };
    return appLayout(req, `Réglages · ${title}`, `${pageHead('Réglages', sub)}
<nav class="tabs" aria-label="Pages des réglages">${PAGES.map(([p, l], i) => `<a href="/app/reglages${p}"${i === idx ? ' class="on" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>${body(path)}`, 'reglages');
  }
  const save = '<p class="savebar"><button class="btn">Enregistrer</button></p>';
  const chk = (name, on, label) => `<label class="chk"><input type="checkbox" name="${name}" value="1" ${on ? 'checked' : ''}> <span>${label}</span></label>`;
  const val = (a, b) => (k) => U.esc((b && b[k] !== undefined ? b[k] : a[k]) || '');
  const update = (id, fields) => { const ks = Object.keys(fields); db.prepare(`UPDATE accounts SET ${ks.map((k) => `${k}=?`).join(', ')} WHERE id=?`).run(...ks.map((k) => fields[k]), id); };
  const n = (x, d) => (Number.isFinite(+x) && x !== '' && x !== undefined ? +x : d);
  // Les textes restés d'origine ne sont pas enregistrés : ils profitent des améliorations d'Ouvrago.
  const changed = (texts, defaults) => Object.fromEntries(Object.entries(texts).filter(([k, v]) => v !== defaults[k]));
  const saveSettings = (a, s) => {
    const { country, ...window } = s.window;
    update(a.id, { settings: JSON.stringify({ ...s, window, templates: changed(s.templates, DEFAULT_SETTINGS.templates), templates_nl: changed(s.templates_nl, DEFAULT_SETTINGS.templates_nl) }) });
  };
  const listOf = (v) => String(v || '').split('\n').map((x) => x.trim()).filter(Boolean);

  // ---------- 1. Mon entreprise ----------
  function company(req, b, error) {
    const a = req.account, v = val(a, b);
    const extra = b ? [].concat(b.trades_extra || []) : TR.extraKeys(a);
    return page(req, 0, () => `<form method="post" action="/app/reglages">
<div class="card" style="max-width:760px"><h3>Vos coordonnées</h3>
<div class="row"><div><label for="company_name">Nom de l'entreprise</label><input id="company_name" name="company_name" value="${v('company_name')}" required></div><div><label for="owner_name">Votre nom (signature des messages)</label><input id="owner_name" name="owner_name" value="${v('owner_name')}" autocomplete="name"></div></div>
<div class="row"><div><label for="phone">Votre mobile</label><input id="phone" name="phone" type="tel" value="${b ? v('phone') : U.esc(U.displayPhone(a.phone))}" placeholder="${U.C(a).mobileExample}"></div><div><label for="email">E-mail (connexion et alertes)</label><input id="email" name="email" type="email" value="${v('email')}" required></div></div>
<div class="row"><div><label for="address">Adresse de l'entreprise</label><input id="address" name="address" value="${v('address')}" placeholder="Rue, n°, code postal, commune"></div><div><label for="siret">${U.C(a).bizLabel}</label><input id="siret" name="siret" value="${v('siret')}"></div></div>
<p class="small muted">L'adresse et le numéro d'entreprise sont imprimés sur vos devis et en bas de votre mini-site. TVA, acompte et IBAN : <a href="/app/reglages/devis">réglages de mes devis</a>.</p></div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>Votre métier</h3>
<label for="trade">Métier principal</label><select id="trade" name="trade">${TR.tradeOptions(b ? b.trade : a.trade)}</select>
<details ${extra.length ? 'open' : ''} style="margin:8px 0"><summary class="small">Vous faites aussi d'autres métiers ? (jusqu'à ${TR.MAX_EXTRA})</summary><input type="hidden" name="trades_extra_sent" value="1">
<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:4px;margin-top:6px">${Object.entries(TR.TRADES).sort((x, y) => x[1].label.localeCompare(y[1].label, 'fr')).map(([k, t]) => `<label class="chk small" style="margin:0"><input type="checkbox" name="trades_extra" value="${k}" ${extra.includes(k) ? 'checked' : ''}> ${U.esc(t.label)}</label>`).join('')}</div></details>
<p class="small muted">Le métier choisit les travaux proposés dans votre formulaire et les textes de votre mini-site.</p>
${CH.enabled(a) ? `<label for="agrement">N° d'agrément technicien (imprimé sur les attestations d'entretien)</label><input id="agrement" name="agrement" value="${v('agrement')}">` : ''}</div>
<div class="card" style="max-width:760px;margin-top:14px" id="avis"><h3>Vos avis Google</h3>
<label for="google_review_url">Lien pour laisser un avis</label><input id="google_review_url" name="google_review_url" value="${v('google_review_url')}" placeholder="https://g.page/r/…/review" inputmode="url">
<p class="small muted">Pour le trouver : cherchez le nom de votre entreprise sur Google (connecté à votre compte), touchez « Demander des avis », puis copiez le lien.${a.google_review_url ? ` <a href="${U.esc(a.google_review_url)}" target="_blank" rel="noopener">Tester mon lien</a>` : ''}</p></div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>Vos factures</h3><label for="billing_email">Envoyer chaque devis accepté à (facultatif)</label><input id="billing_email" name="billing_email" type="email" value="${v('billing_email')}" placeholder="L'e-mail de votre comptable ou de votre logiciel de facturation">
<p class="small muted">Dès qu'un client accepte, Ouvrago envoie ses coordonnées, le détail des travaux et la TVA. Il ne reste qu'à faire la facture.</p></div>
${save}</form>
<div class="grid g2" style="max-width:760px;margin-top:14px"><div class="card"><h3>Mot de passe</h3><form method="post" action="/app/mot-de-passe"><label for="pw0">Mot de passe actuel</label><input id="pw0" type="password" name="current" required autocomplete="current-password"><label for="pw1">Nouveau mot de passe (10 caractères minimum)</label><input id="pw1" type="password" name="password" minlength="10" required autocomplete="new-password"><p class="small muted">Vos autres appareils seront déconnectés.</p><p><button class="btn sec">Changer</button></p></form></div>
<div class="card"><h3>Vos données</h3><p class="small">Clients, projets, devis et historique : tout est à vous. Téléchargez une copie quand vous voulez.</p><p><a class="btn sec" href="/app/export">Télécharger mes données</a></p><p class="small"><a href="/app/abonnement">Mon abonnement</a></p></div></div>`, { error });
  }
  r.get('/reglages', (req, res) => res.send(company(req)));
  r.post('/reglages', (req, res) => {
    const a = req.account, b = req.body || {};
    const fail = (e) => res.status(400).send(company(req, b, e));
    const email = String(b.email || a.email).trim().toLowerCase(), url = asUrl(b.google_review_url ?? a.google_review_url), country = U.countryOf(a);
    if (!String(b.company_name || '').trim()) return fail("Indiquez le nom de l'entreprise.");
    const pi = b.phone !== undefined && phoneIssue(b.phone, country);
    if (pi) return fail(pi);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("L'adresse e-mail semble incorrecte.");
    if (require('../auth').emailTaken(db, email, a.id)) return fail('Cet e-mail est déjà utilisé par un autre compte.');
    if (url && !isUrl(url)) return fail("Le lien d'avis Google doit commencer par https:// (copiez-le depuis « Demander des avis » sur Google).");
    const bill = String(b.billing_email ?? (a.billing_email || '')).trim().toLowerCase().slice(0, 150);
    if (bill && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(bill)) return fail("L'e-mail pour les factures semble incorrect.");
    const trade = TR.tradeKey(b.trade || a.trade);
    const txt = (k, max = 200) => (b[k] !== undefined ? String(b[k]).trim().slice(0, max) : a[k] || '');
    update(a.id, { company_name: txt('company_name'), owner_name: txt('owner_name'), phone: b.phone !== undefined ? U.normalizePhone(b.phone, country) : a.phone, email, address: txt('address'), siret: txt('siret', 40),
      google_review_url: url, billing_email: bill || null, trade, agrement: txt('agrement', 40) || null, ...(b.trades_extra_sent ? { trades_extra: TR.cleanExtra(b.trades_extra, trade) } : {}) });
    back(res, '/app/reglages', 'Réglages enregistrés.');
  });

  // ---------- 2. Mon mini-site ----------
  /** Logo et photos de chantiers : envoyés dès qu'ils sont choisis, à part du reste de la page. */
  function pictures(a) {
    const all = IM.ofSite(db, a.id), logo = all.find((x) => x.kind === 'logo'), works = all.filter((x) => x.kind === 'photo');
    const pic = (x, alt) => `<div class="pic"><img loading="lazy" src="/app/reglages/images/${x.id}" alt="${alt}"><form method="post" action="/app/reglages/images/${x.id}/supprimer"><button class="btn sm sec" aria-label="Supprimer : ${alt}">Supprimer</button></form></div>`;
    const add = (kind, label, n, extra) => `<form method="post" enctype="multipart/form-data" action="/app/reglages/images/${kind}"><label for="up-${kind}">${label}</label><input id="up-${kind}" type="file" name="photos" accept="image/jpeg,image/png,image/webp" ${n > 1 ? 'multiple' : ''} data-photos="${n}" data-auto="1" data-wait="Envoi en cours…" data-over="${IM.SITE_MAX} photos au maximum." data-remove="Retirer" ${extra}><p id="up-${kind}-info" class="small muted" role="status"></p><noscript><button class="btn sm">Envoyer</button></noscript></form>`;
    return `<div class="card" style="max-width:760px;margin-top:14px" id="photos"><h3>Votre logo</h3>${logo ? pic(logo, 'votre logo') : '<p class="small muted">Il s\'affiche en haut de votre mini-site et de votre formulaire.</p>'}
${a.is_demo ? '' : add('logo', logo ? 'Changer le logo' : 'Choisir un logo', 1, 'data-side="600" data-png="1"')}</div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>Photos de vos chantiers <span class="small muted">${works.length} sur ${IM.SITE_MAX}</span></h3><p class="small muted">Des avant/après, une salle de bain finie... Demandez l'accord du client, et évitez les visages et les plaques de voiture.</p>
${works.length ? `<div class="pics">${works.map((x, i) => pic(x, `photo ${i + 1}`)).join('')}</div>` : ''}${a.is_demo || works.length >= IM.SITE_MAX ? '' : add('photo', 'Ajouter des photos', IM.SITE_MAX - works.length, 'data-side="1600"')}</div><script src="/client.js?v=1" defer></script>`;
  }
  r.get('/reglages/images/:id', (req, res) => { const x = IM.siteImage(db, req.account.id, req.params.id); if (!x) return res.redirect('/app/reglages/site'); IM.send(res, x); });
  r.post('/reglages/images/:id/supprimer', (req, res) => { IM.removeSite(db, req.account.id, req.params.id); res.redirect('/app/reglages/site?ok=Image%20supprim%C3%A9e.#photos'); });
  r.post('/reglages/images/:kind', IM.multipart, async (req, res, next) => {
    try {
      const kind = req.params.kind; if (!['logo', 'photo'].includes(kind) || req.account.is_demo) return res.redirect('/app/reglages/site');
      const { files } = await IM.parseForm(req), out = IM.addSite(db, req.account.id, kind, files);
      const msg = out.error ? `err=${encodeURIComponent(out.error)}` : out.added ? `ok=${encodeURIComponent(kind === 'logo' ? 'Logo enregistré.' : `${out.added} photo${out.added > 1 ? 's' : ''} ajoutée${out.added > 1 ? 's' : ''}.`)}` : `err=${encodeURIComponent('Choisissez une image.')}`;
      res.redirect(`/app/reglages/site?${msg}#photos`);
    } catch (e) { next(e); }
  });
  function site(req, b, error) {
    const a = req.account, s = E.settingsOf(a), v = val(a, b), vis = s.visites;
    const vv = (k, d) => U.esc(b && b[k] !== undefined ? b[k] : d);
    const day = (d) => (b ? !!b[`vis_day_${d}`] : vis.days.includes(d));
    return page(req, 1, () => `<form method="post" action="/app/reglages/site">
<div class="card" style="max-width:760px"><h3>Votre page</h3>
<label for="slug">Adresse de votre mini-site</label><div class="row" style="align-items:center;gap:6px"><span class="small muted" style="flex:0 0 auto">${U.esc(E.BASE().replace(/^https?:\/\//, ''))}/s/</span><div><input id="slug" name="slug" value="${v('slug')}" maxlength="40" data-slugcheck autocomplete="off" autocapitalize="none" ${a.is_demo ? 'disabled' : ''}></div></div>
<p class="small muted" id="slug-msg">Lettres, chiffres et tirets. <a href="/s/${U.esc(a.slug)}" target="_blank" rel="noopener">Voir mon mini-site</a>. Si vous la changez, l'ancienne adresse ne marchera plus : pensez à la <a href="/app/mini-site-google">remplacer sur Google</a>.</p>
<div class="row"><div><label for="city">Commune principale</label><input id="city" name="city" value="${v('city')}"></div><div><label for="zone">Où travaillez-vous ?</label><input id="zone" name="zone" value="${v('zone')}" placeholder="Bruxelles et les 19 communes"></div><div style="flex:0 0 90px"><label for="primary_color">Couleur</label><input id="primary_color" name="primary_color" type="color" value="${v('primary_color') || '#2b54d4'}"></div></div>
<label for="about">Présentation</label><textarea id="about" name="about" placeholder="Ex. Plombier à Jette depuis 12 ans, je m'occupe de vos fuites, boilers et salles de bain.">${v('about')}</textarea>
<label for="services">Vos prestations (une par ligne)</label><textarea id="services" name="services" placeholder="${U.esc(TR.servicesOf({ ...a, services: '' }))}">${v('services')}</textarea>
<p class="small muted">Laissez vide pour garder la liste de votre métier, en gris.</p>
<label for="reviews_url">Lien vers vos avis Google</label><input id="reviews_url" name="reviews_url" value="${v('reviews_url')}" placeholder="https://maps.app.goo.gl/…" inputmode="url">
<p class="small muted">Sur Google Maps, ouvrez votre entreprise, touchez « Partager », puis « Copier le lien ».</p>
<details ${v('about_nl') || v('services_nl') ? 'open' : ''}><summary class="small">Votre page en néerlandais (facultatif)</summary><p class="small muted">Sans texte ici, vos clients néerlandophones lisent une présentation standard de votre métier.</p>
<label for="about_nl">Présentation en néerlandais</label><textarea id="about_nl" name="about_nl">${v('about_nl')}</textarea>
<label for="services_nl">Prestations en néerlandais (une par ligne)</label><textarea id="services_nl" name="services_nl" placeholder="${U.esc(TR.servicesOf({ ...a, services_nl: '' }, 'nl'))}">${v('services_nl')}</textarea></details></div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>Votre formulaire de devis</h3>
<label for="work_types">Projets proposés au client (un par ligne)</label><textarea id="work_types" name="work_types" rows="4" placeholder="${U.esc(TR.allTrades(a).flatMap((t) => t.work).map(([w]) => w).join('\n'))}">${vv('work_types', s.work_types || '')}</textarea>
<p class="small muted">Laissez vide pour garder ceux de votre métier, en gris.</p></div>
<div class="card" style="max-width:760px;margin-top:14px" id="visites"><h3>Visites chez le client</h3>
${chk('vis_enabled', b ? b.vis_enabled : vis.enabled, '<b>Le client choisit un créneau de visite</b> dans le formulaire')}
${chk('vis_confirm', b ? b.vis_confirm : vis.confirm, "<b>Je confirme chaque visite moi-même</b> avant que le client soit prévenu qu'elle est fixée")}
${chk('vis_jobs', b ? b.vis_jobs : vis.block_jobs, '<b>Pas de visite les jours de chantier</b> notés dans mon agenda')}
<label>Jours de visite</label><div class="days">${DAYS.map((d) => chk(`vis_day_${d}`, day(d), V.DAY_LABELS[d])).join('')}</div>
<div class="row"><div><label for="vis_slots">Heures proposées</label><input id="vis_slots" name="vis_slots" value="${vv('vis_slots', vis.slots)}" placeholder="8h-10h, 10h-12h, 13h-15h, 15h-17h"></div><div style="flex:0 0 160px"><label for="vis_per">Visites par créneau</label><input id="vis_per" name="vis_per" type="number" min="1" max="5" value="${vv('vis_per', vis.per_slot)}"></div></div>
<div class="row"><div><label for="vis_min">Prévenu au moins (heures avant)</label><input id="vis_min" name="vis_min" type="number" min="0" max="168" value="${vv('vis_min', vis.min_hours)}"></div><div><label for="vis_horizon">Réservable jusqu'à (jours à l'avance)</label><input id="vis_horizon" name="vis_horizon" type="number" min="1" max="60" value="${vv('vis_horizon', vis.horizon_days)}"></div></div>
<div class="row"><div><label for="vis_cf">Congés : du</label><input id="vis_cf" name="vis_cf" type="date" value="${vv('vis_cf', vis.closed_from)}"></div><div><label for="vis_ct">au</label><input id="vis_ct" name="vis_ct" type="date" value="${vv('vis_ct', vis.closed_to)}"></div></div>
<details><summary class="small">Vous utilisez déjà un agenda en ligne (Calendly…) ?</summary><label for="booking_url">Lien de votre agenda</label><input id="booking_url" name="booking_url" value="${v('booking_url')}" placeholder="https://…" inputmode="url"><p class="small muted">Le client prendra rendez-vous là-bas au lieu de la page d'Ouvrago.</p></details></div>
${save}</form>${pictures(a)}`, { error });
  }
  r.get('/reglages/site', (req, res) => res.send(site(req)));
  r.post('/reglages/site', (req, res) => {
    const a = req.account, b = req.body || {}, s = E.settingsOf(a);
    const fail = (e) => res.status(400).send(site(req, b, e));
    let slug = a.slug;
    if (b.slug !== undefined && !a.is_demo && String(b.slug).trim() !== a.slug) {
      const c = slugCheck(b.slug, a.id);
      if (!c.ok) return fail(c.msg);
      slug = c.slug;
    }
    const booking = asUrl(b.booking_url);
    if (booking && !isUrl(booking)) return fail('Le lien de votre agenda en ligne doit commencer par https://');
    const reviews = b.reviews_url === undefined ? a.reviews_url || '' : asUrl(b.reviews_url);
    if (reviews && !isUrl(reviews)) return fail('Le lien vers vos avis Google doit commencer par https://');
    const slots = V.parseSlots(b.vis_slots);
    if (String(b.vis_slots || '').trim() && !slots.length) return fail('Heures de visite illisibles. Écrivez par exemple : 8h-10h, 13h-15h.');
    const ymd = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(x || '') ? x : '');
    if (ymd(b.vis_cf) && ymd(b.vis_ct) && b.vis_cf > b.vis_ct) return fail('Congés : la date de fin est avant la date de début.');
    // Un seul jour de congé : on le comprend, même sans date de fin.
    const cf = ymd(b.vis_cf) || ymd(b.vis_ct), ct = ymd(b.vis_ct) || ymd(b.vis_cf);
    s.visites = { ...s.visites, enabled: !!b.vis_enabled, confirm: !!b.vis_confirm, block_jobs: !!b.vis_jobs, days: DAYS.filter((d) => b[`vis_day_${d}`]), slots: slots.length ? V.slotsText(slots) : s.visites.slots,
      per_slot: Math.min(5, Math.max(1, n(b.vis_per, 1))), min_hours: Math.min(168, Math.max(0, n(b.vis_min, 18))), horizon_days: Math.min(60, Math.max(1, n(b.vis_horizon, 14))), closed_from: cf, closed_to: ct };
    if (b.work_types !== undefined) s.work_types = listOf(b.work_types).slice(0, 30).map((x) => x.slice(0, 80)).join('\n');
    const txt = (k, max) => (b[k] !== undefined ? String(b[k]).trim().slice(0, max) : a[k] || '');
    update(a.id, { slug, city: txt('city', 100), zone: txt('zone', 200), about: txt('about', 3000), services: txt('services', 3000), reviews_url: reviews, about_nl: txt('about_nl', 3000), services_nl: txt('services_nl', 3000), booking_url: booking, primary_color: /^#[0-9a-f]{6}$/i.test(b.primary_color || '') ? b.primary_color : a.primary_color });
    saveSettings(a, s);
    if (slug !== a.slug) E.logEvent(db, a.id, null, 'reglages', `Adresse du mini-site : ${a.slug} → ${slug}`);
    back(res, '/app/reglages/site', slug !== a.slug ? `Réglages enregistrés. Votre mini-site est maintenant à l'adresse ${E.siteUrl({ ...a, slug })}. Mettez aussi le nouveau lien sur votre fiche Google.` : 'Réglages enregistrés.');
  });
  // Adresse du mini-site : libre ou déjà prise ? (vérifiée pendant la saisie)
  const RESERVED = new Set(['admin', 'app', 'demo', 'api', 'www', 'ouvrago', 'inscription', 'connexion', 'aide', 'support', 'contact', 'test']);
  function slugCheck(raw, accountId) {
    const slug = U.slugify(raw);
    if (slug.length < 3 || slug === 'artisan') return { ok: false, slug, msg: 'Adresse trop courte : 3 caractères minimum.' };
    if (RESERVED.has(slug)) return { ok: false, slug, msg: `« ${slug} » est réservé, choisissez-en une autre.` };
    if (db.prepare('SELECT 1 FROM accounts WHERE slug=? AND id<>?').get(slug, accountId)) return { ok: false, slug, msg: `« ${slug} » est déjà prise. Essayez par exemple ${slug}-bruxelles.` };
    return { ok: true, slug, msg: `« ${slug} » est disponible.` };
  }
  r.get('/adresse-dispo', (req, res) => { const c = slugCheck(req.query.v, req.account.id); res.json(c.slug === req.account.slug ? { ok: true, slug: c.slug, msg: "C'est votre adresse actuelle." } : c); });

  // ---------- 3. Mes messages ----------
  r.get('/reglages/messages', (req, res) => {
    const a = req.account, s = E.settingsOf(a);
    const num = (name, label, value, min, max) => `<div><label for="${name}">${label}</label><input id="${name}" name="${name}" type="number" min="${min}" max="${max}" value="${value}"></div>`;
    const by = (p, x) => `<div class="days">${chk(`${p}_email`, x.email, 'par e-mail')}${chk(`${p}_sms`, x.sms, 'par SMS')}</div>`;
    const block = (title, inner) => `<div class="card" style="max-width:760px;margin-top:14px"><h3>${title}</h3>${inner}</div>`;
    res.send(page(req, 2, () => `<form method="post" action="/app/reglages/messages">
${block('Vos devis sans réponse', `${chk('rel_enabled', s.relances.enabled, '<b>Relancer les clients à ma place</b>')}
<div class="row">${num('rel_d1', '1re relance après (jours)', s.relances.days[0] ?? 2, 1, 90)}${num('rel_d2', '2e relance', s.relances.days[1] ?? 7, 1, 90)}${num('rel_d3', '3e relance', s.relances.days[2] ?? 14, 1, 90)}</div>${by('rel', s.relances)}
${chk('rel_appel', s.relances.appel !== false, "<b>Me dire quand appeler</b> un client qui n'a pas répondu")}
<div class="row">${num('rel_appel_j', 'Me proposer l\'appel après (jours)', s.relances.appel_jours || 4, 1, 30)}<div></div></div>`)}
${block('Avis Google', `${chk('avis_enabled', s.avis.enabled, '<b>Demander un avis</b> après chaque « Chantier terminé »')}
<div class="row">${num('avis_delay', 'Envoyer après (heures)', s.avis.delay_hours, 0, 720)}${num('avis_rem', 'Rappeler après (jours, 0 = jamais)', s.avis.reminder_days, 0, 60)}</div>${by('avis', s.avis)}
<p class="small muted"><b>Conforme aux règles de Google :</b> la même demande part à tous vos clients, sans tri ni cadeau. Une seule par client et par an. <a href="/app/avis-anciens-clients">Demander un avis à vos anciens clients</a>.${a.google_review_url ? ' <button class="btn sm sec" type="submit" form="avis-test">M\'envoyer un exemple</button>' : ' <a href="/app/reglages#avis">Ajoutez d\'abord votre lien Google</a>.'}</p>`)}
${block("Rappels d'entretien", `${chk('ent_enabled', s.entretien.enabled, '<b>Recontacter le client</b> après « Chantier terminé », puis chaque année')}
<div class="row">${num('ent_months', 'Après (mois)', s.entretien.months, 1, 60)}<div><label for="ent_scope">Pour quels chantiers ?</label><select id="ent_scope" name="ent_scope"><option value="installations" ${s.entretien.scope !== 'tous' ? 'selected' : ''}>Seulement ce qui s'entretient (chaudière, boiler, clim, ramonage…)</option><option value="tous" ${s.entretien.scope === 'tous' ? 'selected' : ''}>Tous mes chantiers</option></select></div></div>${by('ent', s.entretien)}`)}
${block('Réponses immédiates', `${chk('conf_enabled', s.confirmation.enabled, '<b>Confirmer au client</b> que sa demande est bien reçue')}
${chk('appel_enabled', s.appel.enabled, '<b>Répondre par SMS</b> à un appel manqué')}`)}
${block('Alertes pour vous', `<div class="days">${chk('notif_email', s.notif.email, 'par e-mail')}${chk('notif_sms', s.notif.sms, 'par SMS')}</div>${chk('rapport', s.rapport.enabled, 'Recevoir mon bilan chaque mois par e-mail')}<p class="small"><a href="/app/appli">Recevoir aussi les alertes sur mon téléphone</a></p>`)}
${block("Heures d'envoi à vos clients", `<div class="row">${num('win_start', 'À partir de (h)', s.window.start, 8, 20)}${num('win_end', "Jusqu'à (h)", s.window.end, 9, 20)}</div><p class="small muted">Jamais le dimanche ni les jours fériés.</p>`)}
${save}</form><form id="avis-test" method="post" action="/app/reglages/avis-test"></form>`));
  });
  r.post('/reglages/messages', (req, res) => {
    const a = req.account, b = req.body || {}, s = E.settingsOf(a);
    const lim = (x, d, min, max) => Math.min(max, Math.max(min, Math.round(n(x, d))));
    s.relances = { ...s.relances, enabled: !!b.rel_enabled, days: [...new Set([lim(b.rel_d1, 2, 1, 90), lim(b.rel_d2, 7, 1, 90), lim(b.rel_d3, 14, 1, 90)])].sort((x, y) => x - y), sms: !!b.rel_sms, email: !!b.rel_email, appel: !!b.rel_appel, appel_jours: lim(b.rel_appel_j, 4, 1, 30) };
    s.avis = { ...s.avis, enabled: !!b.avis_enabled, delay_hours: lim(b.avis_delay, 3, 0, 720), reminder_days: lim(b.avis_rem, 4, 0, 60), sms: !!b.avis_sms, email: !!b.avis_email };
    s.entretien = { ...s.entretien, enabled: !!b.ent_enabled, months: lim(b.ent_months, 12, 1, 60), scope: b.ent_scope === 'tous' ? 'tous' : 'installations', sms: !!b.ent_sms, email: !!b.ent_email };
    s.appel = { ...s.appel, enabled: !!b.appel_enabled };
    s.confirmation = { ...s.confirmation, enabled: !!b.conf_enabled };
    s.notif = { ...s.notif, email: !!b.notif_email, sms: !!b.notif_sms };
    s.rapport = { ...s.rapport, enabled: !!b.rapport };
    const start = lim(b.win_start, 9, 8, 19);
    s.window = { ...s.window, start, end: Math.max(start + 1, lim(b.win_end, 19, 9, 20)) };
    saveSettings(a, s);
    back(res, '/app/reglages/messages', 'Réglages enregistrés.');
  });
  // Exemple de demande d'avis envoyé à l'artisan lui-même (pour voir ce que reçoit le client).
  r.post('/reglages/avis-test', (req, res) => {
    const a = req.account;
    if (!a.google_review_url || !a.email) return res.redirect('/app/reglages?err=' + encodeURIComponent("Ajoutez d'abord votre lien d'avis Google et votre e-mail.") + '#avis');
    const sample = { first_name: (a.owner_name || '').split(' ')[0], email: a.email, work_type: '', token: null };
    const id = E.schedule(db, a, sample, 'avis', 'email', new Date(), { respectWindow: false });
    if (id) E.processDue(db).catch(() => {});
    back(res, '/app/reglages/messages', id ? `Exemple envoyé à ${a.email} (le bouton mène à votre page d'avis Google).` : "Impossible d'envoyer l'exemple à cette adresse.");
  });

  // ---------- 4. Textes et options ----------
  function texts(req, b, error) {
    const a = req.account, s = E.settingsOf(a);
    const field = (prefix, templates, k) => {
      const name = `${prefix}_${k}`, value = U.esc(b && b[name] !== undefined ? b[name] : templates[k]);
      return `<label for="${name}">${fieldLabel(k)}</label>${k.endsWith('_subject') ? `<input id="${name}" name="${name}" value="${value}">` : `<textarea id="${name}" name="${name}" rows="${k.endsWith('_sms') ? 3 : 7}">${value}</textarea>`}`;
    };
    const groups = (prefix, templates) => Object.entries(textGroups(templates)).filter(([g]) => (g !== 'attestation' || CH.enabled(a)) && (g !== 'retractation' || QV.withdrawalOn(db)))
      .map(([g, ks]) => `<details class="edit"><summary>${U.esc(TEXT_LABEL[g] || KINDS[g] || g)}</summary>${ks.map((k) => field(prefix, templates, k)).join('')}</details>`).join('');
    return page(req, 3, () => `<form method="post" action="/app/reglages/textes">
<div class="card" style="max-width:760px"><h3>Textes envoyés à vos clients</h3><p class="small">Ouvrez un message pour changer son texte. Les mots entre accolades sont remplacés tout seuls :</p>
<p class="small muted">${WORDS.map(([w, t]) => `<code>${w}</code> ${t}`).join(' · ')}</p>${groups('tpl', s.templates)}</div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>Textes en néerlandais</h3><p class="small muted">Pour les clients qui remplissent le formulaire en néerlandais.</p>${groups('tplnl', s.templates_nl)}</div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>Options</h3>
<div class="row"><div><label for="sms_sender">Nom affiché sur vos SMS (11 lettres maximum)</label><input id="sms_sender" name="sms_sender" maxlength="11" value="${val(a, b)('sms_sender')}" placeholder="${U.esc((a.company_name || '').normalize('NFD').replace(/[^A-Za-z0-9]/g, '').slice(0, 11))}"></div><div><label for="country">Pays</label><select id="country" name="country">${Object.entries(U.COUNTRIES).map(([k, c]) => `<option value="${k}" ${U.countryOf(b || a) === k ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div></div></div>
${save}</form>
<form method="post" action="/app/reglages/textes/defaut" onsubmit="return confirm('Remettre tous les textes d\\'origine ? Vos changements seront perdus.')"><button class="btn sm sec">Remettre les textes d'origine</button></form>`, { error });
  }
  r.get('/reglages/textes', (req, res) => res.send(texts(req)));
  r.post('/reglages/textes', (req, res) => {
    const a = req.account, b = req.body || {}, s = E.settingsOf(a);
    for (const [prefix, store, defaults] of [['tpl', s.templates, DEFAULT_SETTINGS.templates], ['tplnl', s.templates_nl, DEFAULT_SETTINGS.templates_nl]]) {
      for (const k of Object.keys(defaults)) {
        const v = b[`${prefix}_${k}`];
        if (v === undefined) continue;
        // Demande d'avis : Google interdit de ne viser que les clients satisfaits ou d'offrir une contrepartie.
        const why = /^avis/.test(k) && reviewTextIssue(v);
        if (why) return res.status(400).send(texts(req, b, `Texte « ${TEXT_LABEL[k.replace(/_(sms|email|email_subject)$/, '')]} » refusé : ${why}. Google l'interdit et peut supprimer vos avis. Demandez un avis à tous vos clients, sans condition ni cadeau.`));
        store[k] = String(v).trim() ? String(v).replace(/\r\n/g, '\n').slice(0, 5000) : defaults[k]; // texte vidé : on remet celui d'origine
      }
    }
    update(a.id, { sms_sender: String(b.sms_sender || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 11), country: U.COUNTRIES[b.country] ? b.country : U.countryOf(a) });
    saveSettings(a, s);
    back(res, '/app/reglages/textes', 'Textes enregistrés.');
  });
  r.post('/reglages/textes/defaut', (req, res) => {
    const s = E.settingsOf(req.account);
    s.templates = { ...DEFAULT_SETTINGS.templates }; s.templates_nl = { ...DEFAULT_SETTINGS.templates_nl };
    saveSettings(req.account, s);
    back(res, '/app/reglages/textes', "Les textes d'origine sont remis.");
  });

  r.post('/mot-de-passe', (req, res) => {
    const fail = (e) => res.redirect('/app/reglages?err=' + encodeURIComponent(e));
    if (req.account.is_demo) return fail('Pas de mot de passe sur un compte de démonstration.');
    if (!U.checkPassword(String(req.body.current || ''), req.account.password_hash)) return fail('Mot de passe actuel incorrect.');
    const pw = String(req.body.password || '');
    if (pw.length < 10) return fail('Le nouveau mot de passe doit faire au moins 10 caractères.');
    if (pw.length > 200) return fail('Mot de passe trop long (200 caractères maximum).');
    db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(U.hashPassword(pw), req.account.id);
    // Les autres appareils (et un éventuel intrus) sont déconnectés ; celui-ci reste connecté.
    require('../auth').dropOtherSessions(db, req.account.id, req.sessionId);
    back(res, '/app/reglages', 'Mot de passe modifié. Vos autres appareils ont été déconnectés.');
  });
  return r;
};
