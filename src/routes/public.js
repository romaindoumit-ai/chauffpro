// Pages publiques : formulaire de devis, mini-site, prise de RDV, réponses clients, avis, désinscription, webhooks.
const express = require('express');
const U = require('../util');
const E = require('../engine');
const { publicLayout, head } = require('../views');
const V = require('../visits');
const I = require('../i18n');
const TR = require('../trades');
const Q = require('../quotes');
const QF = require('../quotefiles');
const IM = require('../images');

// En-tête du devis détaillé : artisan, client, numéro et date.
function quoteHead(a, lead, lang) {
  const t = Q.L[lang === 'nl' ? 'nl' : 'fr'];
  const who = [lead.first_name, lead.last_name].filter(Boolean).join(' ');
  const date = new Date(lead.quote_sent_at || lead.updated_at || Date.now()).toLocaleDateString(I.locale(lang), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Brussels' });
  return `<div class="qhead"><div><b>${U.esc(a.company_name)}</b>${a.address ? `<br>${U.esc(a.address)}` : ''}${a.siret ? `<br>${U.C(a).bizShort} ${U.esc(a.siret)}` : ''}${a.phone ? `<br>${U.esc(U.displayPhone(a.phone))}` : ''}${a.email ? `<br>${U.esc(a.email)}` : ''}</div>
<div><b>${t.client}</b><br>${U.esc(who)}${lead.address ? `<br>${U.esc(lead.address)}` : ''}${lead.postal_code || lead.city ? `<br>${U.esc([lead.postal_code, lead.city].filter(Boolean).join(' '))}` : ''}</div></div>
<p class="small muted">${t.quote} ${U.esc(lead.quote_ref || '')} · ${t.date} : ${U.esc(date)}</p>`;
}

// Anti-abus simple : 12 envois (erreurs de saisie comprises) par IP et par heure
const hits = require('../security').limiter({ windowMs: 3600000, max: 12 });
const limited = (ip) => hits.hit(ip);
// Agenda en ligne externe de l'artisan : seulement une vraie adresse https (pas de lien piégé).
const safeHttps = (u) => /^https:\/\/[^\s<>"']+$/i.test(String(u || '').trim());

module.exports = (db) => {
  const r = express.Router();
  const bySlug = (slug) => db.prepare('SELECT * FROM accounts WHERE slug=? AND active=1 AND is_admin=0').get(slug);
  const byToken = (t) => db.prepare('SELECT * FROM leads WHERE token=?').get(t);
  const accountOf = (lead) => db.prepare('SELECT * FROM accounts WHERE id=?').get(lead.account_id);
  const notFound = (res, lang = 'fr') => { const t = I.t(lang); return res.status(404).send(publicLayout(t('not_found'), `<div class="card"><h1>${t('not_found')}</h1><p class="muted">${t('not_found_txt')}</p></div>`, { lang })); };
  const opts = (name, lang, selected) => I.OPTIONS[name].map(([v, nl]) => `<option value="${U.esc(v)}" ${selected === v ? 'selected' : ''}>${U.esc(lang === 'nl' ? nl : v)}</option>`).join('');
  const pairOpts = (pairs, lang, selected) => pairs.map(([v, nl]) => `<option value="${U.esc(v)}" ${selected === v ? 'selected' : ''}>${U.esc(lang === 'nl' ? nl : v)}</option>`).join('');
  const workOpts = (a, lang, selected) => pairOpts(TR.workTypes(a), lang, selected);
  // Question propre au métier (ex. « Chauffage actuel » pour un chauffagiste), à côté du type de logement
  const extraField = (a, lang, values) => { const x = TR.tradeOf(a).extra; return x ? `<div><label for="f-extra">${U.esc(lang === 'nl' ? x[2] : x[1])}</label><select id="f-extra" name="${x[0]}">${pairOpts(x[4], lang, values[x[0]])}</select></div>` : ''; };
  // Lien FR | NL (Belgique uniquement, ou si la page est déjà en néerlandais)
  const langSwitch = (a, lang, path) => (U.countryOf(a) === 'BE' || lang === 'nl' ? `<div class="lang">${['fr', 'nl'].map((l) => (l === lang ? `<b>${l.toUpperCase()}</b>` : `<a href="${path}${path.includes('?') ? '&' : '?'}lang=${l}">${l.toUpperCase()}</a>`)).join(' · ')}</div>` : '');
  const withLang = (url, lang) => (lang === 'nl' ? `${url}${url.includes('?') ? '&' : '?'}lang=nl` : url);
  // Lien « Propulsé par Ouvrago » en bas des mini-sites et formulaires : fait connaître Ouvrago.
  const SITE = () => (process.env.SITE_URL || 'https://ouvrago.be').replace(/\/$/, '');
  const powered = (t, key, medium) => `<p class="powered">${t(key)} <a href="${SITE()}/?utm_source=${medium}&amp;utm_medium=referral&amp;utm_campaign=propulse" target="_blank" rel="noopener">${U.esc(require('../views').APP_NAME())}</a></p>`;
  // Les comptes de démo (fictifs, effacés après 24 h) ne doivent jamais apparaître dans Google.
  const noindex = '<meta name="robots" content="noindex">';
  // JSON dans une balise <script> : on neutralise « </ » pour qu'aucun texte saisi ne ferme la balise.
  const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s; };

  const imgUrl = (a, img) => `/s/${a.slug}/image/${img.id}`;
  /** Logo, ou nom de l'entreprise s'il n'y en a pas. */
  const brand = (a, t) => { const l = IM.logo(db, a.id); return l ? `<img class="logo" src="${imgUrl(a, l)}" alt="${U.esc(t('logo_of', a.company_name))}">` : `<div class="muted small">${U.esc(a.company_name)}</div>`; };
  const SCRIPT = '<script src="/client.js?v=1" defer></script>';
  const star = ' <span aria-hidden="true">*</span>';
  /** Champ avec son libellé relié (toucher le libellé place le curseur, et les lecteurs d'écran le lisent). */
  const field = (name, label, value, attrs = '') => `<div><label for="f-${name}">${label}${/\brequired\b/.test(attrs) ? star : ''}</label><input id="f-${name}" name="${name}" value="${U.esc(value || '')}" ${attrs}></div>`;
  /** Rue et numéro : obligatoires seulement si un créneau de visite est choisi (vérifié aussi à la réception). */
  const addressField = (t, value) => `<label for="f-address">${t('address')}<span id="f-address-star" aria-hidden="true" hidden> *</span></label><input id="f-address" name="address" autocomplete="street-address" maxlength="150" data-visit-address value="${U.esc(value || '')}" aria-describedby="f-address-why"><p class="small muted" id="f-address-why" style="margin:4px 0 0">${t('address_why')}</p>`;
  const consentBox = (a, t, lang, key, on) => `<label class="chk"><input type="checkbox" name="consent" value="1" required ${on ? 'checked' : ''}> <span>${U.esc(t(key, a.company_name))} <a href="${withLang(`/s/${a.slug}/confidentialite`, lang)}" target="_blank">${t('privacy')}</a></span></label>`;
  // Clé du formulaire affiché : le même envoi reçu deux fois (double clic, réseau lent) ne crée qu'une fiche.
  const formKey = (v) => `<input type="hidden" name="form_key" value="${/^[\w-]{16,64}$/.test(v || '') ? v : U.token()}">`;
  const sentAlready = (a, b) => (/^[\w-]{16,64}$/.test(b.form_key || '') ? db.prepare('SELECT * FROM leads WHERE account_id=? AND form_key=? AND work_type=? ORDER BY id DESC').get(a.id, b.form_key, b.work_type) : undefined);
  const LIMITS = { first_name: 80, last_name: 80, phone: 40, email: 150, email_seen: 150, address: 150, postal_code: 12, city: 80, work_type: 120, housing: 60, surface: 10, delay: 60, message: 3000, visit: 40, day: 60, slot: 60 };
  const trimmed = (b) => { for (const [k, n] of Object.entries(LIMITS)) if (b[k] !== undefined) b[k] = String(b[k]).trim().slice(0, n); return b; };
  /** Faute probable dans l'e-mail : on propose la correction une fois, le client peut garder la sienne. */
  const mailIssue = (b, lang) => {
    const issue = U.emailIssue(b.email, lang);
    if (!issue || (U.validEmail(b.email) && b.email_seen === b.email)) return '';
    b.email_seen = b.email;
    return issue;
  };
  const postalOk = (p) => /^(?:[a-z]{1,2}-?)?\d{4,5}(?: ?[a-z]{2})?$/i.test(p);
  /** Lecture d'un formulaire avec photos. Une photo illisible n'empêche jamais la demande de partir. */
  const withPhotos = (fn) => [IM.multipart, async (req, res, next) => {
    try { const { fields, files } = await IM.parseForm(req); req.body = trimmed({ ...fields }); req.photos = files.filter((f) => f.field === 'photos'); fn(req, res, next); } catch (e) { next(e); }
  }];

  function quoteForm(a, { embed, action, values = {}, error, lang = 'fr', photos = 0 } = {}) {
    const t = I.t(lang), v = values;
    const picker = V.picker(db, a, { selected: v.visit || '', lang });
    return `<form method="post" enctype="multipart/form-data" data-once action="${action || `/f/${a.slug}`}${embed ? (action && action.includes('?') ? '&' : '?') + 'embed=1' : ''}"><input type="hidden" name="lang" value="${lang}">${formKey(v.form_key)}
${error ? `<div class="flash err" role="alert">${U.esc(error)}</div>` : ''}
<label for="f-work_type">${t('project')}${star}</label><select id="f-work_type" name="work_type" required><option value="">${t('choose')}</option>${workOpts(a, lang, v.work_type)}</select>
<div class="row"><div><label for="f-housing">${t('housing')}</label><select id="f-housing" name="housing">${opts('housing', lang, v.housing)}</select></div>
${extraField(a, lang, v)}</div>
<div class="row">${field('surface', t('surface'), v.surface, 'inputmode="numeric" maxlength="10"')}
<div><label for="f-delay">${t('delay')}</label><select id="f-delay" name="delay">${opts('delay', lang, v.delay || 'Dans le mois')}</select></div></div>
<label for="f-message">${t('details')}</label><textarea id="f-message" name="message" maxlength="3000">${U.esc(v.message || '')}</textarea>
<label for="f-photos">${t('photos', IM.LEAD_MAX)}</label><p class="small muted" style="margin:0 0 6px">${t('photos_help')}</p>
${photos ? `<p class="small ph-kept">${t('photos_kept', photos)}</p><input type="hidden" name="photos_draft" value="${U.esc(v.photos_draft)}">` : ''}
${photos < IM.LEAD_MAX ? `<input id="f-photos" type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple data-photos="${IM.LEAD_MAX - photos}" data-wait="${U.esc(t('photos_wait'))}" data-over="${U.esc(t('photos_over', IM.LEAD_MAX))}" data-remove="${U.esc(t('photos_remove'))}"><div id="f-photos-list" class="phs"></div><p id="f-photos-info" class="small muted" role="status" style="margin:0"></p>` : ''}
<div class="row">${field('first_name', t('first_name'), v.first_name, 'required autocomplete="given-name" maxlength="80"')}${field('last_name', t('last_name'), v.last_name, 'autocomplete="family-name" maxlength="80"')}</div>
<div class="row">${field('phone', t('mobile'), v.phone, `type="tel" required autocomplete="tel" maxlength="40" placeholder="${U.C(a).mobileExample}"`)}${field('email', t('email'), v.email, 'type="email" autocomplete="email" maxlength="150"')}</div>
${picker}
${picker ? addressField(t, v.address) : ''}
<div class="row">${field('postal_code', t('postal'), v.postal_code, 'required autocomplete="postal-code" maxlength="12"')}${field('city', t('city'), v.city, 'autocomplete="address-level2" maxlength="80"')}</div>
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">${v.email_seen ? `<input type="hidden" name="email_seen" value="${U.esc(v.email_seen)}">` : ''}
${consentBox(a, t, lang, 'consent', v.consent)}
<p><button class="btn" style="width:100%">${t('submit_quote')}</button></p><p class="small muted" style="margin:0">${t('required_fields')}</p></form>${SCRIPT}`;
  }

  /** Vérifications communes aux deux formulaires. Renvoie le message à afficher, ou ''. */
  function visitIssue(a, b, t) {
    if (!b.visit) return '';
    if (!V.isAvailable(db, a, b.visit)) { b.visit = ''; return t('err_slot'); }
    return (b.address || '').length < 4 ? t('err_address') : '';
  }
  const thanksUrl = (a, lead, { embed, lang, skipped } = {}) => `/f/${a.slug}/merci?l=${lead.token}${embed ? '&embed=1' : ''}${lang === 'nl' ? '&lang=nl' : ''}${skipped ? '&photos=non' : ''}`;

  function handleQuote(req, res, a, source) {
    const b = req.body;
    const lang = I.pickLang(req, b.lang || 'fr');
    const t = I.t(lang);
    const embed = !!req.query.embed;
    if (b.website) return res.redirect(withLang(`/f/${a.slug}/merci`, lang)); // robot
    const twin = sentAlready(a, b);
    if (twin) return res.redirect(thanksUrl(a, twin, { embed, lang }));
    if (limited(req.ip)) return res.status(429).send(publicLayout(t('too_many_t'), `<div class="card">${t('too_many')}</div>`, { lang }));
    const phone = U.normalizePhone(b.phone, a.country);
    const error = !b.work_type ? t('err_work') : !b.first_name ? t('err_first_name') : !phone ? U.phoneIssue(b.phone, a.country, lang) || t('err_phone')
      : mailIssue(b, lang) || (!postalOk(b.postal_code || '') ? t('err_postal') : visitIssue(a, b, t) || (!b.consent ? t('err_consent') : ''));
    const ph = IM.saveDraft(db, a, req.photos, b.photos_draft);
    if (error) return res.status(400).send(publicLayout(`${t('quote_title')} · ${a.company_name}`, `<div class="card"><h1>${t('quote_title')}</h1>${quoteForm(a, { embed, values: { ...b, photos_draft: ph.draft }, error, lang, photos: ph.count, action: source === 'site' ? `/f/${a.slug}?src=site` : '' })}</div>`, { color: a.primary_color, embed, lang }));
    const details = [b.housing && `Logement : ${b.housing}${b.surface ? `, ${b.surface} m²` : ''}`, (() => { const x = TR.tradeOf(a).extra; return x && b[x[0]] && `${x[3]} : ${String(b[x[0]]).slice(0, 80)}`; })(), b.delay && `Délai : ${b.delay}`, lang === 'nl' && 'Langue : néerlandais'].filter(Boolean).join(' · ');
    const lead = E.createLead(db, a, { ...b, phone, lang, visit_at: b.visit || null, visit_pending: V.config(a).confirm, message: [details, b.message].filter(Boolean).join('\n'), consent: 1 }, { source, photos: ph.count });
    IM.attach(db, a.id, ph.draft, lead.id);
    res.redirect(thanksUrl(a, lead, { embed, lang, skipped: ph.skipped }));
  }

  // ---- Formulaire de devis (lien direct ou intégré en iframe) ----
  r.get('/f/:slug', (req, res) => {
    const lang = I.pickLang(req);
    const a = bySlug(req.params.slug); if (!a) return notFound(res, lang);
    const t = I.t(lang);
    const embed = !!req.query.embed;
    res.send(publicLayout(`${t('quote_title')} · ${a.company_name}`, `<div class="card">${langSwitch(a, lang, `/f/${a.slug}${embed ? '?embed=1' : ''}`)}${embed ? '' : brand(a, t)}<h1>${t('quote_title')}</h1>
<p class="muted small">${t('quick')}${a.zone ? ` · ${t('zone')}${lang === 'nl' ? '' : ' '}: ${U.esc(a.zone)}` : ''}</p>${quoteForm(a, { embed, lang })}</div>${powered(t, 'powered_form', 'formulaire')}`, { color: a.primary_color, embed, lang, meta: noindex }));
  });
  r.post('/f/:slug', ...withPhotos((req, res) => { const a = bySlug(req.params.slug); if (!a) return notFound(res); handleQuote(req, res, a, req.query.src === 'site' ? 'site' : 'formulaire'); }));
  r.get('/f/:slug/merci', (req, res) => {
    const lang = I.pickLang(req, req.query.lang || 'fr');
    const a = bySlug(req.params.slug); if (!a) return notFound(res, lang);
    const t = I.t(lang);
    const lead = req.query.l ? byToken(req.query.l) : null;
    const visit = lead && lead.account_id === a.id && lead.visit_at ? V.label(lead.visit_at, a, lang) : '';
    res.send(publicLayout(t('thanks'), `<div class="card"><h1>${t('sent')}</h1>${visit ? (lead.visit_pending ? `<p>${t('visit_asked')} <b>${U.esc(visit)}</b>. ${U.esc(t('visit_asked_conf', a.company_name))}</p>` : `<p>${t('visit_booked')} <b>${U.esc(visit)}</b>. ${t('visit_conf')}</p>`) : `<p>${U.esc(t('sent_txt', a.company_name))}</p>`}${req.query.photos === 'non' ? `<p class="small">${t('photos_skipped')}</p>` : ''}${a.phone ? `<p>${t('urgent')} <a href="tel:${U.esc(a.phone)}">${U.esc(U.displayPhone(a.phone))}</a></p>` : ''}</div>`, { color: a.primary_color, embed: !!req.query.embed, lang }));
  });

  // ---- Mini-site vitrine ----
  r.get('/s/:slug', (req, res) => {
    const lang = I.pickLang(req);
    const a = bySlug(req.params.slug); if (!a) return notFound(res, lang);
    const t = I.t(lang);
    const trade = TR.tradeOf(a);
    const [siteTitle, siteAbout] = trade.site[lang === 'nl' ? 'nl' : 'fr'];
    const services = TR.servicesOf(a, lang).split('\n').map((s) => s.trim()).filter(Boolean);
    const tel = a.phone ? `<a class="btn" href="tel:${U.esc(a.phone)}">${U.esc(U.displayPhone(a.phone))}</a>` : '';
    const sw = langSwitch(a, lang, `/s/${a.slug}`);
    const base = E.BASE();
    const url = `${base}${withLang(`/s/${a.slug}`, lang)}`;
    const about = (lang === 'nl' ? a.about_nl : a.about) || siteAbout;
    const images = IM.ofSite(db, a.id), logo = images.find((x) => x.kind === 'logo'), works = images.filter((x) => x.kind === 'photo');
    const reviews = [a.reviews_url, a.google_review_url].find((x) => /^https:\/\//.test(x || ''));
    const desc = clip(`${a.company_name} : ${TR.tradeLabel(a, lang)}${a.city ? ` ${t('site_in', a.city)}` : ''}. ${about}`, 158);
    const biz = { '@context': 'https://schema.org', '@type': 'HomeAndConstructionBusiness', name: a.company_name, url, description: clip(about, 300) };
    if (a.phone) biz.telephone = a.phone;
    if (a.address) biz.address = a.address;
    else if (a.city) biz.address = { '@type': 'PostalAddress', addressLocality: a.city, addressCountry: U.countryOf(a) };
    if (a.zone) biz.areaServed = a.zone;
    if (services.length) biz.knowsAbout = services.slice(0, 12);
    if (reviews) biz.sameAs = [reviews];
    if (logo) biz.logo = base + imgUrl(a, logo);
    if (works.length) biz.image = works.slice(0, 6).map((x) => base + imgUrl(a, x));
    const alt = sw ? ['fr', 'nl'].map((l) => `<link rel="alternate" hreflang="${l}" href="${U.esc(`${base}${withLang(`/s/${a.slug}`, l)}`)}">`).join('') : '';
    const meta = a.is_demo ? noindex : `<meta name="description" content="${U.esc(desc)}"><link rel="canonical" href="${U.esc(url)}">${alt}<meta property="og:title" content="${U.esc(a.company_name)}"><meta property="og:description" content="${U.esc(desc)}">${works[0] || logo ? `<meta property="og:image" content="${U.esc(base + imgUrl(a, works[0] || logo))}">` : ''}<meta property="og:type" content="website"><meta property="og:url" content="${U.esc(url)}">${jsonLd(biz)}`;
    res.send(`${head(`${a.company_name} · ${TR.tradeLabel(a, lang)} ${a.city || ''}`, a.primary_color, { lang, meta })}<body>
<div class="site-top"><div class="in">${logo ? `<img class="logo" src="${imgUrl(a, logo)}" alt="${U.esc(a.company_name)}">` : `<span>${U.esc(a.company_name)}</span>`}<span>${sw ? sw.replace('class="lang"', 'class="lang light"') : ''}${a.phone ? ` <a href="tel:${U.esc(a.phone)}" style="text-decoration:none">${U.esc(U.displayPhone(a.phone))}</a>` : ''}</span></div></div>
<section class="site-hero"><div class="in"><h1>${U.esc(`${siteTitle} ${t('site_in', a.city)}`)}</h1>${TR.extraKeys(a).length ? `<p style="font-weight:600;margin:0 0 6px">${U.esc(TR.tradeLabel(a, lang))}</p>` : ''}
<p style="white-space:pre-line">${U.esc(about)}</p>
<p style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="#devis">${t('site_cta')}</a> ${tel ? tel.replace('class="btn"', 'class="btn sec" style="background:transparent;color:#fff;border-color:#fff"') : ''}</p></div></section>
<section class="site-sec"><div class="in"><h2>${t('services')}</h2><div class="svc">${services.map((s) => `<div>${U.esc(s)}</div>`).join('')}</div>
${works.length ? `<h2>${t('works')}</h2><div class="works">${works.map((x) => `<a href="${imgUrl(a, x)}" target="_blank"><img loading="lazy" src="${imgUrl(a, x)}" alt="${U.esc(t('works_alt', a.company_name))}"></a>`).join('')}</div>` : ''}
${a.zone ? `<h2>${t('zone_title')}</h2><p>${U.esc(a.zone)}</p>` : ''}
${reviews ? `<p><a class="btn sec" href="${U.esc(reviews)}" target="_blank" rel="noopener">★ ${t('reviews')}</a></p>` : ''}</div></section>
<section class="site-sec alt" id="devis"><div class="in" style="max-width:640px"><h2>${t('quote_title')}</h2>${quoteForm(a, { action: `/f/${a.slug}?src=site`, lang })}</div></section>
<footer class="site">${U.esc(a.company_name)}${a.address ? ' · ' + U.esc(a.address) : ''}${a.siret ? ` · ${U.C(a).bizShort} ` + U.esc(a.siret) : ''}<br><a href="${withLang(`/s/${a.slug}/confidentialite`, lang)}">${t('legal')}</a>${powered(t, 'powered', 'minisite')}</footer></body></html>`);
  });
  r.get('/s/:slug/image/:id', (req, res) => {
    const a = bySlug(req.params.slug), img = a && IM.siteImage(db, a.id, req.params.id); if (!img) return notFound(res);
    IM.send(res, img, { shared: true });
  });
  r.get('/s/:slug/confidentialite', (req, res) => {
    const lang = I.pickLang(req);
    const a = bySlug(req.params.slug); if (!a) return notFound(res, lang);
    const editor = `${a.company_name}${a.address ? ', ' + a.address : ''}${a.siret ? ` · ${U.C(a).bizShort} ${a.siret}` : ''}. Contact : ${a.email}${a.phone ? ' · ' + U.displayPhone(a.phone) : ''}.`;
    const p = I.PRIVACY[lang]({ editor, company: a.company_name, email: a.email, authority: lang === 'nl' ? I.AUTHORITY_NL[U.countryOf(a)] : U.C(a).authority });
    res.send(publicLayout(p.title, `<div class="card"><h1>${p.title}</h1>${p.rows.map(([k, v]) => `<p><b>${U.esc(k)} :</b> ${U.esc(v)}</p>`).join('\n')}</div>`, { color: a.primary_color, lang }));
  });

  // ---- Prise de RDV (lien envoyé après un appel manqué ou un rappel d'entretien) ----
  function rdvPage(req, a, { lang, lead, values, error = '' }) {
    const t = I.t(lang), token = (values && values.l) || (lead && lead.token) || '';
    // Ancien client qui revient (rappel d'entretien) : on pré-sélectionne l'entretien adapté.
    const pre = lead && lead.status === 'termine' ? (/pompe|clim/i.test(lead.work_type || '') ? 'Entretien ou dépannage pompe à chaleur' : 'Entretien ou dépannage chaudière') : '';
    const v = values || { work_type: pre, first_name: lead?.first_name, last_name: lead?.last_name, phone: U.displayPhone(lead?.phone || ''), address: lead?.address, city: lead?.city };
    const pick = V.picker(db, a, { lang, selected: v.visit || '' });
    const days = []; let d = new Date();
    while (!pick && days.length < 8) { d = U.addDays(d, 1); const p = U.parisParts(d); if (!p.wd.startsWith('dim')) days.push(d.toLocaleDateString(I.locale(lang), { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' })); }
    return publicLayout(`${t('rdv_title')} · ${a.company_name}`, `<div class="card">${langSwitch(a, lang, `/rdv/${a.slug}${token ? `?l=${encodeURIComponent(token)}` : ''}`)}${brand(a, t)}<h1>${t('rdv_title')}</h1>
<form method="post" data-once action="/rdv/${a.slug}"><input type="hidden" name="l" value="${U.esc(token)}"><input type="hidden" name="lang" value="${lang}">${formKey(v.form_key)}
${error ? `<div class="flash err" role="alert">${U.esc(error)}</div>` : ''}
<label for="f-work_type">${t('need')}${star}</label><select id="f-work_type" name="work_type" required>${workOpts(a, lang, v.work_type)}</select>
${pick || `<div class="row"><div><label for="f-day">${t('day')}</label><select id="f-day" name="day">${days.map((x) => `<option ${x === v.day ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
<div><label for="f-slot">${t('slot')}</label><select id="f-slot" name="slot">${opts('slot', lang, v.slot)}</select></div></div>`}
<div class="row">${field('first_name', t('first_name'), v.first_name, 'required autocomplete="given-name" maxlength="80"')}${field('last_name', t('last_name'), v.last_name, 'autocomplete="family-name" maxlength="80"')}</div>
${field('phone', t('phone'), v.phone, 'type="tel" required autocomplete="tel" maxlength="40"')}
${addressField(t, v.address)}
${field('city', t('postal_city'), v.city, 'required maxlength="80"')}
<label for="f-message">${t('details_short')}</label><textarea id="f-message" name="message" maxlength="3000">${U.esc(v.message || '')}</textarea><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
${consentBox(a, t, lang, 'rdv_consent', v.consent)}
<p><button class="btn" style="width:100%">${t('submit')}</button></p><p class="small muted" style="margin:0">${t('required_fields')}</p></form>${SCRIPT}</div>`, { color: a.primary_color, lang });
  }
  /** Fiche désignée par le lien reçu, jamais celle d'un client d'un autre artisan. */
  const ownLead = (a, token) => { const l = token ? byToken(token) : null; return l && l.account_id === a.id ? l : null; };
  r.get('/rdv/:slug', (req, res) => {
    const a = bySlug(req.params.slug); if (!a) return notFound(res, I.pickLang(req));
    const lead = ownLead(a, req.query.l);
    const lang = I.pickLang(req, req.query.lang ? null : lead && lead.lang);
    if (a.booking_url && safeHttps(a.booking_url)) return res.redirect(a.booking_url.trim());
    res.send(rdvPage(req, a, { lang, lead }));
  });
  r.post('/rdv/:slug', (req, res) => {
    const a = bySlug(req.params.slug); if (!a) return notFound(res);
    const b = trimmed({ ...(req.body || {}) });
    const lang = I.pickLang(req, b.lang || 'fr'), t = I.t(lang);
    if (b.website) return res.redirect(withLang(`/f/${a.slug}/merci`, lang));
    const twin = sentAlready(a, b);
    if (twin) return res.redirect(thanksUrl(a, twin, { lang }));
    if (limited(req.ip)) return res.status(429).send(publicLayout(t('too_many_t'), `<div class="card">${t('too_many')}</div>`, { lang }));
    const phone = U.normalizePhone(b.phone, a.country);
    const existing = ownLead(a, b.l);
    const error = !b.first_name ? t('err_first_name') : !phone ? U.phoneIssue(b.phone, a.country, lang) || t('err_phone') : visitIssue(a, b, t) || (!b.city ? t('err_city') : !b.consent ? t('err_consent') : '');
    if (error) return res.status(400).send(rdvPage(req, a, { lang, lead: existing, values: b, error }));
    const visit = b.visit || null, pending = !!V.config(a).confirm;
    const slot = visit ? V.label(visit, a) : b.day ? `${b.day} · ${b.slot || ''}` : 'Rappelez-moi dès que possible';
    const closed = existing && ['termine', 'accepte', 'refuse', 'perdu'].includes(existing.status);
    let created = null;
    if (existing && !closed) {
      E.updateLead(db, existing.id, { first_name: b.first_name, last_name: b.last_name || '', city: b.city, ...(b.address ? { address: b.address } : {}), work_type: b.work_type, message: b.message || existing.message || '', preferred_slot: slot, consent: 1, source: 'rdv', lang, form_key: b.form_key || null });
      E.logEvent(db, a.id, existing.id, 'rdv', `Demande de RDV : ${slot}`);
      if (visit) E.setVisit(db, a, existing.id, visit, { pending });
      const who = `${b.first_name} ${b.last_name || ''}`.trim();
      E.notifyArtisan(db, a, existing.id, `📅 ${visit ? (pending ? 'Visite à confirmer' : 'Visite réservée') : 'Demande de RDV'} : ${who}`, `${who} (${U.displayPhone(phone)}, ${[b.address, b.city].filter(Boolean).join(', ')}) demande un RDV : ${slot}.\nBesoin : ${b.work_type}\n${b.message || ''}`.trim());
    } else {
      // Ancien client (ex. rappel d'entretien) : nouvelle fiche, l'historique du chantier précédent reste intact.
      const known = existing ? { email: existing.email, address: b.address || existing.address, postal_code: existing.postal_code, last_name: b.last_name || existing.last_name } : {};
      created = E.createLead(db, a, { ...b, phone, lang, ...known, preferred_slot: slot, visit_at: visit, visit_pending: pending, consent: 1 }, { source: 'rdv' });
    }
    // Page de remerciement : toujours la fiche de CE client (jamais celle d'un autre).
    res.redirect(thanksUrl(a, created || existing, { lang }));
  });

  // ---- Réponse du client à une relance ----
  r.get('/c/:token', (req, res) => {
    const lead = byToken(req.params.token); if (!lead) return notFound(res, I.pickLang(req));
    const lang = I.pickLang(req, req.query.lang ? null : lead.lang);
    const t = I.t(lang);
    const a = accountOf(lead);
    const done = lead.client_response;
    const pre = req.query.choix;
    const detailed = Q.parse(lead).length > 0;
    const file = QF.info(db, lead.id); // devis fait dans un autre logiciel (PDF ou photo joint par l'artisan)
    // L'artisan qui regarde son propre devis ne compte pas comme une ouverture du client.
    if ((detailed || file) && lead.quote_sent_at && !(req.account && req.account.id === lead.account_id)) E.quoteViewed(db, lead);
    const fileBtn = file ? `<p><a class="btn sec" style="width:100%" href="/c/${U.esc(lead.token)}/devis" target="_blank" rel="noopener">${t(file.mime === 'application/pdf' ? 'see_pdf' : 'see_photo')}</a></p>` : '';
    const btn = (v, label, cls) => `<form method="post" style="margin:6px 0"><input type="hidden" name="choix" value="${v}"><input type="hidden" name="lang" value="${lang}"><button class="btn ${cls}" style="width:100%;${pre === v ? 'outline:3px solid #000' : ''}">${label}</button></form>`;
    res.send(publicLayout(`${t('quote')} · ${a.company_name}`, `<div class="card"><div class="muted small">${U.esc(a.company_name)}</div><h1>${t('quote')}${lead.work_type ? ' : ' + U.esc(I.workLabel(lead.work_type, lang)) : ''}</h1>
${detailed ? quoteHead(a, lead, lang) + Q.table(a, lead, lang) : lead.quote_amount ? `<p>${t('amount')} : <b>${Number.isInteger(lead.quote_amount) ? U.euros(lead.quote_amount) : Q.eur2(lead.quote_amount)}</b>${lead.quote_ref ? ` · ${t('ref')} ${U.esc(lead.quote_ref)}` : ''}</p>` : ''}
${fileBtn}${done ? `<div class="flash">${t('answered')}</div>` : `<p class="noprint">${t('where')}</p>`}
<div class="noprint">${btn('ok', t('c_ok'), 'ok')}${detailed ? `<p class="small muted">${t('accept_note')}</p>` : ''}${btn('rappel', t('c_rappel'), 'sec')}${btn('non', t('c_non'), 'grey')}
${detailed ? `<p class="small"><a href="#" onclick="print();return false">${t('print')}</a></p>` : ''}</div>
${a.phone ? `<p class="small muted">${t('or_call')} <a href="tel:${U.esc(a.phone)}">${U.esc(U.displayPhone(a.phone))}</a></p>` : ''}</div>`, { color: a.primary_color, lang }));
  });
  r.get('/c/:token/devis', (req, res) => {
    const lead = byToken(req.params.token); const f = lead && QF.get(db, lead.id);
    if (!f) return notFound(res, I.pickLang(req));
    QF.send(res, f);
  });
  r.post('/c/:token', (req, res) => {
    const lead = byToken(req.params.token); if (!lead) return notFound(res, I.pickLang(req));
    const lang = I.pickLang(req, lead.lang);
    const t = I.t(lang);
    const c = req.body.choix;
    if (['ok', 'rappel', 'non'].includes(c)) E.clientChoice(db, lead, c);
    const a = accountOf(lead);
    const msg = { ok: t('m_ok'), rappel: t('m_rappel'), non: t('m_non') }[c] || t('thanks');
    res.send(publicLayout(t('thanks'), `<div class="card"><div class="muted small">${U.esc(a.company_name)}</div><h1>${t('thanks')}</h1><p>${msg}</p></div>`, { color: a.primary_color, lang }));
  });

  // ---- Lien d'avis Google (compte les clics puis redirige) ----
  // Adresses courtes pour les SMS : /a = avis, /r = rendez-vous.
  r.get('/r/:token', (req, res) => {
    const lead = byToken(req.params.token); if (!lead) return notFound(res, I.pickLang(req));
    res.redirect(`/rdv/${accountOf(lead).slug}?l=${lead.token}${lead.lang === 'nl' ? '&lang=nl' : ''}`);
  });
  r.get(['/avis/:token', '/a/:token'], (req, res) => {
    const lead = byToken(req.params.token); if (!lead) return notFound(res, I.pickLang(req));
    const a = accountOf(lead);
    if (!lead.review_clicked_at) {
      E.updateLead(db, lead.id, { review_clicked_at: U.iso(new Date()) });
      E.logEvent(db, a.id, lead.id, 'avis', 'Le client a ouvert le lien d\'avis Google');
      db.prepare(`UPDATE messages SET status='annule', error='avis déjà cliqué' WHERE lead_id=? AND kind='avis_relance' AND status='en_attente'`).run(lead.id);
    }
    if (safeHttps(a.google_review_url)) return res.redirect(a.google_review_url.trim());
    const t = I.t(lead.lang);
    res.send(publicLayout(t('thanks'), `<div class="card"><h1>${t('thanks')}</h1></div>`, { lang: lead.lang }));
  });

  // ---- Désinscription (cet artisan seulement) ----
  r.get('/desinscription/:token', (req, res) => {
    const lead = byToken(req.params.token); if (!lead) return notFound(res, I.pickLang(req));
    const lang = I.pickLang(req, req.query.lang ? null : lead.lang);
    const t = I.t(lang);
    res.send(publicLayout(t('unsub_t'), `<div class="card"><h1>${t('unsub_h')}</h1><p>${U.esc(t('unsub_txt', accountOf(lead).company_name))}</p><form method="post"><input type="hidden" name="lang" value="${lang}"><button class="btn">${t('unsub_btn')}</button></form></div>`, { lang }));
  });
  r.post('/desinscription/:token', (req, res) => {
    const lead = byToken(req.params.token); if (!lead) return notFound(res, I.pickLang(req));
    const lang = I.pickLang(req, lead.lang);
    const t = I.t(lang);
    E.optOutLead(db, lead);
    res.send(publicLayout(t('unsub_t'), `<div class="card"><h1>${t('unsub_done_h')}</h1><p>${t('unsub_done')}</p></div>`, { lang }));
  });

  // ---- Webhooks ----
  const byWebhook = (t) => db.prepare('SELECT * FROM accounts WHERE webhook_token=? AND active=1').get(t);
  const pick = (o, keys) => { for (const k of keys) if (o && o[k]) return String(o[k]); return ''; };
  const callerKeys = ['from', 'From', 'caller', 'numero', 'number', 'phone', 'callerNumber', 'caller_id'];

  // Appel manqué générique (Make/Zapier, standard téléphonique, application mobile…)
  r.all('/webhooks/appel-manque/:token', (req, res) => {
    const a = byWebhook(req.params.token); if (!a) return res.status(404).json({ ok: false });
    const out = E.missedCall(db, a, pick({ ...req.query, ...req.body }, callerKeys));
    E.processDue(db).catch(() => {});
    res.json(out);
  });
  // Twilio : renvoi d'appel sur non-réponse vers un numéro Twilio -> message vocal + SMS
  r.post('/webhooks/twilio/voix/:token', (req, res) => {
    const a = byWebhook(req.params.token);
    res.type('text/xml');
    if (!a) return res.send('<Response><Hangup/></Response>');
    E.missedCall(db, a, pick(req.body, ['From', 'Caller']));
    E.processDue(db).catch(() => {});
    const say = U.esc(E.fill(E.settingsOf(a).templates.appel_vocal, E.varsFor(a)));
    res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Say language="fr-FR" voice="Polly.Lea">${say}</Say><Hangup/></Response>`);
  });
  // SMS entrants (réponse STOP) : Brevo, Twilio ou autre
  r.all('/webhooks/sms-entrant', (req, res) => {
    if (process.env.INBOUND_KEY && req.query.key !== process.env.INBOUND_KEY) return res.status(403).json({ ok: false });
    const src = { ...req.query, ...req.body };
    const from = pick(src, ['From', 'from', 'msisdn', 'sender', 'phone', 'number']);
    const text = pick(src, ['Body', 'text', 'message', 'content', 'body']);
    let n = 0;
    if (/^\s*(stop|arret|arrêt|desabonner|désabonner|unsubscribe)\b/i.test(text)) n = E.optOutPhone(db, from);
    if (req.body && req.body.From && req.body.Body) return res.type('text/xml').send('<Response></Response>');
    res.json({ ok: true, optedOut: n });
  });

  return r;
};
