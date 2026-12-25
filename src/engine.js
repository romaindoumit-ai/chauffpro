// Le « moteur » : création des demandes, relances, avis, appels manqués, envois programmés.
const U = require('./util');
const { mergeSettings, KINDS, STATUSES } = require('./defaults');
const providers = require('./providers');
const V = require('./visits');
const I = require('./i18n');
const QV = require('./quoteversions');
const Q = require('./quotes');
const QT = require('./quotetext');

const BASE = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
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
  const nl = lang === 'nl' ? '&lang=nl' : '';
  return {
    prenom: lead.first_name || '', nom: lead.last_name || '',
    entreprise: account.company_name, artisan: (account.owner_name || account.company_name || '').split(' ')[0],
    tel: U.displayPhone(account.phone), travaux: lead.work_type ? I.workLabel(lead.work_type, lang) : I.t(lang)('your_work'),
    ref: lead.quote_ref ? `n°${lead.quote_ref}` : '', montant: amount, montant_txt: amount ? `, ${amount}` : '',
    lien: lead.token ? `${BASE()}/c/${lead.token}` : '',
    lien_avis: lead.token ? `${BASE()}/avis/${lead.token}` : account.google_review_url || '',
    lien_rdv: `${BASE()}/rdv/${account.slug}${lead.token ? `?l=${lead.token}${nl}` : ''}`,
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

function isOptedOut(db, lead, channel) {
  if (channel === 'sms') {
    if (lead.opt_out_sms) return true;
    return !!db.prepare('SELECT 1 FROM opt_outs WHERE phone = ? LIMIT 1').get(lead.phone || '-');
  }
  if (lead.opt_out_email) return true;
  return !!db.prepare('SELECT 1 FROM opt_outs WHERE email = ? LIMIT 1').get((lead.email || '-').toLowerCase());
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
    if (!to || !U.isMobile(to) || isOptedOut(db, lead, 'sms')) return null;
    body = fill(t[`${tplKey || kind}_sms`], vars);
    if (/^(relance|avis|entretien)/.test(kind) && s.sms_footer) body += ` ${s.sms_footer}`;
  } else {
    to = lead.email;
    if (!to || isOptedOut(db, lead, 'email')) return null;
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

function createLead(db, account, data, { source = 'formulaire', notify = true, confirm = true } = {}) {
  const phone = U.normalizePhone(data.phone, account.country);
  const email = (data.email || '').trim().toLowerCase();
  const r = db.prepare(`INSERT INTO leads (account_id, first_name, last_name, phone, email, address, postal_code, city, work_type, message, preferred_slot, source, status, consent, token, created_at, updated_at, lang)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(account.id, (data.first_name || '').trim(), (data.last_name || '').trim(), phone, email,
    (data.address || '').trim(), (data.postal_code || '').trim(), (data.city || '').trim(), (data.work_type || '').trim(), (data.message || '').trim(),
    (data.preferred_slot || '').trim(), source, data.visit_at ? 'rdv' : data.status || 'nouveau', data.consent ? 1 : 0, U.token(), U.iso(now()), U.iso(now()), data.lang === 'nl' ? 'nl' : 'fr');
  if (data.visit_at) db.prepare('UPDATE leads SET visit_at=? WHERE id=?').run(data.visit_at, Number(r.lastInsertRowid));
  const lead = getLead(db, Number(r.lastInsertRowid));
  logEvent(db, account.id, lead.id, 'creation', `Demande reçue (${source})${lead.visit_at ? ` · visite réservée ${V.label(lead.visit_at, account)}` : ''}`);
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
    notifyArtisan(db, account, lead.id, lead.visit_at ? `📅 Visite réservée : ${who}, ${V.label(lead.visit_at, account)}` : `Nouvelle demande : ${who}`,
      `${lead.visit_at ? `Visite réservée : ${V.label(lead.visit_at, account)}\n` : ''}Nouvelle demande de ${who}${lead.city ? ' (' + lead.city + ')' : ''}.\nTravaux : ${lead.work_type || '-'}\nTél : ${U.displayPhone(lead.phone) || '-'}\nE-mail : ${lead.email || '-'}\n${lead.preferred_slot ? 'Disponibilités : ' + lead.preferred_slot + '\n' : ''}Message : ${lead.message || '-'}`);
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
function scheduleRelances(db, account, lead, from = now(), { skipPast = false } = {}) {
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
  if (skipPast && !kept && (s.days || []).length) plan('relance_1', now());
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
    if (s.confirmation.sms) schedule(db, account, lead, 'visite', 'sms', now(), { respectWindow: false });
    if (s.confirmation.email) schedule(db, account, lead, 'visite', 'email', now(), { respectWindow: false });
  }
  const v = U.parisParts(new Date(lead.visit_at));
  const r = reminderAt(lead.visit_at, s.window);
  if (r) fixTomorrow(db, schedule(db, account, lead, 'rappel_visite', 'sms', r.at, { respectWindow: false }), r.back);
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
  if (!msgId || back === 1) return;
  const m = db.prepare('SELECT body FROM messages WHERE id=?').get(msgId);
  if (m) db.prepare('UPDATE messages SET body=? WHERE id=?').run(m.body.replace(/ demain,? /gi, ' ').replace(/ morgen /gi, ' '), msgId);
}

/** L'artisan fixe, déplace ou annule une visite. */
function setVisit(db, account, leadId, iso, { notifyClient = true } = {}) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  updateLead(db, leadId, { visit_at: iso || null, ...(iso && ['nouveau', 'rdv'].includes(lead.status) ? { status: 'rdv' } : {}) });
  const fresh = getLead(db, leadId);
  scheduleVisitMessages(db, account, fresh, { confirmNow: !!iso && notifyClient });
  logEvent(db, account.id, leadId, 'visite', iso ? `Visite fixée : ${V.label(iso, account)}` : 'Visite annulée');
  return fresh;
}

/** L'artisan fixe la date du chantier : confirmation au client, puis rappel la veille. */
function setJob(db, account, leadId, iso, days = 1, { notifyClient = true } = {}) {
  const lead = getLead(db, leadId);
  if (!lead || lead.account_id !== account.id) throw new Error('Demande introuvable');
  updateLead(db, leadId, { job_at: iso || null, job_days: Math.min(60, Math.max(1, Number(days) || 1)), ...(iso && ['nouveau', 'rdv', 'devis_envoye'].includes(lead.status) ? { status: 'accepte', decided_at: U.iso(now()) } : {}) });
  if (iso && lead.status === 'devis_envoye') cancelPending(db, leadId, 'relance', 'chantier planifié');
  if (iso && lead.status === 'devis_envoye') QV.decide(db, lead, 'accepte', { by: 'artisan' }); // chantier planifié = accord donné de vive voix
  cancelPending(db, leadId, 'intervention', 'chantier modifié');
  cancelPending(db, leadId, 'rappel_intervention', 'chantier modifié');
  const fresh = getLead(db, leadId);
  if (iso) {
    const s = settingsOf(account);
    if (notifyClient) for (const ch of ['sms', 'email']) schedule(db, account, fresh, 'intervention', ch, now(), { respectWindow: false });
    const r = reminderAt(iso, s.window);
    if (r) fixTomorrow(db, schedule(db, account, fresh, 'rappel_intervention', 'sms', r.at, { respectWindow: false }), r.back);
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

/** Rappel d'entretien N mois après le chantier (puis chaque année tant que le client ne se désinscrit pas). */
function scheduleMaintenance(db, account, lead, from = now(), at = null) {
  const s = settingsOf(account).entretien;
  cancelPending(db, lead.id, 'entretien', 'replanifié');
  if (!s.enabled || !(Number(s.months) > 0)) return 0;
  // Un seul rappel en attente par client : on annule ceux d'anciennes fiches du même client.
  const others = db.prepare(`SELECT id FROM leads WHERE account_id=? AND id<>? AND ((phone<>'' AND phone=?) OR (email<>'' AND email=?))`).all(account.id, lead.id, lead.phone || '-', lead.email || '-');
  for (const o of others) cancelPending(db, o.id, 'entretien', 'remplacé par un chantier plus récent');
  const when = at ? new Date(at) : addMonths(from, Number(s.months)); // date précise (prochain entretien noté sur l'attestation) ou N mois après
  let n = 0;
  if (s.sms && schedule(db, account, lead, 'entretien', 'sms', when)) n++;
  if (s.email && schedule(db, account, lead, 'entretien', 'email', when)) n++;
  return n;
}
function addMonths(d, n) { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; }

/** Envoie au client le devis préparé dans l'appli (SMS + e-mail avec lien), puis lance les relances. */
function sendQuote(db, account, leadId) {
  const fresh = setStatus(db, account, leadId, 'devis_envoye');
  cancelPending(db, leadId, 'devis', 'nouvel envoi');
  const n = ['sms', 'email'].map((ch) => schedule(db, account, fresh, 'devis', ch, now(), { respectWindow: false, attach: { version: QV.latest(db, fresh).id } })).filter(Boolean).length;
  logEvent(db, account.id, leadId, 'devis', n ? `Devis ${fresh.quote_ref || ''} envoyé au client (${n} message(s))` : "Devis prêt, mais le client n'a ni mobile ni e-mail : envoyez-lui le lien vous-même");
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
  if (status === 'devis_envoye') { fields.quote_sent_at = sentAt ? U.iso(sentAt) : t; fields.decided_at = null; fields.client_response = null; fields.call_next_at = null; fields.call_done_at = null; fields.call_attempts = 0; }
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
  if (status === 'termine') {
    info = `${scheduleReview(db, account, fresh)} demande(s) d'avis programmée(s)`;
    const n = scheduleMaintenance(db, account, fresh);
    if (n) info += ` · rappel d'entretien dans ${settingsOf(account).entretien.months} mois`;
  }
  logEvent(db, account.id, leadId, 'statut', `Statut : ${(STATUSES[status] || { label: status }).label}${info ? ' · ' + info : ''}`);
  return getLead(db, leadId);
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
    updateLead(db, lead.id, { client_response: 'rappel' });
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
  notifyArtisan(db, account, lead.id, `Appel manqué : ${U.displayPhone(phone)}`, `Appel manqué du ${U.displayPhone(phone)}. ${id ? 'Un SMS avec le lien de prise de RDV lui a été envoyé.' : "Aucun SMS envoyé (numéro fixe ou désinscrit) : pensez à rappeler."}`);
  return { ok: true, leadId: lead.id, smsScheduled: !!id };
}

function optOutPhone(db, phoneRaw, accountId = null) {
  const phone = U.normalizePhone(phoneRaw);
  if (!phone) return 0;
  db.prepare('INSERT INTO opt_outs (phone, account_id, created_at) VALUES (?,?,?)').run(phone, accountId, U.iso(now()));
  const leads = db.prepare('SELECT id, account_id FROM leads WHERE phone=?').all(phone);
  for (const l of leads) {
    db.prepare('UPDATE leads SET opt_out_sms=1 WHERE id=?').run(l.id);
    db.prepare(`UPDATE messages SET status='annule', error='STOP' WHERE lead_id=? AND channel='sms' AND status='en_attente'`).run(l.id);
    logEvent(db, l.account_id, l.id, 'rgpd', 'Désinscription SMS (STOP)');
  }
  return leads.length;
}
function optOutEmail(db, lead) {
  if (!lead.email) return;
  db.prepare('INSERT INTO opt_outs (email, account_id, created_at) VALUES (?,?,?)').run(lead.email, lead.account_id, U.iso(now()));
  for (const l of db.prepare('SELECT id FROM leads WHERE email=?').all(lead.email)) {
    db.prepare('UPDATE leads SET opt_out_email=1 WHERE id=?').run(l.id);
    db.prepare(`UPDATE messages SET status='annule', error='désinscription' WHERE lead_id=? AND channel='email' AND status='en_attente'`).run(l.id);
  }
  logEvent(db, lead.account_id, lead.id, 'rgpd', 'Désinscription e-mail');
}


// ---------- Relance en deux temps : les messages partent seuls, puis l'artisan appelle ----------
// Un devis arrive dans « À appeler aujourd'hui » quand le client a demandé à être rappelé, qu'il a ouvert le devis
// au moins deux fois sans répondre, ou qu'il n'a pas répondu N jours après l'envoi (relance automatique déjà partie).
const CALL_WHY = { rappel: 'A demandé à être rappelé', ouvert: 'A ouvert le devis plusieurs fois', silence: 'Pas de réponse depuis l\'envoi' };
function callList(db, account, at = now()) {
  const s = settingsOf(account).relances;
  if (s.appel === false) return [];
  const days = Math.max(1, Number(s.appel_jours) || 4);
  const rows = db.prepare(`SELECT * FROM leads WHERE account_id=? AND status='devis_envoye' AND COALESCE(phone,'')<>'' AND call_done_at IS NULL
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
    logEvent(db, account.id, leadId, 'appel_relance', n >= 2 ? 'Appel de relance : pas de réponse (2e essai). Les relances automatiques continuent.' : `Appel de relance : pas de réponse. À rappeler le ${U.frDate(U.iso(next), false)}.`);
    return getLead(db, leadId);
  }
  // 'joint' : client joint, il réfléchit. Les relances automatiques restantes continuent (ou reprennent s'il avait demandé un rappel).
  updateLead(db, leadId, { call_done_at: t, call_attempts: (lead.call_attempts || 0) + 1, ...(lead.client_response === 'rappel' ? { client_response: null } : {}) });
  logEvent(db, account.id, leadId, 'appel_relance', 'Appel de relance : client joint, il réfléchit');
  return getLead(db, leadId);
}

/** Chaque jour ouvrable vers 8 h : « N devis à appeler aujourd'hui » sur le téléphone (et par e-mail si l'artisan reçoit ses alertes par e-mail). */
function callDigests(db, at = now()) {
  const p = U.parisParts(at);
  const day = `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  if (p.h < 8 || p.h >= 19) return 0;
  let n = 0;
  for (const a of db.prepare(`SELECT * FROM accounts WHERE active=1 AND is_admin=0 AND COALESCE(is_demo,0)=0 AND (last_call_digest IS NULL OR last_call_digest<>?)`).all(day)) {
    if (!U.inWindow(at, { start: 8, end: 19, country: U.countryOf(a) })) continue; // pas le dimanche ni les jours fériés
    db.prepare('UPDATE accounts SET last_call_digest=? WHERE id=?').run(day, a.id);
    const list = callList(db, a, at);
    if (!list.length) continue;
    const total = list.reduce((x, l) => x + (l.quote_amount || 0), 0);
    const lines = list.slice(0, 8).map((l) => `• ${[l.first_name, l.last_name].filter(Boolean).join(' ') || U.displayPhone(l.phone)}${l.quote_amount ? `, ${U.euros(l.quote_amount)}` : ''} : ${CALL_WHY[l.call_why].toLowerCase()} (${U.displayPhone(l.phone)})`).join('\n');
    notifyArtisan(db, a, null, `📞 ${list.length} devis à appeler aujourd'hui${total ? ` (${U.euros(total)})` : ''}`,
      `Les relances automatiques sont parties. Un appel de votre part fait souvent la différence :\n${lines}${list.length > 8 ? `\n… et ${list.length - 8} autre(s)` : ''}\n\nNotez le résultat de chaque appel dans « À appeler aujourd'hui » sur votre tableau de bord.`);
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
const RETRY_MINUTES = [2, 10];
/** Erreur passagère ? Codes 429 et 5xx du fournisseur, ou panne réseau. Un 4xx (numéro invalide, plus de crédits…) est définitif. */
function isTransient(e) {
  const code = String(e && e.message || '').match(/\b(?:SMS|e-mail|Twilio)\s*(\d{3})\b/i) || String(e && e.message || '').match(/^\S+ (\d{3}):/);
  if (code) return code[1] === '429' || code[1][0] === '5';
  return true;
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
    const due = db.prepare(`SELECT * FROM messages WHERE status='en_attente' AND scheduled_at<=? ORDER BY scheduled_at LIMIT 100`).all(U.iso(at));
    for (const m of due) {
      if (db.prepare('SELECT status FROM messages WHERE id=?').get(m.id)?.status !== 'en_attente') continue; // annulé entre-temps
      const account = db.prepare('SELECT * FROM accounts WHERE id=?').get(m.account_id);
      const lead = m.lead_id ? getLead(db, m.lead_id) : null;
      const cancel = (why) => db.prepare(`UPDATE messages SET status='annule', error=? WHERE id=?`).run(why, m.id);
      if (!account || !account.active) { cancel('compte suspendu'); continue; }
      if (lead && m.kind !== 'notif' && isOptedOut(db, lead, m.channel)) { cancel('désinscrit'); continue; }
      if (lead && m.kind.startsWith('relance') && lead.status !== 'devis_envoye') { cancel('devis plus en attente'); continue; }
      if (lead && m.kind.startsWith('relance') && QV.isExpired(QV.latest(db, lead), at)) { cancel('devis expiré'); continue; }
      if (lead && m.kind === 'avis_relance' && lead.review_clicked_at) { cancel('avis déjà cliqué'); continue; }
      if (lead && m.kind === 'rappel_visite' && (!lead.visit_at || new Date(lead.visit_at) <= at || ['refuse', 'perdu'].includes(lead.status))) { cancel('visite passée ou annulée'); continue; }
      if (m.respect_window) {
        const s = settingsOf(account);
        if (!U.inWindow(at, s.window)) { db.prepare('UPDATE messages SET scheduled_at=? WHERE id=?').run(U.iso(U.nextAllowed(at, s.window)), m.id); continue; }
      }
      try {
        const res = account.is_demo ? { simulated: true } // un compte démo n'envoie jamais rien pour de vrai
          : m.channel === 'sms' ? await providers.sendSms(account, m.to_addr, m.body, { marketing: /^(relance|avis|entretien)/.test(m.kind) })
          : await providers.sendEmail(account, { to: m.to_addr, subject: m.subject, html: m.html || `<pre>${U.esc(m.body)}</pre>`, text: m.body, attachments: await attachmentsOf(db, m) });
        db.prepare('UPDATE messages SET status=?, sent_at=?, provider_id=? WHERE id=?').run(res.simulated ? 'simule' : 'envoye', U.iso(at), res.id || null, m.id);
        if (lead && m.kind !== 'notif') logEvent(db, account.id, lead.id, 'message', `${KINDS[m.kind] || m.kind} (${m.channel === 'sms' ? 'SMS' : 'e-mail'})${res.simulated ? ' [simulation]' : ''}`);
        n++;
        // Rappel d'entretien envoyé : on programme celui de l'année suivante (une fois par client).
        if (lead && m.kind === 'entretien' && !db.prepare(`SELECT 1 FROM messages WHERE lead_id=? AND kind='entretien' AND status='en_attente'`).get(lead.id)) scheduleMaintenance(db, account, getLead(db, lead.id), at);
      } catch (e) {
        // Panne passagère (réseau, fournisseur surchargé) : nouvel essai dans 2 puis 10 minutes, avant de déclarer l'échec.
        const tries = (m.attempts || 0) + 1;
        if (tries < RETRY_MINUTES.length + 1 && isTransient(e)) {
          db.prepare('UPDATE messages SET attempts=?, scheduled_at=?, error=? WHERE id=?').run(tries, U.iso(U.addHours(at, RETRY_MINUTES[tries - 1] / 60)), `Essai ${tries} raté : ${String(e.message).slice(0, 300)}`, m.id);
          continue;
        }
        db.prepare(`UPDATE messages SET status='echec', attempts=?, error=? WHERE id=?`).run(tries, String(e.message).slice(0, 500), m.id);
        if (lead) logEvent(db, account.id, lead.id, 'erreur', `Échec d'envoi ${m.channel} : ${e.message}`.slice(0, 300));
        // SMS après appel manqué impossible : l'artisan est prévenu tout de suite pour rappeler lui-même.
        if (lead && m.kind === 'appel') {
          notifyArtisan(db, account, lead.id, `⚠️ SMS non parti : rappelez le ${U.displayPhone(m.to_addr)}`,
            `Le SMS automatique après l'appel manqué du ${U.displayPhone(m.to_addr)} n'a pas pu partir (${String(e.message).slice(0, 120)}).\nRappelez ce client vous-même dès que possible.`);
        }
        // Demande d'avis : si le SMS ne part pas (crédits SMS épuisés…), on la fait partir par e-mail.
        if (lead && m.channel === 'sms' && m.kind.startsWith('avis') && lead.email
          && !db.prepare(`SELECT 1 FROM messages WHERE lead_id=? AND kind=? AND channel='email' AND status<>'annule'`).get(lead.id, m.kind)
          && schedule(db, account, lead, m.kind, 'email', at, { tplKey: 'avis' })) {
          logEvent(db, account.id, lead.id, 'message', "SMS impossible : la demande d'avis part par e-mail");
        }
      }
    }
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

function startScheduler(db, everyMs = 60000) {
  const tick = () => processDue(db).catch((e) => console.error('[planificateur]', e));
  setTimeout(tick, 3000);
  return setInterval(tick, everyMs);
}

module.exports = { paybackTimes, callList, callOutcome, callDigests, CALL_WHY, missedCallHealth, reviewCandidates, reviewCampaign, isTransient, scheduleReview, reviewAskedRecently, schedule, setJob, jobLabel, getLead, sendQuote, backToAccepted, withdraw, quoteViewed, setVisit, scheduleVisitMessages, notifyArtisan, createLead, setStatus, scheduleMaintenance, addMonths, clientChoice, missedCall, optOutPhone, optOutEmail, processDue, startScheduler, stats, monthRange, currentMonth, prevMonth, monthLabel, reportText, monthlyReports, logEvent, updateLead, getLead, settingsOf, schedule, varsFor, fill, emailHtml, BASE };
