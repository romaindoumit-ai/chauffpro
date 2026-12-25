// Devis reçus par e-mail : l'artisan met son adresse Ouvrago en copie cachée (Cci) quand il envoie un devis depuis
// son logiciel ou sa messagerie, ou transfère l'e-mail déjà envoyé. Ouvrago lit le devis (PDF joint) et relance le client.
// Aucune ressaisie. Il faut un service de réception d'e-mails (Brevo « Inbound parsing », ou tout service qui envoie
// l'e-mail en JSON) réglé sur INBOUND_EMAIL_DOMAIN, qui appelle /webhooks/email-entrant.
const U = require('./util');
const E = require('./engine');
const QF = require('./quotefiles');
const QR = require('./quoteread');
const providers = require('./providers');

const domain = () => String(process.env.INBOUND_EMAIL_DOMAIN || '').trim().toLowerCase().replace(/^@/, '');
const enabled = () => !!domain();

/** Adresse personnelle de dépôt des devis : devis-<jeton>@<domaine>. Le jeton est créé au premier besoin. */
function addressOf(db, account) {
  if (!enabled()) return null;
  let tok = account.inbound_token;
  if (!tok) {
    tok = U.token(9).replace(/[^A-Za-z0-9]/g, 'x').toLowerCase();
    db.prepare('UPDATE accounts SET inbound_token=? WHERE id=?').run(tok, account.id);
    account.inbound_token = tok;
  }
  return `devis-${tok}@${domain()}`;
}

/** « Claire Dubois <claire@ex.be> » ou { Name, Address } -> { name, address } */
function mailbox(v) {
  if (!v) return null;
  if (typeof v === 'object') {
    const address = String(v.Address || v.address || v.email || '').trim().toLowerCase();
    return address ? { name: String(v.Name || v.name || '').trim(), address } : null;
  }
  const s = String(v);
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  if (m) return { name: m[1].trim(), address: m[2].trim().toLowerCase() };
  const a = s.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return a ? { name: '', address: a[0].toLowerCase() } : null;
}
const list = (v) => (Array.isArray(v) ? v : v ? String(v).split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/) : []).map(mailbox).filter(Boolean);

/**
 * E-mails reçus, au format commun. Accepte le format de Brevo ({ items: [...] }) et un format simple :
 * { from, to, cc, recipients, subject, text, message_id, attachments: [{ filename, content_type, content (base64) }] }.
 */
function normalize(payload) {
  const items = payload && Array.isArray(payload.items) ? payload.items : payload ? [payload] : [];
  return items.map((it) => ({
    messageId: String(it.MessageId || it.message_id || it.messageId || it['Message-Id'] || '').slice(0, 300),
    from: mailbox(it.From || it.from),
    to: list(it.To || it.to),
    cc: list(it.Cc || it.cc),
    recipients: list(it.Recipients || it.recipients || it.envelope_to),
    subject: String(it.Subject || it.subject || '').slice(0, 300),
    text: String(it.RawTextBody || it.ExtractedMarkdownMessage || it.text || it.body || htmlToText(it.RawHtmlBody || it.html || '')).slice(0, 50000),
    authResults: authHeader(it.Headers || it.headers),
    headers: JSON.stringify(it.Headers || it.headers || {}).slice(0, 20000),
    attachments: (it.Attachments || it.attachments || []).map((x) => ({
      name: String(x.Name || x.filename || x.name || 'devis').slice(0, 120),
      type: String(x.ContentType || x.content_type || x.contentType || ''),
      size: Number(x.ContentLength || x.size || 0),
      downloadToken: x.DownloadToken || null,
      data: x.content ? Buffer.from(String(x.content), 'base64') : null,
    })),
  }));
}
const authHeader = (h) => { const k = Object.keys(h || {}).find((x) => x.toLowerCase() === 'authentication-results'); return k ? String([].concat(h[k]).join(' ')).slice(0, 5000) : ''; };
const htmlToText = (h) => String(h).replace(/<(br|\/p|\/div|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Pièce jointe téléchargée (Brevo garde les fichiers et donne un jeton de téléchargement). */
async function attachmentData(att) {
  if (att.data) return att.data;
  if (!att.downloadToken || !process.env.BREVO_API_KEY) return null;
  const r = await fetch(`https://api.brevo.com/v3/inbound/attachments/${encodeURIComponent(att.downloadToken)}`, { headers: { 'api-key': providers.brevoKey(), accept: '*/*' } });
  if (!r.ok) throw new Error(`Brevo pièce jointe ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const tokenRe = () => new RegExp(`devis[-+]([a-z0-9]{6,40})@${domain().replace(/\./g, '\\.')}`, 'i');

/**
 * Le client à relancer : en copie cachée, c'est le destinataire de l'e-mail (pas l'artisan) ; en transfert,
 * c'est l'adresse du « À : » de l'e-mail transféré.
 */
function findClient(mail, account) {
  const own = (a) => a.address === String(account.email || '').toLowerCase() || a.address.endsWith(`@${domain()}`);
  const direct = [...mail.to, ...mail.cc].filter((a) => !own(a) && (!mail.from || a.address !== mail.from.address));
  if (direct.length) return { ...direct[0], how: 'copie' };
  // Transfert : « À : Claire Dubois <claire@ex.be> » (FR), « To: » (EN), « Aan: » (NL) dans le corps.
  for (const m of mail.text.matchAll(/^[>\s*]*(?:À|A|To|Aan|Destinataire)\s*:\s*(.+)$/gim)) {
    const c = list(m[1].replace(/\*/g, '').replace(/\[mailto:[^\]]*\]/g, '')).find((a) => !own(a));
    if (c) return { ...c, how: 'transfert' };
  }
  return null;
}

/**
 * Traite un e-mail reçu. Renvoie { ok, leadId?, status?, reason? }.
 * Sécurité : si l'expéditeur n'est pas l'artisan lui-même, rien n'est envoyé au client sans sa vérification.
 */
async function handle(db, mail, { ai = require('./ai') } = {}) {
  if (!enabled()) return { ok: false, reason: 'réception désactivée' };
  const all = [...mail.recipients, ...mail.to, ...mail.cc].map((a) => a.address).join(' ') + ' ' + mail.headers;
  const tok = (all.match(tokenRe()) || [])[1];
  if (!tok) return { ok: false, reason: 'adresse Ouvrago introuvable' };
  const account = db.prepare('SELECT * FROM accounts WHERE inbound_token=? AND active=1').get(tok.toLowerCase());
  if (!account) return { ok: false, reason: 'compte inconnu' };
  const msgKey = mail.messageId || `${mail.from && mail.from.address}|${mail.subject}|${mail.text.length}`;
  if (db.prepare('SELECT 1 FROM inbound_emails WHERE message_id=?').get(msgKey)) return { ok: true, duplicate: true };
  // Réservé tout de suite (un même e-mail peut arriver deux fois en même temps), libéré si le traitement échoue :
  // l'artisan est alors prévenu et peut le renvoyer, au lieu de croire son devis relancé.
  db.prepare('INSERT INTO inbound_emails (message_id, account_id, created_at) VALUES (?,?,?)').run(msgKey, account.id, U.iso(new Date()));
  try { return await register(db, account, mail, msgKey, ai); } catch (e) {
    db.prepare('DELETE FROM inbound_emails WHERE message_id=?').run(msgKey);
    E.notifyArtisan(db, account, null, 'Devis reçu par e-mail : non enregistré', `Votre e-mail « ${mail.subject || 'sans objet'} » est bien arrivé, mais Ouvrago n'a pas pu l'enregistrer : aucune relance n'est programmée.\nTransférez-le une nouvelle fois, ou ajoutez le devis dans Demandes › Devis fait ailleurs.`);
    throw e;
  }
}

/** L'e-mail prétend venir de l'artisan, mais le serveur de réception a constaté que l'expéditeur est falsifié. */
const forged = (mail) => /dmarc=fail|spf=fail[\s\S]*dkim=(?:fail|none)|dkim=(?:fail|none)[\s\S]*spf=fail/i.test(mail.authResults || '');

async function register(db, account, mail, msgKey, ai) {
  // Pièce jointe : le premier PDF, sinon la première photo.
  let file = null;
  const atts = mail.attachments.filter((x) => /pdf|jpe?g|png/i.test(`${x.type} ${x.name}`)).sort((x, y) => (/pdf/i.test(y.type + y.name) ? 1 : 0) - (/pdf/i.test(x.type + x.name) ? 1 : 0));
  for (const att of atts) {
    try {
      const data = await attachmentData(att);
      if (data && data.length <= QF.MAX_BYTES && QF.sniff(data)) { file = { name: att.name, data }; break; }
    } catch (e) { console.error('[e-mail entrant]', e.message); }
  }
  const fromArtisan = !forged(mail) && !!mail.from && mail.from.address === String(account.email || '').toLowerCase();
  const client = findClient(mail, account);
  const read = await QR.extract({ db, account, ai, file, text: `${mail.subject}\n${mail.text}`, ignoreEmails: [mail.from && mail.from.address, `@${domain()}`] });
  const email = (client && client.address) || read.email || '';
  const phone = read.phone || '';
  const [first, ...rest] = String((client && client.name) || '').replace(/["']/g, '').split(/\s+/).filter(Boolean);
  // Fiche, fichier et relances : tout est enregistré, ou rien.
  const save = () => {
    const lead = E.createLead(db, account, {
      first_name: read.first_name || first || '', last_name: read.last_name || rest.join(' '), email, phone,
      work_type: '', message: mail.subject ? `Devis reçu par e-mail : « ${mail.subject} »` : 'Devis reçu par e-mail', consent: 1,
    }, { source: 'devis_externe', notify: false, confirm: false });
    if (file) QF.save(db, account.id, lead.id, file);
    db.prepare('UPDATE inbound_emails SET lead_id=? WHERE message_id=?').run(lead.id, msgKey);
    const extra = {};
    if (read.quote_amount) extra.quote_amount = read.quote_amount;
    if (read.quote_ref) extra.quote_ref = String(read.quote_ref).slice(0, 30);
    const who = [lead.first_name, lead.last_name].filter(Boolean).join(' ') || email || U.displayPhone(phone) || 'Client';
    const what = `${extra.quote_ref ? `devis ${extra.quote_ref}` : 'devis'}${extra.quote_amount ? ` de ${U.euros(extra.quote_amount)}` : ''}`;
    const missing = [!extra.quote_amount && 'le montant', !email && !phone && "l'e-mail ou le mobile du client"].filter(Boolean);
    if ((email || U.isMobile(phone || '')) && fromArtisan) {
      E.setStatus(db, account, lead.id, 'devis_envoye', extra);
      E.logEvent(db, account.id, lead.id, 'devis', `Devis reçu par e-mail (${client ? client.how : 'lecture du devis'})${file ? ', fichier joint' : ''} : relances programmées`);
      E.notifyArtisan(db, account, lead.id, `Devis enregistré : ${who}`, `Votre ${what} pour ${who} a bien été reçu par e-mail. Les relances sont programmées et s'arrêtent dès que le client répond.${missing.length ? `\nÀ compléter sur la fiche : ${missing.join(' et ')}.` : '\nVérifiez le montant sur la fiche en un coup d\'œil.'}`);
      return { ok: true, leadId: lead.id, status: 'devis_envoye' };
    }
    if (Object.keys(extra).length) E.updateLead(db, lead.id, extra);
    const why = !fromArtisan ? `l'e-mail ne vient pas de votre adresse ${account.email}` : "l'e-mail ou le mobile du client n'a pas été trouvé";
    E.logEvent(db, account.id, lead.id, 'alerte', `Devis reçu par e-mail, relances pas encore lancées : ${why}`);
    E.notifyArtisan(db, account, lead.id, `Devis reçu par e-mail : à vérifier`, `Un ${what} est arrivé sur votre adresse de dépôt, mais ${why}.\nOuvrez la fiche, vérifiez les informations et cliquez sur « J'ai envoyé le devis, relancez le client ».`);
    return { ok: true, leadId: lead.id, status: 'a_verifier' };
  };
  db.exec('BEGIN');
  try { const out = save(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- Branchement chez Brevo (bouton de /admin/systeme) ----------
const MX = ['inbound1.sendinblue.com', 'inbound2.sendinblue.com'];
/** Le sous-domaine de réception pointe-t-il bien vers Brevo ? */
async function mxReady() {
  try { const r = (await require('node:dns').promises.resolveMx(domain())).map((x) => x.exchange.toLowerCase().replace(/\.$/, '')); return MX.every((m) => r.includes(m)); } catch { return false; }
}
async function brevoApi(method, path, body) {
  const r = await fetch(`https://api.brevo.com/v3${path}`, { method, signal: AbortSignal.timeout(10000), headers: { 'api-key': providers.brevoKey(), accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Brevo ${r.status} : ${j.message || 'refusé'}`);
  return j;
}
/** Demande à Brevo d'envoyer ici les e-mails reçus. Déjà fait (même adresse, clé changée) : on met à jour. */
async function connect() {
  if (!enabled() || !process.env.BREVO_API_KEY || !process.env.INBOUND_KEY) throw new Error('réglages manquants dans Render (INBOUND_EMAIL_DOMAIN, BREVO_API_KEY, INBOUND_KEY)');
  const base = `${E.BASE()}/webhooks/email-entrant`;
  const hook = { type: 'inbound', events: ['inboundEmailProcessed'], domain: domain(), url: `${base}?key=${encodeURIComponent(process.env.INBOUND_KEY)}`, description: 'Devis reçus par e-mail (Ouvrago)' };
  // Brevo répond 404 quand aucun webhook n'existe encore.
  const list = await brevoApi('GET', '/webhooks?type=inbound').catch((e) => { if (/Brevo 404/.test(e.message)) return {}; throw e; });
  const old = (list.webhooks || []).find((w) => String(w.url || '').split('?')[0] === base);
  if (old) { await brevoApi('PUT', `/webhooks/${old.id}`, { url: hook.url, events: hook.events, domain: hook.domain, description: hook.description }); return 'mis à jour'; }
  await brevoApi('POST', '/webhooks', hook);
  return 'créé';
}

module.exports = { MX, mxReady, connect, enabled, domain, addressOf, normalize, handle, findClient, mailbox };
