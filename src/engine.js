// Le « moteur » : création des demandes, relances, avis, appels manqués, envois programmés.
const U = require('./util');
const { mergeSettings, KINDS, STATUSES } = require('./defaults');
const providers = require('./providers');
const V = require('./visits');
const I = require('./i18n');
const QV = require('./quoteversions');
const Q = require('./quotes');
const QT = require('./quotetext');
const C = require('./clients');
const TR = require('./trades');
const D = require('./delivery');

const BASE = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
/** Adresse publique du mini-site d'un artisan : tous les liens à partager passent par ici. */
const siteUrl = (account) => require('./domaine').siteUrl(account); // son propre domaine s'il est en ligne
const now = () => new Date();

function settingsOf(account) {
  const s = mergeSettings(account.settings, account.trade);
  s.window.country = U.countryOf(account); // jours fériés du pays de l'artisan
  return s;
}

function logEvent(db, accountId, leadId, type, detail = '') {
  db.prepare('INSERT INTO events (account_id, lead_id, type, detail, created_at) VALUES (?,?,?,?,?)').run(accountId, leadId ?? null, type, detail, U.iso(now()));
}

function varsFor(account, lead = {}) {
  const amount = lead.quote_amount ? U.euros(lead.quote_amount) : '';
  const lang = lead.lang === 'nl' ? 'nl' : 'fr';
  return {
    prenom: lead.first_name || '', nom: lead.last_name || '',
    entreprise: account.company_name, artisan: (account.owner_name || account.company_name || '').split(' ')[0],
    tel: U.displayPhone(account.phone), travaux: lead.work_type ? I.workLabel(lead.work_type, lang) : I.t(lang)('your_work'),
    ref: lead.quote_ref ? `n°${lead.quote_ref}` : '', montant: amount, montant_txt: amount ? `, ${amount}` : '',
    lien: lead.token ? `${BASE()}/c/${lead.token}` : '',
    lien_avis: lead.token ? `${BASE()}/a/${lead.token}` : account.google_review_url || '',
    lien_rdv: lead.token ? `${BASE()}/r/${lead.token}` : `${BASE()}/rdv/${account.slug}`, // adresses courtes (/r, /a) : un SMS de moins
    visite: lead.visit_at ? V.label(lead.visit_at, account, lang) : '',
    chantier: lead.job_at ? jobLabel(lead, account, lang) : '',
  };
}
const fill = (tpl, vars) => U.render(tpl, vars).replace(/(Bonjour|Beste) ,/g, '$1,').replace(/ +/g, ' ').replace(/ \./g, '.').trim();

function emailHtml(account, text, { buttons = [], lead } = {}) {
  const color = account.primary_color || '#2b54d4';
  const paras = U.esc(text).split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`).join('');
  const btns = buttons.map((b) => `<a href="${U.esc(b.href)}" style="display:inline-block;margin:4px 6px 4px 0;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600;${b.primary ? `background:${color};color:#fff` : `background:#f1f3f5;color:#212529`}">${U.esc(b.label)}</a>`).join('');
  const unsub = lead && lead.token ? `<a href="${BASE()}/desinscription/${lead.token}" style="color:#868e96">${I.t(lead.lang)('e_unsub')}</a>` : '';
  return `<!doctype html><html lang="${lead && lead.lang === 'nl' ? 'nl' : 'fr'}"><body style="margin:0;background:#f8f9fa;font-family:Arial,Helvetica,sans-serif;color:#212529">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border-top:5px solid ${color}">
<div style="font-weight:700;font-size:18px;margin-bottom:18px">${U.esc(account.company_name)}</div>${paras}${btns ? `<div style="margin-top:8px">${btns}</div>` : ''}</div>
<div style="font-size:12px;color:#868e96;text-align:center;margin-top:14px">${U.esc(account.company_name)}${account.address ? ' · ' + U.esc(account.address) : ''}<br>${unsub}</div></div></body></html>`;
}

// Désinscription : elle ne vaut que pour l'artisan concerné, et seulement pour les messages qu'il envoie de lui-même.
// Le devis demandé, la confirmation d'un rendez-vous ou son rappel restent envoyés.
const COMMERCIAL = /^(relance|avis|entretien)/;
function isOptedOut(db, lead, channel) {
  if (channel === 'sms') {
    if (lead.opt_out_sms) return true;
    return !!db.prepare('SELECT 1 FROM opt_outs WHERE phone=? AND (account_id=? OR account_id IS NULL) LIMIT 1').get(lead.phone || '-', lead.account_id ?? 0);
  }
  if (lead.opt_out_email) return true;
  return !!db.prepare('SELECT 1 FROM opt_outs WHERE email=? AND (account_id=? OR account_id IS NULL) LIMIT 1').get((lead.email || '-').toLowerCase(), lead.account_id ?? 0);
}

/** Programme un message. Renvoie l'id ou null si impossible (pas de contact, désinscrit…). */
function schedule(db, account, lead, kind, channel, at, { tplKey, respectWindow = true, window, extra = {}, buttons: customButtons, attach = null } = {}) {
  const s = settingsOf(account);
  const t = lead.lang === 'nl' ? { ...s.templates, ...s.templates_nl } : s.templates; // clients néerlandophones
  const tr = I.t(lead.lang);
  const vars = { ...varsFor(account, lead), ...extra };
  let to, body, subject = null, html = null;
  if (channel === 'sms') {
    to = lead.phone;
    if (!to || !U.isMobile(to) || (COMMERCIAL.test(kind) && isOptedOut(db, lead, 'sms'))) return null;
    body = fill(t[`${tplKey || kind}_sms`], vars);
    if (COMMERCIAL.test(kind) && s.sms_footer) body += ` ${s.sms_footer}`;
  } else {
    to = lead.email;
    if (!to || lead.email_bad === to || (COMMERCIAL.test(kind) && isOptedOut(db, lead, 'email'))) return null;
    const key = tplKey || kind;
    body = fill(t[`${key}_email`], vars);
    subject = fill(t[`${key}_email_subject`], vars);
    let buttons = [];
    if (kind.startsWith('relance')) buttons = [
      { label: tr('e_ok'), href: `${vars.lien}?choix=ok`, primary: true },
      { label: tr('e_rappel'), href: `${vars.lien}?choix=rappel` },
      { label: tr('e_non'), href: `${vars.lien}?choix=non` },
    ];
    if (kind.startsWith('avis')) buttons = [{ label: tr('e_avis'), href: vars.lien_avis, primary: true }];
    if (kind === 'entretien') buttons = [{ label: tr('e_slot'), href: vars.lien_rdv, primary: true }];
    if (['accord', 'retractation'].includes(kind)) buttons = [{ label: QT.t(lead.lang)('e_copy'), href: vars.lien, primary: true }];
    if (kind === 'devis') buttons = [{ label: tr('e_quote'), href: vars.lien, primary: true }];
    if (customButtons) buttons = customButtons;
    html = emailHtml(account, body, { buttons, lead });
  }
  let when = new Date(at);
  if (respectWindow) when = U.nextAllowed(when, window ? { country: s.window.country, ...window } : s.window);
  const r = db.prepare(`INSERT INTO messages (account_id, lead_id, kind, channel, to_addr, subject, body, html, respect_window, scheduled_at, created_at, attach)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(account.id, lead.id ?? null, kind, channel, to, subject, body, html, respectWindow ? 1 : 0, U.iso(when), U.iso(now()), channel === 'email' && attach ? JSON.stringify(attach) : null);
  return Number(r.lastInsertRowid);
}

function cancelPending(db, leadId, kindPrefix, reason = 'annulé') {
  db.prepare(`UPDATE messages SET status='annule', error=? WHERE lead_id=? AND status='en_attente' AND kind LIKE ?`).run(reason, leadId, `${kindPrefix}%`);
}

/** Message direct à l'artisan (nouvelle demande, réponse client…). */
function notifyArtisan(db, account, leadId, subject, text, { attach = null } = {}) {
  const s = settingsOf(account);
  const ins = db.prepare(`INSERT INTO messages (account_id, lead_id, kind, channel, to_addr, subject, body, html, respect_window, scheduled_at, created_at, attach) VALUES (?,?,?,?,?,?,?,?,0,?,?,?)`);
  const link = leadId ? `${BASE()}/app/demandes/${leadId}` : `${BASE()}/app`;
  if (s.notif.email && account.email) ins.run(account.id, leadId, 'notif', 'email', account.email, subject, `${text}\n\nVoir la fiche : ${link}`, emailHtml(account, text, { buttons: [{ label: 'Ouvrir la fiche', href: link, primary: true }] }), U.iso(now()), U.iso(now()), attach ? JSON.stringify(attach) : null);
  if (s.notif.sms && U.isMobile(account.phone || '')) ins.run(account.id, leadId, 'notif', 'sms', account.phone, null, `${subject}. ${link}`.slice(0, 300), null, U.iso(now()), U.iso(now()), null);
  // Notification sur le téléphone (appli installée), immédiate.
  require('./push').notify(db, account, { title: subject, body: text.split('\n').slice(0, 3).join(' · '), url: leadId ? `/app/demandes/${leadId}` : '/app' }).catch(() => {});
}

function getLead(db, id) { return db.prepare('SELECT * FROM leads WHERE id=?').get(id); }

function createLead(db, account, data, { source = 'formulaire', notify = true, confirm = true, clientId = null, photos = 0 } = {}) {
  const phone = U.normalizePhone(data.phone, account.country);
  const email = (data.email || '').trim().toLowerCase();
  const r = db.prepare(`INSERT INTO leads (account_id, first_name, last_name, phone, email, address, postal_code, city, work_type, message, preferred_slot, source, status, consent, token, created_at, updated_at, lang)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(account.id, (data.first_name || '').trim(), (data.last_name || '').trim(), phone, email,
    (data.address || '').trim(), (data.postal_code || '').trim(), (data.city || '').trim(), (data.work_type || '').trim(), (data.message || '').trim(),
    (data.preferred_slot || '').trim(), source, data.visit_at ? 'rdv' : data.status || 'nouveau', data.consent ? 1 : 0, U.token(12), U.iso(now()), U.iso(now()), data.lang === 'nl' ? 'nl' : 'fr');
  if (data.visit_at) db.prepare('UPDATE leads SET visit_at=?, visit_pending=? WHERE id=?').run(data.visit_at, data.visit_pending ? 1 : 0, Number(r.lastInsertRowid));
  if (data.form_key) db.prepare('UPDATE leads SET form_key=? WHERE id=?').run(data.form_key, Number(r.lastInsertRowid));
  C.link(db, getLead(db, Number(r.lastInsertRowid)), clientId); // déjà client ? ses projets sont reliés
  const lead = getLead(db, Number(r.lastInsertRowid));
  logEvent(db, account.id, lead.id, 'creation', `Demande reçue (${source})${lead.visit_at ? ` · visite ${lead.visit_pending ? 'demandée' : 'réservée'} ${V.label(lead.visit_at, account)}` : ''}`);
  const s = settingsOf(account);
  if (lead.visit_at) {
    // Visite réservée par le client : confirmation avec la date, puis rappel la veille.
    if (confirm) scheduleVisitMessages(db, account, lead, { confirmNow: true });
  } else if (confirm && s.confirmation.enabled) {
    if (s.confirmation.sms) schedule(db, account, lead, 'confirmation', 'sms', now(), { respectWindow: false });
    if (s.confirmation.email) schedule(db, account, lead, 'confirmation', 'email', now(), { respectWindow: false });
  }
  if (notify) {
    const who = [lead.first_name, lead.last_name].filter(Boolean).join(' ') || U.displayPhone(lead.phone) || lead.email;
    const known = C.others(db, lead).length;
    notifyArtisan(db, account, lead.id, lead.visit_at ? `📅 Visite ${lead.visit_pending ? 'à confirmer' : 'réservée'} : ${who}, ${V.label(lead.visit_at, account)}` : `Nouvelle demande : ${who}`,
      `${lead.visit_at ? `Visite ${lead.visit_pending ? 'à confirmer' : 'réservée'} : ${V.label(lead.visit_at, account)}\n` : ''}Nouvelle demande de ${who}${lead.city ? ' (' + lead.city + ')' : ''}.${known ? `\nDéjà client : ${known} autre${known > 1 ? 's' : ''} projet${known > 1 ? 's' : ''} dans Ouvrago.` : ''}${photos ? `\n${photos} photo${photos > 1 ? 's' : ''} jointe${photos > 1 ? 's' : ''}.` : ''}\nTravaux : ${lead.work_type || '-'}\nTél : ${U.displayPhone(lead.phone) || '-'}\nE-mail : ${lead.email || '-'}\n${lead.preferred_slot ? 'Disponibilités : ' + lead.preferred_slot + '\n' : ''}Message : ${lead.message || '-'}`);
  }
  return lead;
}

function updateLead(db, id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  db.prepare(`UPDATE leads SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=?`).run(...keys.map((k) => fields[k]), U.iso(now()), id);
}

/**
 * Relances J+2/7/14 comptées depuis `from`. `skipPast` : devis envoyé il y a quelques jours (ex. fait dans un autre logiciel) :
 * les relances dont la date est déjà passée sont sautées (pas de rafale de messages) ; si toutes sont passées, une seule relance part.
 */
function scheduleRelances(db, account, lead, from = now(), { skipPast = false, atLeastOne = true } = {}) {
  const s = settingsOf(account).relances;
  cancelPending(db, lead.id, 'relance', 'replanifié');
  if (!s.enabled) return 0;
  let n = 0, kept = 0;
  const plan = (kind, at) => {
    if (s.sms && schedule(db, account, lead, kind, 'sms', at)) n++;
    if (s.email && schedule(db, account, lead, kind, 'email', at)) n++;
  };
  (s.days || []).slice(0, 3).forEach((d, i) => {
    const at = U.addDays(from, Number(d));
    if (skipPast && at < now()) return;
    kept++;
    plan(`relance_${i + 1}`, at);
  });
  if (skipPast && atLeastOne && !kept && (s.days || []).length) plan('relance_1', now());
  return n;
}

/** Client déjà sollicité pour un avis (même e-mail ou même mobile, sur une autre fiche) depuis moins d'un an ? */
function reviewAskedRecently(db, account, lead, at = now()) {
  const since = U.iso(U.addDays(at, -365));
  return db.prepare(`SELECT review_requested_at FROM leads WHERE account_id=? AND id<>? AND review_requested_at>=?
    AND ((email<>'' AND email=?) OR (phone<>'' AND phone=?)) ORDER BY review_requested_at DESC LIMIT 1`)
    .get(account.id, lead.id, since, (lead.email || '-').toLowerCase(), lead.phone || '-');
}

/**
 * Demande d'avis Google après « Chantier terminé » : e-mail (gratuit) et SMS si l'artisan l'a activé,
 * puis un seul rappel (par e-mail si possible). `manual` : bouton « Demander un avis » de la fiche
 * (envoi immédiat, même si l'automatisme est coupé ou si le client a déjà été sollicité).
 * Renvoie le nombre de messages programmés ; la raison d'un refus est notée dans l'historique.
 */
function scheduleReview(db, account, lead, from = now(), { manual = false } = {}) {
  const s = settingsOf(account).avis;
  cancelPending(db, lead.id, 'avis', 'replanifié');
  const skip = (why) => { logEvent(db, account.id, lead.id, 'alerte', `Demande d'avis non envoyée : ${why}`); return 0; };
  if (!s.enabled && !manual) return 0;
  if (!account.google_review_url) return skip('lien Google manquant dans les réglages');
  if (!manual) {
    const prev = reviewAskedRecently(db, account, lead, from);
    if (prev) return skip(`ce client a déjà reçu une demande le ${U.frDate(prev.review_requested_at, false)} (une par an au maximum)`);
  }
  const at = manual ? from : U.addHours(from, Number(s.delay_hours) || 0);
  const useEmail = s.email || manual;
  const sms = s.sms ? schedule(db, account, lead, 'avis', 'sms', at) : null;
  const email = useEmail ? schedule(db, account, lead, 'avis', 'email', at) : null;
  if (!sms && !email) {
    return skip(lead.email || U.isMobile(lead.phone || '') ? 'le client est désinscrit ou le canal est désactivé dans les réglages'
      : "pas d'e-mail ni de mobile pour ce client");
  }
  let n = (sms ? 1 : 0) + (email ? 1 : 0);
  if (Number(s.reminder_days) > 0) {
    const r = U.addDays(at, Number(s.reminder_days));
    // Un seul rappel : par e-mail si le client en a un (gratuit, jamais bloqué faute de crédits SMS), sinon par SMS.
    if ((email && schedule(db, account, lead, 'avis_relance', 'email', r, { tplKey: 'avis' })) || (sms && schedule(db, account, lead, 'avis_relance', 'sms', r))) n++;
  }
  updateLead(db, lead.id, { review_requested_at: U.iso(now()) });
  return n;
}

/** Messages liés à une visite : confirmation (si demandée) + rappel la veille vers 17 h. */
function scheduleVisitMessages(db, account, lead, { confirmNow = false } = {}) {
  cancelPending(db, lead.id, 'rappel_visite', 'visite modifiée');
  cancelPending(db, lead.id, 'visite', 'visite modifiée');
  if (!lead.visit_at) return;
  const s = settingsOf(account);
  if (confirmNow && s.confirmation.enabled) {
    const kind = lead.visit_pending ? 'visite_attente' : 'visite';
    if (s.confirmation.sms) schedule(db, account, lead, kind, 'sms', now(), { respectWindow: false });
    if (s.confirmation.email) schedule(db, account, lead, kind, 'email', now(), { respectWindow: false });
  }
  if (lead.visit_pending) return; // pas de rappel tant que l'artisan n'a pas dit oui
  const v = U.parisParts(new Date(lead.visit_at));
  const r = reminderAt(lead.visit_at, s.window);
  if (r) for (const ch of ['sms', 'email']) fixTomorrow(db, schedule(db, account, lead, 'rappel_visite', ch, r.at, { respectWindow: false }), r.back);
  return v;
}

/**
 * Heure du rappel « la veille » vers 17 h. Si la veille est un dimanche ou un jour férié (visite du lundi,
 * lendemain de fête), le rappel part le dernier jour d'envoi autorisé avant (ex. samedi 17 h).
 * Renvoie null s'il est trop tard pour prévenir le client (moins de 2 h).
 */
function reminderAt(iso, win) {
  for (let back = 1; back <= 3; back++) {
    const d = U.parisParts(U.addDays(new Date(iso), -back));
    const at = V.localToUtc(d.y, d.m, d.d, Math.min(17, win.end - 1));
    if (!U.inWindow(at, win)) continue;
    return at > U.addHours(now(), 2) ? { at, back } : null;
  }
  return null;
}
/** Rappel envoyé plus d'un jour avant : « demain » deviendrait faux (la date complète reste dans le message). */
function fixTomorrow(db, msgId, back) {
  if (msgId && back !== 1) replaceTomorrow(db, msgId, ' ', ' ');
}
function replaceTomorrow(db, msgId, fr, nl) {
  const m = db.prepare('SELECT body, html FROM messages WHERE id=?').get(msgId);
  const fix = (t) => (t ? t.replace(/ demain,? /gi, fr).replace(/ morgen /gi, nl) : t);
  if (m) db.prepare('UPDATE messages SET body=?, html=? WHERE id=?').run(fix(m.body), fix(m.html), msgId);
}

/** L'artisan fixe, déplace ou annule une visite. */
function setVisit(db, account, leadId, iso, { notifyClient = true, pending = false } = {}) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  updateLead(db, leadId, { visit_at: iso || null, visit_pending: iso && pending ? 1 : 0, ...(iso && ['nouveau', 'rdv'].includes(lead.status) ? { status: 'rdv' } : {}) });
  const fresh = getLead(db, leadId);
  scheduleVisitMessages(db, account, fresh, { confirmNow: !!iso && notifyClient });
  logEvent(db, account.id, leadId, 'visite', iso ? `Visite ${pending ? 'demandée' : 'fixée'} : ${V.label(iso, account)}` : 'Visite annulée');
  return fresh;
}

/** L'artisan n'est pas libre au moment demandé : le client reçoit un lien pour en choisir un autre. */
function refuseVisit(db, account, leadId) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  if (!lead.visit_at || !lead.visit_pending) return 0;
  let n = 0;
  for (const ch of ['sms', 'email']) if (schedule(db, account, lead, 'visite_refusee', ch, now(), { respectWindow: false })) n++;
  updateLead(db, leadId, { visit_at: null, visit_pending: 0, ...(lead.status === 'rdv' ? { status: 'nouveau' } : {}) });
  logEvent(db, account.id, leadId, 'visite', `Visite refusée (${V.label(lead.visit_at, account)}) : autre moment proposé au client`);
  return n;
}

/** L'artisan fixe la date du chantier : confirmation au client, puis rappel la veille. */
function setJob(db, account, leadId, iso, days = 1, { notifyClient = true } = {}) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  updateLead(db, leadId, { job_at: iso || null, job_days: Math.min(60, Math.max(1, Number(days) || 1)), ...(iso && ['nouveau', 'rdv', 'devis_envoye'].includes(lead.status) ? { status: 'accepte', decided_at: U.iso(now()) } : {}) });
  if (iso && lead.status === 'devis_envoye') cancelPending(db, leadId, 'relance', 'chantier planifié');
  if (iso && lead.status === 'devis_envoye') QV.decide(db, lead, 'accepte', { by: 'artisan' }); // chantier planifié = accord donné de vive voix
  if (iso && lead.status === 'devis_envoye') require('./facturation').handoff(db, account, getLead(db, leadId));
  cancelPending(db, leadId, 'intervention', 'chantier modifié');
  cancelPending(db, leadId, 'rappel_intervention', 'chantier modifié');
  const fresh = getLead(db, leadId);
  if (iso) {
    const s = settingsOf(account);
    if (notifyClient) for (const ch of ['sms', 'email']) schedule(db, account, fresh, 'intervention', ch, now(), { respectWindow: false });
    const r = reminderAt(iso, s.window);
    if (r) for (const ch of ['sms', 'email']) fixTomorrow(db, schedule(db, account, fresh, 'rappel_intervention', ch, r.at, { respectWindow: false }), r.back);
  }
  logEvent(db, account.id, leadId, 'chantier', iso ? `Chantier planifié : ${jobLabel(fresh, account)}` : 'Date de chantier retirée');
  return fresh;
}
/** « lundi 7 décembre à 8h (3 jours) » */
function jobLabel(lead, account, lang = 'fr') {
  if (!lead.job_at) return '';
  const d = new Date(lead.job_at), p = U.parisParts(d);
  const day = d.toLocaleDateString(I.locale(lang), { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' });
  const n = lead.job_days || 1;
  return lang === 'nl' ? `${day} om ${p.h}u${p.min ? String(p.min).padStart(2, '0') : ''}${n > 1 ? ` (${n} dagen)` : ''}` : `${day} à ${p.h}h${p.min ? String(p.min).padStart(2, '0') : ''}${n > 1 ? ` (${n} jours)` : ''}`;
}

/**
 * Rappel d'entretien N mois après le chantier (puis chaque année tant que le client ne se désinscrit pas).
 * Par défaut, seulement après des travaux qui s'entretiennent (chaudière, boiler, clim, ramonage…), pas après une peinture.
 * `force` : l'artisan l'a demandé pour ce client (date du dernier passage ou du prochain entretien notée par lui).
 */
function scheduleMaintenance(db, account, lead, from = now(), at = null, { force = !!at } = {}) {
  const s = settingsOf(account).entretien;
  cancelPending(db, lead.id, 'entretien', 'replanifié');
  if (!s.enabled || !(Number(s.months) > 0)) return 0;
  const toMaintain = TR.needsMaintenance(account, lead.work_type);
  if (!force && s.scope !== 'tous' && !toMaintain) return 0;
  const tplKey = toMaintain ? 'entretien' : 'suivi'; // « entretien de votre installation » n'a pas de sens après une peinture
  // Un seul rappel en attente par client : on annule ceux d'anciennes fiches du même client.
  const others = db.prepare(`SELECT id FROM leads WHERE account_id=? AND id<>? AND ((phone<>'' AND phone=?) OR (email<>'' AND email=?))`).all(account.id, lead.id, lead.phone || '-', lead.email || '-');
  for (const o of others) cancelPending(db, o.id, 'entretien', 'remplacé par un chantier plus récent');
  const when = at ? new Date(at) : addMonths(from, Number(s.months)); // date précise (prochain entretien noté sur l'attestation) ou N mois après
  let n = 0;
  if (s.sms && schedule(db, account, lead, 'entretien', 'sms', when, { tplKey })) n++;
  if (s.email && schedule(db, account, lead, 'entretien', 'email', when, { tplKey })) n++;
  return n;
}
function addMonths(d, n) { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; }

/** Pourquoi aucun message ne peut partir vers ce client. */
function noContact(lead) {
  const bad = lead.email && lead.email_bad === lead.email;
  if (lead.phone && !U.isMobile(lead.phone)) return `son numéro est un fixe et ${bad ? 'son adresse e-mail est refusée' : "il n'a pas d'e-mail"}`;
  return bad ? "son adresse e-mail est refusée et il n'a pas de mobile" : "ce client n'a ni mobile ni e-mail";
}

/** Envoie au client le devis préparé dans l'appli (SMS + e-mail avec lien), puis lance les relances. */
function sendQuote(db, account, leadId) {
  const fresh = setStatus(db, account, leadId, 'devis_envoye');
  cancelPending(db, leadId, 'devis', 'nouvel envoi');
  const n = ['sms', 'email'].map((ch) => schedule(db, account, fresh, 'devis', ch, now(), { respectWindow: false, attach: { version: QV.latest(db, fresh).id } })).filter(Boolean).length;
  logEvent(db, account.id, leadId, 'devis', n ? `Devis ${fresh.quote_ref || ''} : envoi lancé (${n} message${n > 1 ? 's' : ''})`.replace('  ', ' ') : `Devis prêt, mais aucun message envoyé : ${noContact(fresh)}. Envoyez-lui le lien vous-même`);
  return { lead: fresh, sent: n };
}

/** Le client ouvre la page de son devis. */
function quoteViewed(db, lead) {
  db.prepare('UPDATE leads SET quote_views=COALESCE(quote_views,0)+1, quote_viewed_at=? WHERE id=?').run(U.iso(now()), lead.id);
  if (!lead.quote_views) {
    logEvent(db, lead.account_id, lead.id, 'devis_ouvert', 'Devis ouvert par le client');
    // Notification sur le téléphone seulement (pas d'e-mail) : c'est le bon moment pour appeler.
    const account = db.prepare('SELECT * FROM accounts WHERE id=?').get(lead.account_id);
    if (account && !account.is_demo) {
      const who = [lead.first_name, lead.last_name].filter(Boolean).join(' ') || U.displayPhone(lead.phone) || 'Votre client';
      require('./push').notify(db, account, { title: `${who} vient d'ouvrir votre devis`, body: `${lead.quote_ref ? lead.quote_ref + ' · ' : ''}${lead.quote_amount ? U.euros(lead.quote_amount) + ' · ' : ''}bon moment pour appeler.`, url: `/app/demandes/${lead.id}` }).catch(() => {});
    }
  }
}

/** Changement de statut d'une demande : déclenche ou arrête les automatisations. */
// sentAt : date d'envoi réelle d'un devis fait ailleurs (les relances sont comptées depuis cette date).
function setStatus(db, account, leadId, status, extra = {}, { sentAt = null } = {}) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  const fields = { status, ...extra };
  const t = U.iso(now());
  if (status === 'devis_envoye') { fields.quote_sent_at = sentAt ? U.iso(sentAt) : t; fields.decided_at = null; fields.client_response = null; fields.call_next_at = null; fields.call_done_at = null; fields.call_attempts = 0; fields.answered_at = null; fields.call_alerted_at = null; }
  if (['accepte', 'refuse', 'perdu'].includes(status)) fields.decided_at = t;
  if (status === 'termine') { fields.completed_at = t; if (!lead.decided_at) fields.decided_at = t; }
  updateLead(db, leadId, fields);
  if (status === 'devis_envoye') {
    // Copie figée de ce qui est envoyé : le client répond à cette copie.
    const v = QV.snapshot(db, account, getLead(db, leadId), { sentAt });
    if (v.amount != null) updateLead(db, leadId, { quote_amount: v.amount });
    if (v.version > 1) logEvent(db, account.id, leadId, 'devis', `Version ${v.version} du devis${v.ref ? ` ${v.ref}` : ''}${v.amount != null ? `, ${Q.eur2(v.amount)}` : ''} : à accepter par le client`);
  } else if (['accepte', 'termine'].includes(status) && fields.client_response !== 'accepte') QV.decide(db, lead, 'accepte', { by: 'artisan' });
  const fresh = getLead(db, leadId);
  let info = '';
  if (status === 'devis_envoye') info = `${scheduleRelances(db, account, fresh, sentAt || now(), { skipPast: !!sentAt })} relance(s) programmée(s)`;
  else cancelPending(db, leadId, 'relance', 'statut changé');
  // Affaire perdue ou chantier fini : plus de rappel « je passe demain ».
  if (['refuse', 'perdu', 'termine'].includes(status)) for (const k of ['visite', 'rappel_visite', 'intervention', 'rappel_intervention']) cancelPending(db, leadId, k, status === 'termine' ? 'chantier terminé' : 'demande classée sans suite');
  if (status === 'termine') {
    info = `${scheduleReview(db, account, fresh)} demande(s) d'avis programmée(s)`;
    const n = scheduleMaintenance(db, account, fresh);
    if (n) info += ` · rappel d'entretien dans ${settingsOf(account).entretien.months} mois`;
  }
  if (status === 'accepte' && lead.status !== 'accepte') require('./facturation').handoff(db, account, fresh);
  logEvent(db, account.id, leadId, 'statut', `Statut : ${(STATUSES[status] || { label: status }).label}${info ? ' · ' + info : ''}`);
  return getLead(db, leadId);
}

/** « Il m'a répondu » : le client a appelé ou écrit à l'artisan. Les relances s'arrêtent, le devis reste en attente. */
function clientAnswered(db, account, leadId) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  cancelPending(db, leadId, 'relance', "le client a répondu à l'artisan");
  updateLead(db, leadId, { answered_at: U.iso(now()), client_response: lead.client_response === 'rappel' ? null : lead.client_response });
  logEvent(db, account.id, leadId, 'client', "Le client a répondu directement à l'artisan : relances arrêtées");
}
/** Reprend les relances qui n'étaient pas encore parties (celles dont la date est passée sont sautées). */
function resumeRelances(db, account, leadId) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  if (lead.status !== 'devis_envoye') return 0;
  updateLead(db, leadId, { answered_at: null });
  const n = scheduleRelances(db, account, getLead(db, leadId), new Date(lead.quote_sent_at || now()), { skipPast: true, atLeastOne: false });
  logEvent(db, account.id, leadId, 'client', n ? `Relances reprises (${n} message${n > 1 ? 's' : ''})` : 'Relances reprises, mais toutes les dates sont passées');
  return n;
}
/** Où en sont les relances de ce devis : pour ne jamais écrire « les relances continuent » s'il n'en reste pas. */
function relanceState(db, leadId) {
  const n = (st) => db.prepare(`SELECT COUNT(DISTINCT kind) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status IN (${st})`).get(leadId).n;
  return { sent: n("'envoye','simule'"), pending: n("'en_attente'"), failed: n("'echec'") };
}

/**
 * Mobile ou e-mail corrigé sur la fiche : les messages déjà programmés partent vers la nouvelle adresse, ceux arrêtés parce que
 * l'ancienne était refusée reprennent, et les relances d'un devis en attente sont complétées si un canal vient d'être ajouté.
 */
function contactChanged(db, account, before) {
  const lead = getLead(db, before.id);
  const t = U.iso(now());
  for (const [field, channel] of [['phone', 'sms'], ['email', 'email']]) {
    if ((lead[field] || '') === (before[field] || '')) continue;
    if (field === 'email') updateLead(db, lead.id, { email_bad: null });
    if (!lead[field] || (channel === 'sms' && !U.isMobile(lead.phone))) { db.prepare(`UPDATE messages SET status='annule', error='coordonnées retirées' WHERE lead_id=? AND channel=? AND status='en_attente' AND kind<>'notif'`).run(lead.id, channel); continue; }
    db.prepare(`UPDATE messages SET to_addr=? WHERE lead_id=? AND channel=? AND status='en_attente' AND kind<>'notif'`).run(lead[field], lead.id, channel);
    db.prepare(`UPDATE messages SET to_addr=?, status='en_attente', error=NULL WHERE lead_id=? AND channel=? AND status='annule' AND error=? AND scheduled_at>?`).run(lead[field], lead.id, channel, BAD_EMAIL, t);
    if (lead.status === 'devis_envoye' && !lead.answered_at && lead.client_response !== 'rappel' && lead.quote_sent_at
      && !db.prepare(`SELECT 1 FROM messages WHERE lead_id=? AND channel=? AND kind LIKE 'relance%' AND status='en_attente'`).get(lead.id, channel)) {
      scheduleRelances(db, account, getLead(db, lead.id), new Date(lead.quote_sent_at), { skipPast: true, atLeastOne: false });
    }
  }
  return getLead(db, lead.id);
}

/**
 * Réponse du client sur la page de son devis. Accepter ou refuser n'est possible que pour la version en attente, encore valable.
 * proof : { name, ip, ua, chosen, signature, startEarly }. Renvoie { ok, reason?, version? }.
 */
function clientChoice(db, lead0, choice, proof = {}) {
  const lead = getLead(db, lead0.id);
  const account = db.prepare('SELECT * FROM accounts WHERE id=?').get(lead.account_id);
  const who = [lead.first_name, lead.last_name].filter(Boolean).join(' ') || U.displayPhone(lead.phone) || lead.email;
  const open = QV.isOpen(lead, QV.latest(db, lead));
  if (choice === 'rappel') {
    if (lead.status !== 'devis_envoye') return { ok: false, reason: 'closed' };
    cancelPending(db, lead.id, 'relance', 'client demande un rappel');
    updateLead(db, lead.id, { client_response: 'rappel', answered_at: null });
    logEvent(db, account.id, lead.id, 'client', 'Le client demande à être rappelé');
    notifyArtisan(db, account, lead.id, `📞 ${who} souhaite un appel`, `${who} a une question sur le devis et demande un appel : ${U.displayPhone(lead.phone) || lead.email}`);
    return { ok: true };
  }
  if (!['ok', 'non'].includes(choice) || !open) return { ok: false, reason: 'closed' };
  if (choice === 'ok') {
    const v = QV.decide(db, lead, 'accepte', { by: 'client', proof, chosen: proof.chosen });
    const total = v.amount != null ? ` de ${Q.eur2(v.amount)}` : '';
    const label = `devis${v.ref ? ` ${v.ref}` : ''}${v.version > 1 ? ` (version ${v.version})` : ''}`;
    logEvent(db, account.id, lead.id, 'client', `${label[0].toUpperCase()}${label.slice(1)}${total} accepté en ligne par le client${proof.name ? ` : ${proof.name}` : ''}`);
    const due = v.content.core.deposit ? Q.totals(v.content.core.lines, { ...v.content.core, chosen: v.chosen }).deposit : 0;
    const iban = v.content.artisan.iban;
    setStatus(db, account, lead.id, 'accepte', { client_response: 'accepte', ...(v.amount != null ? { quote_amount: v.amount } : {}), ...(due && iban && !lead.deposit_received_at ? { deposit_asked_at: v.decided_at } : {}) });
    // Confirmation au client et à l'artisan, avec la même copie du devis accepté.
    const fresh = getLead(db, lead.id), attach = { version: v.id }, lang = lead.lang === 'nl' ? 'nl' : 'fr';
    schedule(db, account, fresh, 'accord', 'email', now(), { respectWindow: false, attach, extra: { devis: QT.t(lang)('mail_quote', v), quand: QT.dateTime(v.decided_at, lang), signataire: proof.name || who, suite: QT.t(lang)('mail_next', { due, iban, ref: v.ref, withdraw: v.content.core.withdraw }) } });
    notifyArtisan(db, account, lead.id, `🎉 Devis accepté par ${who}`, `${who} a accepté en ligne votre ${label}${total}${proof.name ? `, sous le nom « ${proof.name} »` : ''}, le ${QT.dateTime(v.decided_at)}.${v.start_early ? '\nDemande de commencer les travaux avant la fin des 14 jours de rétractation.' : ''}\nAppelez pour fixer la date : ${U.displayPhone(lead.phone) || lead.email}\nLa copie du devis accepté est jointe : gardez-la.`, { attach });
    return { ok: true, version: v };
  }
  const prev = QV.accepted(db, lead);
  if (prev) return refuseChange(db, account, lead, who);
  QV.decide(db, lead, 'refuse', { by: 'client', proof });
  setStatus(db, account, lead.id, 'refuse', { client_response: 'refuse' });
  notifyArtisan(db, account, lead.id, `Devis refusé par ${who}`, `${who} a indiqué ne pas donner suite au devis. Les relances sont arrêtées.`);
  return { ok: true };
}
/** Le client refuse une nouvelle version : celle déjà acceptée reste valable. */
function refuseChange(db, account, lead, who) {
  const prev = backToAccepted(db, account, lead.id, 'refuse');
  notifyArtisan(db, account, lead.id, `Nouvelle version refusée par ${who}`, `${who} n'accepte pas la nouvelle version du devis. La version ${prev.version}, déjà acceptée${prev.amount != null ? ` pour ${Q.eur2(prev.amount)}` : ''}, reste valable.`);
  return { ok: true, kept: prev };
}
/** Retour à la dernière version acceptée : version en attente refusée par le client, ou annulée par l'artisan. */
function backToAccepted(db, account, leadId, state = 'annule') {
  const prev = QV.fallBack(db, getLead(db, leadId), state);
  if (!prev) return null;
  cancelPending(db, leadId, 'relance', 'retour à la version acceptée');
  updateLead(db, leadId, { status: 'accepte', client_response: prev.decided_by === 'client' ? 'accepte' : null, decided_at: prev.decided_at, quote_amount: prev.amount });
  logEvent(db, account.id, leadId, 'devis', `${state === 'refuse' ? 'Nouvelle version refusée par le client' : 'Nouvelle version annulée'} : la version ${prev.version} acceptée reste valable`);
  return prev;
}
/** Rétractation en ligne du client, dans les 14 jours de son accord. */
function withdraw(db, lead, { name = '' } = {}) {
  const v = QV.accepted(db, lead);
  if (!QV.canWithdraw(v)) return { ok: false };
  const account = db.prepare('SELECT * FROM accounts WHERE id=?').get(lead.account_id), at = U.iso(now()), lang = lead.lang === 'nl' ? 'nl' : 'fr';
  const who = [lead.first_name, lead.last_name].filter(Boolean).join(' ') || name;
  db.prepare("UPDATE quote_versions SET state='retracte', withdrawn_at=?, withdrawn_name=? WHERE id=?").run(at, name, v.id);
  db.prepare("UPDATE quote_versions SET state='annule' WHERE lead_id=? AND state='envoye'").run(lead.id);
  setStatus(db, account, lead.id, 'refuse', { client_response: 'retracte', job_at: null });
  cancelPending(db, lead.id, 'intervention', 'rétractation'); cancelPending(db, lead.id, 'rappel_intervention', 'rétractation');
  logEvent(db, account.id, lead.id, 'client', `Le client se rétracte du devis ${v.ref || ''} (${name})`);
  schedule(db, account, getLead(db, lead.id), 'retractation', 'email', now(), { respectWindow: false, attach: { version: v.id }, extra: { devis: QT.t(lang)('mail_quote', v), quand: QT.dateTime(at, lang), signataire: name } });
  notifyArtisan(db, account, lead.id, `⚠️ ${who} se rétracte`, `${name} s'est rétracté en ligne du devis ${v.ref || ''}, le ${QT.dateTime(at)}, dans le délai de 14 jours.\nNe commencez pas les travaux. Tout acompte reçu est en principe à rembourser dans les 14 jours.${lead.deposit_received_at ? '\nVous avez noté un acompte reçu pour ce client.' : ''}`);
  return { ok: true, at };
}

/** Appel manqué : SMS immédiat avec lien de prise de RDV. */
function missedCall(db, account, fromRaw) {
  const s = settingsOf(account);
  const phone = U.normalizePhone(fromRaw, account.country);
  if (!phone) return { ok: false, reason: 'numéro invalide ou masqué' };
  if (!s.appel.enabled) return { ok: false, reason: 'option désactivée' };
  const recent = db.prepare(`SELECT 1 FROM messages WHERE account_id=? AND kind='appel' AND to_addr=? AND status NOT IN ('echec','annule') AND created_at > ? LIMIT 1`).get(account.id, phone, U.iso(U.addHours(now(), -24)));
  if (recent) return { ok: true, skipped: 'déjà envoyé dans les dernières 24 h' };
  let lead = db.prepare(`SELECT * FROM leads WHERE account_id=? AND phone=? AND status IN ('nouveau','rdv','devis_envoye') ORDER BY id DESC LIMIT 1`).get(account.id, phone);
  if (!lead) lead = createLead(db, account, { phone, work_type: '' }, { source: 'appel', notify: false, confirm: false });
  logEvent(db, account.id, lead.id, 'appel', `Appel manqué du ${U.displayPhone(phone)}`);
  const id = schedule(db, account, lead, 'appel', 'sms', now(), { window: { start: 8, end: 21, allDays: true } });
  notifyArtisan(db, account, lead.id, `Appel manqué : ${U.displayPhone(phone)}`, `Appel manqué du ${U.displayPhone(phone)}. ${id ? 'Un SMS avec le lien de prise de RDV part tout de suite. Vous serez prévenu s\'il ne passe pas.' : "Aucun SMS envoyé (numéro fixe) : pensez à rappeler."}`);
  return { ok: true, leadId: lead.id, smsScheduled: !!id };
}

/** Désinscrit ces fiches d'un canal : les messages commerciaux déjà programmés sont annulés. */
function applyOptOut(db, leads, channel, reason, detail) {
  for (const l of leads) {
    db.prepare(`UPDATE leads SET ${channel === 'sms' ? 'opt_out_sms' : 'opt_out_email'}=1 WHERE id=?`).run(l.id);
    db.prepare(`UPDATE messages SET status='annule', error=? WHERE lead_id=? AND channel=? AND status='en_attente' AND (kind LIKE 'relance%' OR kind LIKE 'avis%' OR kind LIKE 'entretien%')`).run(reason, l.id, channel);
    logEvent(db, l.account_id, l.id, 'rgpd', detail);
  }
  return leads.length;
}
/**
 * Réponse STOP à un SMS. Le SMS ne dit pas à quel artisan il répond : c'est celui qui a écrit en dernier à ce numéro.
 * Si aucun n'a écrit, le numéro est bloqué partout, par prudence.
 */
function optOutPhone(db, phoneRaw, accountId = null) {
  const phone = U.normalizePhone(phoneRaw);
  if (!phone) return 0;
  const account = accountId ?? db.prepare(`SELECT m.account_id FROM messages m WHERE m.channel='sms' AND m.to_addr=? AND m.kind<>'notif' AND m.status='envoye' ORDER BY m.sent_at DESC, m.id DESC LIMIT 1`).get(phone)?.account_id ?? null;
  db.prepare('INSERT INTO opt_outs (phone, account_id, created_at) VALUES (?,?,?)').run(phone, account, U.iso(now()));
  const leads = db.prepare('SELECT id, account_id FROM leads WHERE phone=? AND (? IS NULL OR account_id=?)').all(phone, account, account);
  return applyOptOut(db, leads, 'sms', 'STOP', 'Désinscription SMS (STOP)');
}
/** Page « Ne plus recevoir de messages » : e-mails et SMS de cet artisan seulement. */
function optOutLead(db, lead) {
  const t = U.iso(now());
  if (lead.email) {
    const email = lead.email.toLowerCase();
    db.prepare('INSERT INTO opt_outs (email, account_id, created_at) VALUES (?,?,?)').run(email, lead.account_id, t);
    applyOptOut(db, db.prepare('SELECT id, account_id FROM leads WHERE account_id=? AND lower(email)=?').all(lead.account_id, email), 'email', 'désinscription', 'Désinscription e-mail');
  }
  if (lead.phone) {
    db.prepare('INSERT INTO opt_outs (phone, account_id, created_at) VALUES (?,?,?)').run(lead.phone, lead.account_id, t);
    applyOptOut(db, db.prepare('SELECT id, account_id FROM leads WHERE account_id=? AND phone=?').all(lead.account_id, lead.phone), 'sms', 'désinscription', 'Désinscription SMS');
  }
}

// ---------- Relance en deux temps : les messages partent seuls, puis l'artisan appelle ----------
// Un devis arrive dans « À appeler aujourd'hui » quand le client a demandé à être rappelé, qu'il a ouvert le devis
// au moins deux fois sans répondre, ou qu'il n'a pas répondu N jours après l'envoi (relance automatique déjà partie).
const CALL_WHY = { rappel: 'A demandé à être rappelé', ouvert: 'A ouvert le devis plusieurs fois', silence: 'Pas de réponse depuis l\'envoi' };
function callList(db, account, at = now()) {
  const s = settingsOf(account).relances;
  if (s.appel === false) return [];
  const days = Math.max(1, Number(s.appel_jours) || 4);
  const rows = db.prepare(`SELECT * FROM leads WHERE account_id=? AND status='devis_envoye' AND COALESCE(phone,'')<>'' AND call_done_at IS NULL AND answered_at IS NULL
    AND (client_response='rappel' OR (client_response IS NULL AND (
      (call_next_at IS NOT NULL AND call_next_at<=?) OR (call_next_at IS NULL AND (quote_sent_at<=? OR COALESCE(quote_views,0)>=2)))))`)
    .all(account.id, U.iso(at), U.iso(U.addDays(at, -days)));
  const rank = { rappel: 0, ouvert: 1, silence: 2 };
  return rows.map((l) => ({ ...l, call_why: l.client_response === 'rappel' ? 'rappel' : (l.quote_views || 0) >= 2 ? 'ouvert' : 'silence' }))
    .sort((x, y) => rank[x.call_why] - rank[y.call_why] || (y.quote_amount || 0) - (x.quote_amount || 0) || String(x.quote_sent_at).localeCompare(String(y.quote_sent_at)));
}

/** Résultat de l'appel de relance noté par l'artisan. */
function callOutcome(db, account, leadId, outcome, at = now()) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  const t = U.iso(at);
  if (outcome === 'signe') { logEvent(db, account.id, leadId, 'appel_relance', 'Appel de relance : devis signé'); return setStatus(db, account, leadId, 'accepte'); }
  if (outcome === 'refuse') { logEvent(db, account.id, leadId, 'appel_relance', 'Appel de relance : le client ne donne pas suite'); return setStatus(db, account, leadId, 'refuse'); }
  if (outcome === 'absent') {
    const n = (lead.call_attempts || 0) + 1;
    // Pas de réponse : on reproposera l'appel 2 jours plus tard (jours ouvrables), deux essais au maximum.
    const next = U.nextAllowed(U.addDays(at, 2), settingsOf(account).window);
    updateLead(db, leadId, n >= 2 ? { call_attempts: n, call_done_at: t } : { call_attempts: n, call_next_at: U.iso(next) });
    logEvent(db, account.id, leadId, 'appel_relance', n >= 2 ? 'Appel de relance : pas de réponse (2e essai).' : `Appel de relance : pas de réponse. À rappeler le ${U.frDate(U.iso(next), false)}.`);
    return getLead(db, leadId);
  }
  // 'joint' : client joint, il réfléchit. Les relances automatiques restantes continuent (ou reprennent s'il avait demandé un rappel).
  updateLead(db, leadId, { call_done_at: t, call_attempts: (lead.call_attempts || 0) + 1, ...(lead.client_response === 'rappel' ? { client_response: null } : {}) });
  logEvent(db, account.id, leadId, 'appel_relance', 'Appel de relance : client joint, il réfléchit');
  return getLead(db, leadId);
}

/**
 * Vers 8 h, les jours ouvrables : une alerte par devis qui vient d'arriver dans « À appeler », pas tous les matins le même.
 * Le premier jour ouvrable de la semaine, un résumé de tous les devis encore à appeler.
 */
function callDigests(db, at = now()) {
  const p = U.parisParts(at);
  const ymd = (q) => `${q.y}-${String(q.m).padStart(2, '0')}-${String(q.d).padStart(2, '0')}`;
  const day = ymd(p);
  if (p.h < 8 || p.h >= 19) return 0;
  const week = ymd(U.parisParts(U.addDays(at, -Math.max(0, ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].indexOf(p.wd))))); // lundi de la semaine
  let n = 0;
  for (const a of db.prepare(`SELECT * FROM accounts WHERE active=1 AND is_admin=0 AND COALESCE(is_demo,0)=0 AND (last_call_digest IS NULL OR last_call_digest<>?)`).all(day)) {
    if (!U.inWindow(at, { start: 8, end: 19, country: U.countryOf(a) })) continue; // pas le dimanche ni les jours fériés
    const recap = a.last_call_recap !== week;
    db.prepare('UPDATE accounts SET last_call_digest=?, last_call_recap=? WHERE id=?').run(day, week, a.id);
    const all = callList(db, a, at);
    const fresh = all.filter((l) => !l.call_alerted_at || (l.call_next_at && l.call_next_at > l.call_alerted_at));
    const list = recap ? all : fresh;
    if (!list.length) continue;
    for (const l of fresh) db.prepare('UPDATE leads SET call_alerted_at=? WHERE id=?').run(U.iso(at), l.id);
    const total = list.reduce((x, l) => x + (l.quote_amount || 0), 0);
    const lines = list.slice(0, 8).map((l) => `• ${[l.first_name, l.last_name].filter(Boolean).join(' ') || U.displayPhone(l.phone)}${l.quote_amount ? `, ${U.euros(l.quote_amount)}` : ''} : ${CALL_WHY[l.call_why].toLowerCase()} (${U.displayPhone(l.phone)})`).join('\n');
    const old = list.length - fresh.length;
    notifyArtisan(db, a, null, `📞 ${list.length} devis à appeler ${old ? 'cette semaine' : "aujourd'hui"}${total ? ` (${U.euros(total)})` : ''}`,
      `Un appel de votre part fait souvent la différence :\n${lines}${list.length > 8 ? `\n… et ${list.length - 8} autre(s)` : ''}\n\nNotez le résultat de chaque appel dans « À appeler aujourd'hui » sur votre tableau de bord. Un devis n'est signalé qu'une fois, puis dans le résumé du début de semaine.`);
    n++;
  }
  return n;
}

/** État du SMS après appel manqué : mode d'envoi, dernier appel reçu, dernier SMS et échecs récents. */
function missedCallHealth(db, account, at = now()) {
  const mode = providers.providerMode().sms;
  const lastCall = db.prepare(`SELECT created_at FROM events WHERE account_id=? AND type='appel' ORDER BY id DESC LIMIT 1`).get(account.id);
  const lastSms = db.prepare(`SELECT status, sent_at, scheduled_at, error, to_addr, attempts FROM messages WHERE account_id=? AND kind='appel' ORDER BY id DESC LIMIT 1`).get(account.id);
  const fails = db.prepare(`SELECT COUNT(*) n FROM messages WHERE account_id=? AND kind='appel' AND status='echec' AND created_at>=?`).get(account.id, U.iso(U.addDays(at, -7))).n;
  const enabled = settingsOf(account).appel.enabled;
  let level = 'ok', text = 'Opérationnel : chaque appel manqué reçoit un SMS en moins d\'une minute.';
  if (!enabled) { level = 'off'; text = 'Désactivé dans Réglages.'; }
  else if (mode === 'simulation') { level = 'warn'; text = 'Mode simulation : aucun SMS réel ne part tant que le fournisseur SMS n\'est pas branché.'; }
  else if (fails) { level = 'err'; text = `${fails} SMS non parti${fails > 1 ? 's' : ''} ces 7 derniers jours : vous avez été prévenu à chaque fois pour rappeler.`; }
  else if (!lastCall) { level = 'warn'; text = 'Aucun appel manqué reçu pour l\'instant : faites un test avec le bouton ci-dessous.'; }
  return { enabled, mode, level, text, lastCall: lastCall && lastCall.created_at, lastSms, fails };
}

/**
 * Demande d'avis à tous les anciens clients (chantier terminé, jamais sollicités depuis un an), sans tri :
 * les règles de Google interdisent de ne viser que les clients satisfaits. Envois étalés (perDay par jour).
 */
function reviewCandidates(db, account, at = now()) {
  const since = U.iso(U.addDays(at, -365));
  const rows = db.prepare(`SELECT * FROM leads WHERE account_id=? AND status='termine' AND (review_requested_at IS NULL OR review_requested_at<?) AND review_clicked_at IS NULL ORDER BY COALESCE(completed_at, created_at) DESC`).all(account.id, since);
  const seen = new Set(), out = [];
  for (const l of rows) {
    const keys = [l.email && `e:${l.email.toLowerCase()}`, l.phone && `p:${l.phone}`].filter(Boolean);
    if (!keys.length || keys.some((k) => seen.has(k))) continue;
    const okEmail = l.email && !isOptedOut(db, l, 'email');
    const okSms = l.phone && U.isMobile(l.phone) && !isOptedOut(db, l, 'sms');
    if (!okEmail && !okSms) continue;
    if (reviewAskedRecently(db, account, l, at)) continue;
    keys.forEach((k) => seen.add(k));
    out.push(l);
  }
  return out;
}
function reviewCampaign(db, account, { perDay = 10, at = now() } = {}) {
  const s = settingsOf(account).avis;
  if (!account.google_review_url) return { sent: 0, error: "Ajoutez d'abord votre lien d'avis Google dans Réglages." };
  if (!s.enabled) return { sent: 0, error: "Les demandes d'avis sont désactivées dans Réglages." };
  const list = reviewCandidates(db, account, at);
  const per = Math.min(50, Math.max(1, Number(perDay) || 10));
  let sent = 0;
  list.forEach((l, i) => {
    const from = U.addDays(at, Math.floor(i / per));
    if (scheduleReview(db, account, l, from)) { sent++; logEvent(db, account.id, l.id, 'avis', `Demande d'avis programmée (ancien client), le ${U.frDate(U.iso(from), false)}`); }
  });
  return { sent, days: Math.ceil(list.length / per) };
}

// ---------- Statistiques et bilan mensuel ----------
function stats(db, accountId, from, to) {
  const q = (sql, ...a) => db.prepare(sql).get(accountId, ...a);
  const f = U.iso(from), t = U.iso(to);
  const demandes = q("SELECT COUNT(*) n FROM leads WHERE account_id=? AND created_at>=? AND created_at<? AND source<>'import'", f, t).n; // les contacts importés ne sont pas des demandes du mois
  const devis = q('SELECT COUNT(*) n FROM leads WHERE account_id=? AND quote_sent_at>=? AND quote_sent_at<?', f, t).n;
  const signes = q(`SELECT COUNT(*) n, COALESCE(SUM(quote_amount),0) ca FROM leads WHERE account_id=? AND status IN ('accepte','termine') AND decided_at>=? AND decided_at<?`, f, t);
  const signesApresRelance = q(`SELECT COUNT(*) n, COALESCE(SUM(quote_amount),0) ca FROM leads l WHERE account_id=? AND status IN ('accepte','termine') AND decided_at>=? AND decided_at<?
     AND EXISTS (SELECT 1 FROM messages m WHERE m.lead_id=l.id AND m.kind LIKE 'relance%' AND m.status IN ('envoye','simule') AND m.sent_at < l.decided_at)`, f, t);
  const sent = (k) => q(`SELECT COUNT(*) n FROM messages WHERE account_id=? AND kind LIKE ? AND status IN ('envoye','simule') AND sent_at>=? AND sent_at<?`, k, f, t).n;
  const relancesDevis = q(`SELECT COUNT(DISTINCT lead_id) n FROM messages WHERE account_id=? AND kind LIKE 'relance%' AND status IN ('envoye','simule') AND sent_at>=? AND sent_at<?`, f, t).n;
  const clics = q('SELECT COUNT(*) n FROM leads WHERE account_id=? AND review_clicked_at>=? AND review_clicked_at<?', f, t).n;
  const appels = q(`SELECT COUNT(*) n FROM events WHERE account_id=? AND type='appel' AND created_at>=? AND created_at<?`, f, t).n;
  // Ce qu'Ouvrago a rapporté : chantiers signés après une relance (message ou appel de relance) ou venus d'un appel manqué rattrapé.
  const relanceBefore = `EXISTS (SELECT 1 FROM messages m WHERE m.lead_id=l.id AND m.kind LIKE 'relance%' AND m.status IN ('envoye','simule') AND m.sent_at < l.decided_at)
     OR EXISTS (SELECT 1 FROM events e WHERE e.lead_id=l.id AND e.type='appel_relance' AND e.created_at <= l.decided_at)`;
  const signedAppel = q(`SELECT COUNT(*) n, COALESCE(SUM(quote_amount),0) ca FROM leads l WHERE account_id=? AND source='appel' AND status IN ('accepte','termine') AND decided_at>=? AND decided_at<?`, f, t);
  const ouvrago = q(`SELECT COUNT(*) n, COALESCE(SUM(quote_amount),0) ca FROM leads l WHERE account_id=? AND status IN ('accepte','termine') AND decided_at>=? AND decided_at<?
     AND (source='appel' OR ${relanceBefore})`, f, t);
  const montantRelance = q(`SELECT COALESCE(SUM(quote_amount),0) s FROM leads WHERE account_id=? AND id IN (SELECT lead_id FROM messages WHERE kind LIKE 'relance%' AND status IN ('envoye','simule') AND sent_at>=? AND sent_at<?)`, f, t).s;
  const appelsRelance = q(`SELECT COUNT(DISTINCT lead_id) n FROM events WHERE account_id=? AND type='appel_relance' AND created_at>=? AND created_at<?`, f, t).n;
  const appelsSuivis = q(`SELECT COUNT(*) n FROM leads WHERE account_id=? AND source='appel' AND created_at>=? AND created_at<? AND (status<>'nouveau' OR COALESCE(message,'')<>'' OR COALESCE(work_type,'')<>'')`, f, t).n;
  const enJeu = q(`SELECT COUNT(*) n, COALESCE(SUM(quote_amount),0) s FROM leads WHERE account_id=? AND status='devis_envoye' AND quote_sent_at<?`, t);
  return {
    caOuvrago: ouvrago.ca, signesOuvrago: ouvrago.n, caAppels: signedAppel.ca, signesAppels: signedAppel.n, montantRelance, appelsRelance, appelsSuivis,
    enJeu: enJeu.n, enJeuMontant: enJeu.s,
    demandes, devis, signes: signes.n, ca: signes.ca, signesApresRelance: signesApresRelance.n, caApresRelance: signesApresRelance.ca,
    relances: sent('relance%'), devisRelances: relancesDevis, avisDemandes: sent('avis'), avisClics: clics, appels, smsAppel: sent('appel'),
    taux: devis ? Math.round((signes.n / devis) * 100) : 0,
  };
}
function monthRange(ym) { // 'AAAA-MM' -> bornes en heure de Bruxelles/Paris (approx. via UTC+0 minuit local)
  const [y, m] = ym.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1)), end = new Date(Date.UTC(y, m, 1));
  const off = (d) => { const p = U.parisParts(d); return (p.h || 24) % 24; };
  return [new Date(start.getTime() - off(start) * 3600000), new Date(end.getTime() - off(end) * 3600000)];
}
const currentMonth = (d = now()) => { const p = U.parisParts(d); return `${p.y}-${String(p.m).padStart(2, '0')}`; };
const prevMonth = (ym) => { let [y, m] = ym.split('-').map(Number); m--; if (!m) { m = 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; };
const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); };

/** Combien de fois l'abonnement est remboursé par ce qu'Ouvrago a rapporté (null si rien à comparer). */
function paybackTimes(account, st) {
  const price = Number(account.monthly_price) || 0;
  return price > 0 && st.caOuvrago > 0 ? Math.floor(st.caOuvrago / price) : null;
}
function reportText(account, st, ym) {
  const x = paybackTimes(account, st);
  const lead = st.caOuvrago > 0
    ? `Ce qu'Ouvrago vous a rapporté : ${U.euros(st.caOuvrago)} de chantiers signés (${st.signesOuvrago} devis)${x >= 1 ? `, soit ${x} fois le prix de votre abonnement` : ''}.\n\n`
    : st.enJeuMontant > 0 ? `Pas encore de devis signé grâce aux relances ce mois-ci, mais ${U.euros(st.enJeuMontant)} de devis sont toujours en jeu et relancés pour vous.\n\n` : '';
  const pl = (n, one, many) => `${n} ${n > 1 ? many : one}`;
  return `Bonjour ${(account.owner_name || '').split(' ')[0]},\n\nVoici votre bilan pour ${monthLabel(ym)}.\n\n${lead}` +
    `En euros :\n• ${U.euros(st.caApresRelance) || '0 €'} signés après une relance (${pl(st.signesApresRelance, 'devis', 'devis')})\n` +
    `• ${U.euros(st.caAppels) || '0 €'} signés par des clients qui avaient appelé sans réponse (${pl(st.signesAppels, 'devis', 'devis')})\n` +
    `• ${U.euros(st.montantRelance) || '0 €'} de devis relancés automatiquement (${pl(st.devisRelances, 'devis', 'devis')}, ${pl(st.relances, 'message', 'messages')})\n` +
    `• ${U.euros(st.enJeuMontant) || '0 €'} de devis encore en attente de réponse (${pl(st.enJeu, 'devis', 'devis')})\n\n` +
    `Votre mois :\n• ${pl(st.demandes, 'nouvelle demande', 'nouvelles demandes')}\n• ${pl(st.appels, 'appel manqué rattrapé', 'appels manqués rattrapés')} par SMS${st.appelsSuivis ? `, dont ${st.appelsSuivis} devenu${st.appelsSuivis > 1 ? 's' : ''} une vraie demande` : ''}\n` +
    `• ${pl(st.devis, 'devis envoyé', 'devis envoyés')}, ${pl(st.signes, 'devis signé', 'devis signés')} pour ${U.euros(st.ca) || '0 €'}\n` +
    `${st.appelsRelance ? `• ${pl(st.appelsRelance, 'client rappelé', 'clients rappelés')} après une relance\n` : ''}` +
    `• ${pl(st.avisDemandes, "demande d'avis Google", "demandes d'avis Google")}, ${pl(st.avisClics, 'client est allé', 'clients sont allés')} sur Google\n\n` +
    `Rapport détaillé : ${BASE()}/app/rapport?mois=${ym}\n\nBonne continuation !`;
}

function monthlyReports(db, at = now()) {
  const p = U.parisParts(at);
  if (p.d !== 1 || p.h < 9) return 0;
  const ym = currentMonth(at), prev = prevMonth(ym);
  let n = 0;
  for (const a of db.prepare(`SELECT * FROM accounts WHERE active=1 AND is_admin=0 AND COALESCE(is_demo,0)=0 AND (last_report_month IS NULL OR last_report_month<>?)`).all(ym)) {
    db.prepare('UPDATE accounts SET last_report_month=? WHERE id=?').run(ym, a.id);
    if (!settingsOf(a).rapport.enabled || !a.email) continue;
    const [f, t] = monthRange(prev);
    const st = stats(db, a.id, f, t);
    const text = reportText(a, st, prev);
    db.prepare(`INSERT INTO messages (account_id, kind, channel, to_addr, subject, body, html, respect_window, scheduled_at, created_at) VALUES (?,?,?,?,?,?,?,0,?,?)`)
      .run(a.id, 'rapport', 'email', a.email, `Votre bilan de ${monthLabel(prev)}${st.caOuvrago > 0 ? ` : ${U.euros(st.caOuvrago)} signés grâce à Ouvrago` : ''}`, text, emailHtml(a, text, { buttons: [{ label: 'Voir le rapport', href: `${BASE()}/app/rapport?mois=${prev}`, primary: true }] }), U.iso(at), U.iso(at));
    n++;
  }
  return n;
}

// ---------- Envoi des messages arrivés à échéance ----------
// Panne du fournisseur ou du réseau : nouveaux essais après 2 min, 10 min, 30 min, 1 h, 2 h, 4 h, 6 h et 10 h, soit environ 24 h.
const RETRY_MINUTES = [2, 10, 30, 60, 120, 240, 360, 600];
const BAD_EMAIL = 'adresse e-mail refusée';
/** Erreur passagère ? Codes 429 et 5xx du fournisseur, ou panne réseau. Un 4xx (numéro invalide, plus de crédits…) est définitif. */
function isTransient(e) {
  const msg = String(e && e.message || '');
  if (/^Plafond/.test(msg)) return false;
  const code = msg.match(/\b(?:SMS|e-mail|Twilio)\s*(\d{3})\b/i) || msg.match(/^\S+ (\d{3}):/);
  if (code) return code[1] === '429' || code[1][0] === '5' || (/e-mail/i.test(msg) && ['401', '402', '403'].includes(code[1])); // e-mail : clé ou quota du jour, ça se répare dans la journée
  return true;
}

const WHAT = { devis: 'votre devis', accord: 'la copie du devis accepté', acompte: "la demande d'acompte", retractation: "l'accusé de réception de sa rétractation", confirmation: "l'accusé de réception de sa demande", visite: 'la confirmation de sa visite', rappel_visite: 'le rappel de sa visite', intervention: 'la date de son chantier', rappel_intervention: 'le rappel de son chantier', avis: "la demande d'avis", avis_relance: "le rappel d'avis", entretien: "le rappel d'entretien", attestation: "son attestation d'entretien", appel: 'le SMS après son appel' };
const whatOf = (kind) => WHAT[kind] || (kind.startsWith('relance') ? 'la relance de votre devis' : (KINDS[kind] || kind).toLowerCase());
const whoOf = (lead) => [lead.first_name, lead.last_name].filter(Boolean).join(' ') || U.displayPhone(lead.phone) || lead.email || 'Votre client';

/** Un message au client a échoué pour de bon. L'artisan est prévenu, sauf si le client l'a reçu (ou va le recevoir) par l'autre canal. */
function alertFailure(db, account, lead, m) {
  if (account.is_demo) return;
  if (m.kind === 'appel') {
    notifyArtisan(db, account, lead.id, `⚠️ SMS non parti : rappelez le ${U.displayPhone(m.to_addr)}`,
      `Le SMS automatique après l'appel manqué du ${U.displayPhone(m.to_addr)} n'a pas pu partir : ${D.reason(m.error)}.\nRappelez ce client vous-même dès que possible, ou écrivez-lui par WhatsApp depuis sa fiche.`);
    return;
  }
  const other = db.prepare(`SELECT 1 FROM messages WHERE lead_id=? AND kind=? AND id<>? AND status IN ('envoye','simule','en_attente') AND julianday(created_at)>=julianday(?)-0.001 LIMIT 1`).get(lead.id, m.kind, m.id, m.created_at);
  if (other) return;
  // Beaucoup d'échecs le même jour (SMS à l'arrêt, campagne d'avis) : une seule alerte groupée, le détail est sur le tableau de bord.
  const urgent = /^(devis|visite|rappel_visite|intervention|rappel_intervention)$/.test(m.kind);
  const today = db.prepare(`SELECT COUNT(*) n FROM messages WHERE account_id=? AND kind='notif' AND channel='email' AND subject LIKE '⚠️%' AND created_at>=?`).get(account.id, U.iso(U.addHours(now(), -24))).n;
  if (!urgent && today > 5) return;
  if (!urgent && today === 5) return notifyArtisan(db, account, null, '⚠️ Plusieurs messages ne partent pas', `Plusieurs clients n'ont pas reçu leur message : ${D.reason(m.error, m.channel)}.\nLa liste est sur votre tableau de bord, avec un bouton WhatsApp pour chaque client.`);
  const wa = U.isMobile(lead.phone || '');
  notifyArtisan(db, account, lead.id, `⚠️ ${whoOf(lead)} n'a pas reçu ${whatOf(m.kind)}`,
    `${whoOf(lead)} n'a pas reçu ${whatOf(m.kind)} : ${D.reason(m.error, m.channel)}.\n${wa ? 'Sur sa fiche, le bouton WhatsApp ouvre le message déjà écrit : il ne reste qu\'à l\'envoyer.' : lead.phone ? `Appelez-le au ${U.displayPhone(lead.phone)}.` : 'Vérifiez son adresse e-mail sur sa fiche.'}`);
}

/** Plus de crédits SMS : tous les artisans sont concernés, l'administrateur est prévenu (une fois par jour). */
function smsStopped(db, error, at) {
  D.setSmsDown(db, at);
  const day = U.iso(at).slice(0, 10);
  if (D.config(db, 'sms_down_alert') === day) return;
  D.setConfig(db, 'sms_down_alert', day);
  const admin = db.prepare('SELECT * FROM accounts WHERE is_admin=1 ORDER BY id LIMIT 1').get();
  if (admin) notifyArtisan(db, admin, null, '⚠️ Les SMS ne partent plus : crédits épuisés', `Le fournisseur SMS refuse les envois (${String(error).slice(0, 150)}).\nTant que des crédits n'ont pas été achetés chez Brevo, aucun client ne reçoit de SMS. Les e-mails partent normalement et les artisans voient ce qui n'est pas arrivé.`);
}

/** Plafond mensuel de SMS. Les SMS après appel manqué gardent une petite réserve : c'est le message le plus utile. */
function checkSmsCap(db, account, m, parts, at) {
  const cap = D.smsCap(account), ym = currentMonth(at);
  const used = D.smsUsed(db, account.id, ...monthRange(ym));
  const room = m.kind === 'appel' && cap > 0 ? Math.ceil(cap * 1.2) : cap;
  if (used + parts <= room) return;
  if (account.sms_cap_alert !== ym) {
    db.prepare('UPDATE accounts SET sms_cap_alert=? WHERE id=?').run(ym, account.id);
    notifyArtisan(db, account, null, `Plafond de SMS atteint (${used} ce mois-ci)`, `Vous avez utilisé ${used} SMS sur ${cap} ce mois-ci. Jusqu'au 1er du mois prochain, vos clients reçoivent leurs messages par e-mail seulement. Ceux qui n'ont pas d'e-mail apparaissent sur votre tableau de bord, avec un bouton WhatsApp.\nBesoin de plus de SMS ? Répondez à ce message.`);
  }
  throw new Error(`Plafond de SMS atteint (${used} sur ${cap})`);
}

/**
 * Écart minimum entre deux relances différentes (ou entre la demande d'avis et son rappel) : après une coupure,
 * elles repartent une par une au lieu d'arriver toutes les trois dans la même minute. Renvoie la nouvelle date, ou null.
 */
function spacedFrom(db, account, m, at) {
  const s = settingsOf(account);
  let gap = 0;
  if (m.kind.startsWith('relance')) {
    const d = (s.relances.days || []).slice(0, 3).map(Number);
    gap = Math.min(3, ...d.slice(1).map((x, i) => x - d[i]).filter((x) => x > 0));
  } else if (m.kind === 'avis_relance') gap = Math.min(3, Number(s.avis.reminder_days) || 0);
  if (!(gap > 0)) return null;
  const last = db.prepare(`SELECT sent_at FROM messages WHERE lead_id=? AND kind LIKE ? AND kind<>? AND status IN ('envoye','simule') ORDER BY sent_at DESC LIMIT 1`).get(m.lead_id, m.kind.startsWith('relance') ? 'relance%' : 'avis%', m.kind);
  if (!last || !last.sent_at || new Date(last.sent_at) < U.addDays(at, -gap / 2)) return null;
  return U.nextAllowed(U.addDays(last.sent_at, gap), s.window);
}

/** Message devenu inutile au moment de partir ? Renvoie la raison, ou null. */
function outdated(db, m, lead, at) {
  if (!lead) return null;
  const late = (h) => new Date(m.created_at) < U.addHours(at, -h);
  if (m.kind.startsWith('relance') && lead.status !== 'devis_envoye') return 'devis plus en attente';
  if (m.kind.startsWith('relance') && lead.answered_at) return "le client a répondu à l'artisan";
  if (m.kind.startsWith('relance') && QV.isExpired(QV.latest(db, lead), at)) return 'devis expiré';
  if (m.kind === 'avis_relance' && lead.review_clicked_at) return 'avis déjà cliqué';
  if (/^(rappel_)?visite$/.test(m.kind) && (!lead.visit_at || new Date(lead.visit_at) <= at || ['refuse', 'perdu', 'termine'].includes(lead.status))) return 'visite passée ou annulée';
  if (/^(rappel_)?intervention$/.test(m.kind) && (!lead.job_at || new Date(lead.job_at) <= at || ['refuse', 'perdu', 'termine'].includes(lead.status))) return 'chantier passé ou annulé';
  if (m.kind === 'confirmation' && late(72)) return 'trop tard';
  return null;
}

const sending = new WeakMap(); // messages en cours d'envoi, par base : le même ne part jamais deux fois
/** Envoie un message arrivé à échéance. Renvoie true s'il est parti. */
async function sendOne(db, m, at = now()) {
  if (!sending.has(db)) sending.set(db, new Set());
  const busy = sending.get(db);
  if (busy.has(m.id)) return false;
  busy.add(m.id);
  try { return await attempt(db, m, at); } finally { busy.delete(m.id); }
}
async function attempt(db, m, at) {
  m = db.prepare('SELECT * FROM messages WHERE id=?').get(m.id);
  if (!m || m.status !== 'en_attente') return false; // annulé ou déjà parti entre-temps
  const account = db.prepare('SELECT * FROM accounts WHERE id=?').get(m.account_id);
  const lead = m.lead_id ? getLead(db, m.lead_id) : null;
  const client = lead && m.kind !== 'notif';
  const cancel = (why) => { db.prepare(`UPDATE messages SET status='annule', error=? WHERE id=?`).run(why, m.id); return false; };
  const postpone = (d) => { db.prepare('UPDATE messages SET scheduled_at=? WHERE id=?').run(U.iso(d), m.id); return false; };
  // « compte » : e-mail d'Ouvrago à l'artisan (inscription bien reçue…), même si son compte n'est pas encore ouvert.
  if (!account || (!account.active && m.kind !== 'compte')) return cancel('compte suspendu');
  if (client && COMMERCIAL.test(m.kind) && isOptedOut(db, lead, m.channel)) return cancel('désinscrit');
  if (client && m.channel === 'email' && lead.email_bad && lead.email_bad === m.to_addr) return cancel(BAD_EMAIL);
  const why = client && outdated(db, m, lead, at);
  if (why) return cancel(why);
  if (m.respect_window) {
    const s = settingsOf(account);
    if (!U.inWindow(at, s.window)) return postpone(U.nextAllowed(at, s.window));
  }
  const later = client && spacedFrom(db, account, m, at);
  if (later) return postpone(later);
  // Rappel « demain » rattrapé le jour même (coupure, nouvel essai).
  const day = (d) => { const p = U.parisParts(new Date(d)); return `${p.y}-${p.m}-${p.d}`; };
  const event = m.kind === 'rappel_visite' ? lead?.visit_at : m.kind === 'rappel_intervention' ? lead?.job_at : null;
  if (event && day(event) === day(at)) { replaceTomorrow(db, m.id, " aujourd'hui, ", ' vandaag '); m = db.prepare('SELECT * FROM messages WHERE id=?').get(m.id); }

  try {
    const parts = m.channel === 'sms' ? D.smsParts(m.body) : null;
    const real = !account.is_demo && (m.channel !== 'sms' || providers.providerMode().sms !== 'simulation');
    if (m.channel === 'sms' && real && !account.is_admin) checkSmsCap(db, account, m, parts, at);
    const res = account.is_demo ? { simulated: true } // un compte démo n'envoie jamais rien pour de vrai
      : m.channel === 'sms' ? await providers.sendSms(account, m.to_addr, m.body, { marketing: COMMERCIAL.test(m.kind) })
      : await providers.sendEmail(m.kind === 'compte' ? require('./accountmail').sender(db) : account, { to: m.to_addr, subject: m.subject, html: m.html || `<pre>${U.esc(m.body)}</pre>`, text: m.body, attachments: await attachmentsOf(db, m) });
    db.prepare('UPDATE messages SET status=?, sent_at=?, provider_id=?, sms_parts=?, error=NULL WHERE id=?').run(res.simulated ? 'simule' : 'envoye', U.iso(at), res.id || null, parts, m.id);
    if (m.channel === 'sms' && !res.simulated) D.setSmsDown(db, null);
    if (client) logEvent(db, account.id, lead.id, 'message', `${KINDS[m.kind] || m.kind} (${m.channel === 'sms' ? 'SMS' : 'e-mail'})${res.simulated ? ' [simulation]' : ''}`);
    if (client && m.kind === 'entretien') nextMaintenance(db, account, lead, at);
    return true;
  } catch (e) {
    const tries = (m.attempts || 0) + 1, error = String(e && e.message || e).slice(0, 500);
    // Le SMS après appel manqué n'a de sens que tout de suite : on abandonne au bout de 40 minutes et l'artisan rappelle.
    const max = m.kind === 'appel' ? 3 : RETRY_MINUTES.length;
    if (tries <= max && isTransient(e)) {
      let next = U.addHours(at, RETRY_MINUTES[tries - 1] / 60);
      if (client && m.channel === 'sms') next = U.nextAllowed(next, { start: 8, end: 21, allDays: true }); // pas de SMS au client en pleine nuit
      db.prepare('UPDATE messages SET attempts=?, scheduled_at=?, error=? WHERE id=?').run(tries, U.iso(next), `Essai ${tries} raté : ${error.slice(0, 300)}`, m.id);
      return false;
    }
    db.prepare(`UPDATE messages SET status='echec', attempts=?, error=? WHERE id=?`).run(tries, error, m.id);
    if (m.channel === 'sms' && D.isCreditError(error)) smsStopped(db, error, at);
    if (!client) return false;
    logEvent(db, account.id, lead.id, 'erreur', `${KINDS[m.kind] || m.kind} non reçu par ${D.chan(m.channel)} : ${D.reason(error, m.channel)}`);
    // Demande d'avis : si le SMS ne part pas (crédits SMS épuisés…), on la fait partir par e-mail.
    if (m.channel === 'sms' && m.kind.startsWith('avis') && lead.email
      && !db.prepare(`SELECT 1 FROM messages WHERE lead_id=? AND kind=? AND channel='email' AND status<>'annule'`).get(lead.id, m.kind)
      && schedule(db, account, lead, m.kind, 'email', at, { tplKey: 'avis' })) {
      logEvent(db, account.id, lead.id, 'message', "SMS impossible : la demande d'avis part par e-mail");
    }
    if (m.kind === 'entretien') nextMaintenance(db, account, lead, at);
    alertFailure(db, account, lead, { ...m, error });
    return false;
  }
}
/** Rappel d'entretien traité : on programme celui de l'année suivante (une fois par client). */
function nextMaintenance(db, account, lead, at) {
  if (!db.prepare(`SELECT 1 FROM messages WHERE lead_id=? AND kind='entretien' AND status='en_attente'`).get(lead.id)) scheduleMaintenance(db, account, getLead(db, lead.id), at, null, { force: true });
}

let running = false;
async function processDue(db, at = now()) {
  if (running) return 0;
  running = true;
  let n = 0;
  try {
    monthlyReports(db, at);
    callDigests(db, at);
    // Les comptes de démonstration disparaissent au bout de 24 h.
    db.prepare('DELETE FROM accounts WHERE is_demo=1 AND created_at<=?').run(U.iso(U.addHours(at, -24)));
    const due = db.prepare(`SELECT id FROM messages WHERE status='en_attente' AND scheduled_at<=? ORDER BY scheduled_at, id LIMIT 100`).all(U.iso(at));
    for (const m of due) if (await sendOne(db, m, at)) n++;
    require('./health').beat(); // passage complet : lu par la surveillance
  } finally { running = false; }
  return n;
}

/** Pièces jointes d'un e-mail : la copie figée du devis (PDF), et le fichier d'origine s'il a été fait ailleurs. */
async function attachmentsOf(db, m) {
  const { version } = Q.json(m.attach, {});
  if (!version) return [];
  try { return await require('./quotepdf').attachments(db, version); } catch (e) {
    console.error('[devis PDF]', e); // l'e-mail part quand même : le devis reste accessible par son lien
    return [];
  }
}
/** Envoie tout de suite les messages de ce client et dit ce qui s'est vraiment passé (10 secondes d'attente au maximum). */
async function deliver(db, leadId, kinds, { wait = 10000 } = {}) {
  const due = db.prepare(`SELECT id FROM messages WHERE lead_id=? AND status='en_attente' AND scheduled_at<=? AND kind IN (${kinds.map(() => '?').join(',')}) ORDER BY id`).all(leadId, U.iso(now()), ...kinds);
  let timer;
  const work = (async () => { for (const m of due) await sendOne(db, m); })();
  work.catch((e) => console.error('[envoi]', e));
  await Promise.race([work, new Promise((ok) => { timer = setTimeout(ok, wait); })]);
  clearTimeout(timer);
  processDue(db).catch(() => {}); // les alertes à l'artisan et le reste
  return D.outcome(db, leadId, kinds);
}

// ---------- E-mails refusés après l'envoi (adresse inexistante, boîte pleine, courrier indésirable) ----------
const EMAIL_EVENTS = { hardbounce: "cette adresse e-mail n'existe pas", hardbounces: "cette adresse e-mail n'existe pas", invalid: 'cette adresse e-mail est incorrecte', invalidemail: 'cette adresse e-mail est incorrecte',
  blocked: 'la messagerie du client bloque nos e-mails', softbounce: 'la boîte e-mail du client est pleine ou indisponible', softbounces: 'la boîte e-mail du client est pleine ou indisponible', spam: 'le client a classé le message en indésirable', complaint: 'le client a classé le message en indésirable' };
/** Un événement Brevo sur un e-mail déjà parti. Renvoie true s'il change quelque chose. */
function emailRefused(db, ev) {
  const type = String(ev.event || '').toLowerCase().replace(/[^a-z]/g, '');
  const why = EMAIL_EVENTS[type];
  const id = String(ev.messageId || ev['message-id'] || '').replace(/[<>]/g, '');
  if (!why || !id) return false;
  const m = db.prepare(`SELECT * FROM messages WHERE provider_id IN (?,?) AND channel='email'`).get(id, `<${id}>`);
  if (!m || m.status !== 'envoye') return false;
  const account = db.prepare('SELECT * FROM accounts WHERE id=?').get(m.account_id);
  const lead = m.lead_id ? getLead(db, m.lead_id) : null;
  const client = lead && m.kind !== 'notif';
  if (/^(spam|complaint)$/.test(type)) { // le message est bien arrivé, mais le client n'en veut plus
    if (!client || lead.opt_out_email) return false;
    db.prepare('INSERT INTO opt_outs (email, account_id, created_at) VALUES (?,?,?)').run(m.to_addr.toLowerCase(), account.id, U.iso(now()));
    applyOptOut(db, [lead], 'email', 'désinscription', 'E-mail classé en indésirable : plus de relance par e-mail');
    return true;
  }
  const error = `Refusé : ${why}`;
  db.prepare(`UPDATE messages SET status='echec', error=? WHERE id=?`).run(error, m.id);
  if (!client) return true;
  logEvent(db, account.id, lead.id, 'erreur', `${KINDS[m.kind] || m.kind} non reçu par e-mail : ${why} (${m.to_addr})`);
  const known = lead.email_bad === m.to_addr;
  if (!/^softbounces?$/.test(type)) {
    if (lead.email === m.to_addr) updateLead(db, lead.id, { email_bad: m.to_addr });
    db.prepare(`UPDATE messages SET status='annule', error=? WHERE lead_id=? AND channel='email' AND to_addr=? AND status='en_attente' AND kind<>'notif'`).run(BAD_EMAIL, lead.id, m.to_addr);
    if (!known && !account.is_demo) notifyArtisan(db, account, lead.id, `⚠️ E-mail refusé : ${whoOf(lead)} n'a pas reçu ${whatOf(m.kind)}`,
      `L'e-mail envoyé à ${m.to_addr} n'est pas arrivé : ${why}.\nDemandez la bonne adresse au client${lead.phone ? ` (${U.displayPhone(lead.phone)})` : ''} et corrigez-la sur sa fiche : les prochains messages repartiront tout seuls.`);
  } else alertFailure(db, account, lead, { ...m, error });
  return true;
}
async function pollEmailEvents(db) {
  let n = 0;
  for (const ev of await providers.emailEvents()) if (emailRefused(db, ev)) n++;
  return n;
}

function startScheduler(db, everyMs = 60000) {
  const tick = () => processDue(db).catch((e) => console.error('[planificateur]', e));
  require('./health').started();
  setTimeout(tick, 3000);
  // Adresses refusées par la messagerie du client : Brevo ne le sait qu'après l'envoi, on lui demande tous les quarts d'heure.
  const bounces = () => pollEmailEvents(db).catch((e) => console.error('[e-mails refusés]', e.message));
  setTimeout(bounces, 30000).unref();
  setInterval(bounces, 15 * 60000).unref();
  return setInterval(tick, everyMs);
}

module.exports = { refuseVisit, paybackTimes, callList, callOutcome, callDigests, CALL_WHY, missedCallHealth, reviewCandidates, reviewCampaign, isTransient, scheduleReview, reviewAskedRecently, schedule, setJob, jobLabel, getLead, sendQuote, backToAccepted, withdraw, quoteViewed, setVisit, scheduleVisitMessages, notifyArtisan, createLead, setStatus, scheduleMaintenance, addMonths, clientChoice, missedCall, optOutPhone, optOutLead, isOptedOut, COMMERCIAL, noContact, clientAnswered, resumeRelances, relanceState, contactChanged, deliver, emailRefused, pollEmailEvents, processDue, startScheduler, stats, monthRange, currentMonth, prevMonth, monthLabel, reportText, monthlyReports, logEvent, updateLead, getLead, settingsOf, schedule, varsFor, fill, emailHtml, BASE, siteUrl };
