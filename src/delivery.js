// Suivi des envois : ce qui est vraiment parti, ce qui n'est pas arrivé, combien de SMS ont été consommés.
const U = require('./util');

// ---------- SMS : un seul « ç », « ê » ou emoji fait passer tout le message en Unicode (70 caractères au lieu de 160) ----------
const GSM = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà');
const GSM_EXT = new Set('^{}\\[~]|€'); // comptent double
const SWAP = { '’': "'", '‘': "'", '“': '"', '”': '"', '«': '"', '»': '"', '–': '-', '—': '-', '…': '...', '•': '-', '·': '-', 'œ': 'oe', 'Œ': 'OE', '°': '', 'ç': 'c' };
/** Texte sans caractère spécial : « reçu » -> « recu », « n°12 » -> « n12 ». Les accents é, è, à, ù restent. */
function smsText(text) {
  let out = '';
  for (const ch of String(text || '').normalize('NFC').replace(/[\u00a0\u202f\u2009]/g, ' ')) {
    if (GSM.has(ch) || GSM_EXT.has(ch)) { out += ch; continue; }
    if (ch in SWAP) { out += SWAP[ch]; continue; }
    for (const c of ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) if (GSM.has(c)) out += c; // ê -> e, É reste, emoji supprimé
  }
  return out.replace(/ {2,}/g, ' ').trim();
}
/** Nombre de SMS facturés pour ce texte (160 caractères, puis 153 par morceau). */
function smsParts(text) {
  let n = 0;
  for (const ch of smsText(text)) n += GSM_EXT.has(ch) ? 2 : 1;
  return n <= 160 ? 1 : Math.ceil(n / 153);
}
/** Plafond mensuel de SMS de l'artisan (réglé dans l'administration, sinon SMS_MONTHLY_CAP, sinon 100). */
function smsCap(account) {
  if (account.sms_cap !== null && account.sms_cap !== undefined) return Number(account.sms_cap);
  const env = Number(process.env.SMS_MONTHLY_CAP);
  return process.env.SMS_MONTHLY_CAP && env >= 0 ? env : 100;
}
function smsUsed(db, accountId, from, to) {
  return db.prepare(`SELECT COALESCE(SUM(COALESCE(sms_parts,1)),0) n FROM messages WHERE account_id=? AND channel='sms' AND status='envoye' AND sent_at>=? AND sent_at<?`).get(accountId, U.iso(from), U.iso(to)).n;
}

// ---------- SMS à l'arrêt (plus de crédits) : mémorisé pour prévenir l'artisan avant qu'il compte dessus ----------
const isCreditError = (e) => /\bSMS 402\b|not.?enough.?credit|insufficient.?(credit|balance)/i.test(String(e || ''));
const config = (db, key) => db.prepare('SELECT value FROM app_config WHERE key=?').get(key)?.value || null;
const setConfig = (db, key, value) => db.prepare('INSERT INTO app_config (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
const smsDown = (db) => !!config(db, 'sms_down');
function setSmsDown(db, at) {
  if (at) { if (!smsDown(db)) setConfig(db, 'sms_down', U.iso(at)); } else if (smsDown(db)) db.prepare(`DELETE FROM app_config WHERE key='sms_down'`).run();
}

/** Raison de l'échec en français simple (le message technique du fournisseur reste en base). */
function reason(error, channel = 'sms') {
  const e = String(error || '');
  if (isCreditError(e)) return "les SMS sont à l'arrêt pour le moment (plus de crédits)";
  if (/^Plafond/.test(e)) return 'votre plafond de SMS du mois est atteint';
  if (/^Refusé/.test(e)) return e.replace(/^Refusé : /, '');
  const code = (e.match(/\b(?:SMS|e-mail|Twilio) (\d{3})\b/) || [])[1];
  if (code === '401' || code === '403') return "le service d'envoi refuse la connexion";
  if (code && code[0] === '4' && code !== '429') return channel === 'sms' ? "l'opérateur refuse ce numéro" : 'cette adresse e-mail est refusée';
  return "le service d'envoi n'a pas répondu";
}

// ---------- Résultat réel d'un envoi, affiché à l'artisan ----------
const chan = (c) => (c === 'sms' ? 'SMS' : 'e-mail');
/** Dernier message de chaque canal pour ces types : { sent, failed, pending }. */
function outcome(db, leadId, kinds) {
  const rows = db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind IN (${kinds.map(() => '?').join(',')}) AND status<>'annule' ORDER BY id DESC`).all(leadId, ...kinds);
  const out = { sent: [], failed: [], pending: [] }, seen = new Set();
  for (const m of rows) {
    if (seen.has(m.channel)) continue;
    seen.add(m.channel);
    (m.status === 'echec' ? out.failed : m.status === 'en_attente' ? out.pending : out.sent).push(m);
  }
  return out;
}
/** Phrase honnête : `done` (« Devis envoyé au client ») n'est dit que si un message est vraiment parti. */
function summary(out, { done, what, none }) {
  const by = (l) => l.map((m) => `par ${chan(m.channel)}`).sort().join(' et ');
  const why = (l) => l.map((m) => reason(m.error, m.channel)).filter((x, i, a) => a.indexOf(x) === i).join(' ; ');
  if (out.sent.length) return { ok: true, text: `${done} ${by(out.sent)}.${out.failed.length ? ` Pas ${by(out.failed)} : ${why(out.failed)}.` : ''}` };
  if (out.pending.some((m) => m.attempts > 0)) return { ok: false, text: `${what} : pas encore parti, le service d'envoi ne répond pas. Ouvrago réessaie tout seul pendant 24 h et vous prévient si rien ne passe.` };
  if (out.pending.length && new Date(out.pending[0].scheduled_at) > U.addHours(new Date(), 0.05)) return { ok: true, text: `${what} : envoi prévu le ${U.frDate(out.pending[0].scheduled_at)} (heures d'envoi de vos réglages).` };
  if (out.pending.length) return { ok: true, text: `${what} : envoi en cours. Le résultat s'affiche dans « Messages automatiques ».` };
  if (out.failed.length) return { ok: false, text: `${what} : non reçu par le client, ${why(out.failed)}. Envoyez-le par WhatsApp avec le bouton ci-dessous, le message est déjà écrit.` };
  return { ok: false, text: none || `${what} : aucun message envoyé, ce client n'a ni mobile ni e-mail valable.` };
}

/**
 * Messages que le client n'a reçus par aucun canal et dont l'artisan ne s'est pas encore occupé (14 derniers jours).
 * Un seul par client : le plus récent.
 */
function undelivered(db, accountId, { leadId = null, at = new Date() } = {}) {
  const rows = db.prepare(`SELECT m.*, l.first_name, l.last_name, l.phone, l.email, l.status AS lead_status, l.visit_at, l.job_at FROM messages m JOIN leads l ON l.id=m.lead_id
    WHERE m.account_id=? AND m.status='echec' AND m.handled_at IS NULL AND m.kind<>'notif' AND m.scheduled_at>=? ${leadId ? 'AND m.lead_id=?' : ''}
      AND NOT EXISTS (SELECT 1 FROM messages o WHERE o.lead_id=m.lead_id AND o.kind=m.kind AND o.id<>m.id AND (o.status IN ('envoye','simule','en_attente') OR o.handled_at IS NOT NULL)
        AND julianday(o.created_at)>=julianday(m.created_at)-0.001)
    ORDER BY m.id DESC`).all(...[accountId, U.iso(U.addDays(at, -14)), ...(leadId ? [leadId] : [])]);
  const seen = new Set();
  return rows.filter((m) => {
    if (seen.has(m.lead_id)) return false;
    const closed = ['refuse', 'perdu'].includes(m.lead_status);
    if (closed && !m.kind.startsWith('avis')) return false;
    if ((m.kind.startsWith('relance') || m.kind === 'devis') && m.lead_status !== 'devis_envoye') return false;
    if (m.kind === 'confirmation' && m.lead_status !== 'nouveau') return false;
    if (/visite/.test(m.kind) && !(m.visit_at && new Date(m.visit_at) > at)) return false;
    if (/intervention/.test(m.kind) && !(m.job_at && new Date(m.job_at) > at)) return false;
    seen.add(m.lead_id);
    return true;
  });
}
/** L'artisan a écrit au client par un autre moyen, ou a noté « Réglé » : on ne le lui signale plus. */
function markHandled(db, leadId, at = new Date()) {
  db.prepare(`UPDATE messages SET handled_at=? WHERE lead_id=? AND status='echec' AND handled_at IS NULL`).run(U.iso(at), leadId);
}

module.exports = { smsText, smsParts, smsCap, smsUsed, isCreditError, smsDown, setSmsDown, config, setConfig, reason, outcome, summary, undelivered, markHandled, chan };
