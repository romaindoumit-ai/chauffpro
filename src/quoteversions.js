// Versions d'un devis. Chaque envoi au client est copié tel quel dans quote_versions, avec une empreinte SHA-256 :
// le client répond à cette copie. Modifier le devis ensuite ne change rien à ce qu'il a reçu ou accepté :
// il faut envoyer une nouvelle version, qu'il doit accepter à son tour.
const crypto = require('node:crypto');
const U = require('./util');
const Q = require('./quotes');
const QF = require('./quotefiles');

// Colonnes utiles sans les fichiers (lourds).
const COLS = `id, account_id, lead_id, version, ref, state, content, hash, amount, file_mime, file_name, sent_at, valid_until, late, created_at,
  decided_at, decided_by, signer_name, signer_ip, signer_ua, chosen, start_early, signature, withdrawn_at, withdrawn_name`;
const STATES = { envoye: 'En attente de réponse', accepte: 'Accepté', refuse: 'Refusé', remplace: 'Remplacé par une version plus récente', annule: 'Annulé', retracte: 'Rétracté' };
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
const view = (v) => (v ? { ...v, content: JSON.parse(v.content), chosen: Q.json(v.chosen, []) } : null);
const name = (l) => [l.first_name, l.last_name].filter(Boolean).join(' ');

/** Fin de validité : dernière seconde du dernier jour, heure de Bruxelles. */
function validUntil(sentAt, days) {
  if (!days) return null;
  const p = U.parisParts(U.addDays(sentAt, days + 1));
  return U.iso(new Date(require('./visits').localToUtc(p.y, p.m, p.d, 0).getTime() - 1000));
}

/** Information de rétractation affichée au client ? Éteinte tant que le texte n'a pas été relu par un juriste (Administration › Textes à relire). */
const withdrawalOn = (db) => db.prepare("SELECT value FROM app_config WHERE key='retractation'").get()?.value === '1';

/** Contenu engagé par l'accord : le devis fait dans l'appli, ou le montant et le fichier d'un devis fait ailleurs. */
function coreOf(db, account, lead) {
  const core = Q.draft(account, lead);
  const f = core.lines.length ? null : QF.get(db, lead.id);
  if (!core.lines.length) Object.assign(core, { regime: 'normal', discount: null, notes: '', amount: lead.quote_amount ?? null, file: f ? { name: f.filename, size: f.size, sha256: sha(f.data) } : null });
  // Un client assujetti n'est pas un consommateur : pas de rétractation.
  core.withdraw = withdrawalOn(db) && U.countryOf(account) === 'BE' && core.regime !== 'autoliq' && !core.client_vat && core.withdraw !== 'non';
  return { core, file: f };
}
const amountOf = (core, chosen = []) => (core.lines.length ? Q.totals(core.lines, { ...core, chosen }).ttc : core.amount);

function insert(db, account, lead, { sentAt = new Date(), late = 0 } = {}) {
  const { core, file } = coreOf(db, account, lead);
  const at = U.iso(sentAt), until = validUntil(sentAt, core.lines.length ? core.valid_days : null);
  const n = (db.prepare('SELECT MAX(version) n FROM quote_versions WHERE lead_id=?').get(lead.id).n || 0) + 1;
  const content = JSON.stringify({
    core, version: n, sent_at: at, valid_until: until, lang: lead.lang === 'nl' ? 'nl' : 'fr', work_type: lead.work_type || '',
    artisan: { name: account.company_name, owner: account.owner_name || '', address: account.address || '', bce: account.siret || '', phone: account.phone || '', email: account.email || '', iban: Q.prefs(account).iban || '' },
    client: { name: name(lead), address: lead.address || '', postal_code: lead.postal_code || '', city: lead.city || '', phone: lead.phone || '', email: lead.email || '' },
  });
  db.prepare("UPDATE quote_versions SET state='remplace' WHERE lead_id=? AND state='envoye'").run(lead.id);
  const r = db.prepare(`INSERT INTO quote_versions (account_id, lead_id, version, ref, content, hash, amount, file, file_mime, file_name, sent_at, valid_until, late, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(account.id, lead.id, n, core.ref || null, content, sha(content), amountOf(core), file ? file.data : null, file ? file.mime : null, file ? file.filename : null, at, until, late, U.iso(new Date()));
  return byId(db, Number(r.lastInsertRowid));
}

const byId = (db, id) => view(db.prepare(`SELECT ${COLS} FROM quote_versions WHERE id=?`).get(id));
const list = (db, leadId) => db.prepare(`SELECT ${COLS} FROM quote_versions WHERE lead_id=? ORDER BY version DESC`).all(leadId).map(view);
const accountOf = (db, lead) => db.prepare('SELECT * FROM accounts WHERE id=?').get(lead.account_id);

/**
 * Dernière version envoyée, ou null. Un devis envoyé avant l'arrivée des versions est copié à la première lecture ;
 * la copie est alors marquée « late » : elle ne prouve pas ce que contenait le devis le jour de l'accord.
 */
function latest(db, lead) {
  const v = view(db.prepare(`SELECT ${COLS} FROM quote_versions WHERE lead_id=? ORDER BY version DESC LIMIT 1`).get(lead.id));
  if (v || !lead.quote_sent_at) return v;
  const c = insert(db, accountOf(db, lead), lead, { sentAt: new Date(lead.quote_sent_at), late: 1 });
  if (['accepte', 'termine'].includes(lead.status)) decide(db, lead, 'accepte', { by: lead.client_response === 'accepte' ? 'client' : 'artisan', at: lead.decided_at });
  else if (lead.client_response === 'refuse') decide(db, lead, 'refuse', { by: 'client', at: lead.decided_at });
  return byId(db, c.id);
}
const accepted = (db, lead) => { latest(db, lead); return view(db.prepare(`SELECT ${COLS} FROM quote_versions WHERE lead_id=? AND state='accepte' ORDER BY version DESC LIMIT 1`).get(lead.id)); };
/** La version qui compte aujourd'hui : celle qui attend une réponse, sinon celle qui a été acceptée, sinon la dernière. */
const current = (db, lead) => { const v = latest(db, lead); return v && v.state !== 'envoye' ? accepted(db, lead) || v : v; };

const isExpired = (v, at = new Date()) => !!(v && v.valid_until && new Date(v.valid_until) < at);
/** Le client peut-il accepter ou refuser cette version maintenant ? */
const isOpen = (lead, v, at = new Date()) => !!(v && lead.status === 'devis_envoye' && v.state === 'envoye' && !isExpired(v, at));

/** Le brouillon diffère-t-il de la version en cours (modifications pas encore envoyées) ? */
function hasChanges(db, account, lead) {
  const v = current(db, lead);
  if (!v) return false;
  // withdraw dépend d'un réglage général : son changement ne rend pas le devis « modifié ».
  const same = (c) => JSON.stringify({ ...c, withdraw: 0 });
  return same(coreOf(db, account, lead).core) !== same(v.content.core);
}

/** Copie le devis au moment de l'envoi. Un simple renvoi du même devis, encore valable et sans réponse, garde sa version. */
function snapshot(db, account, lead, { sentAt } = {}) {
  // latest() ne doit pas prendre l'envoi en cours pour un ancien devis à reprendre.
  const v = view(db.prepare(`SELECT ${COLS} FROM quote_versions WHERE lead_id=? ORDER BY version DESC LIMIT 1`).get(lead.id));
  if (v && v.state === 'envoye' && !isExpired(v) && !hasChanges(db, account, lead)) return v;
  return insert(db, account, lead, { sentAt: sentAt || new Date() });
}

/** Note la décision sur la version en attente. by : 'client' (page en ligne) ou 'artisan' (bouton « Devis signé »). */
function decide(db, lead, state, { by, at, proof = {}, chosen = [] } = {}) {
  const v = view(db.prepare(`SELECT ${COLS} FROM quote_versions WHERE lead_id=? AND state='envoye' ORDER BY version DESC LIMIT 1`).get(lead.id));
  if (!v) return null;
  const opts = chosen.map(Number).filter((i) => v.content.core.lines[i]?.kind === 'option');
  db.prepare(`UPDATE quote_versions SET state=?, decided_at=?, decided_by=?, signer_name=?, signer_ip=?, signer_ua=?, chosen=?, start_early=?, signature=?, amount=? WHERE id=?`)
    .run(state, at || U.iso(new Date()), by, proof.name || null, proof.ip || null, proof.ua ? String(proof.ua).slice(0, 300) : null, opts.length ? JSON.stringify(opts) : null,
      proof.startEarly ? 1 : 0, proof.signature || null, amountOf(v.content.core, opts), v.id);
  return byId(db, v.id);
}

/** Remet le brouillon au contenu d'une version (retour à la version acceptée). */
function restore(db, lead, v) {
  const c = v.content.core;
  db.prepare(`UPDATE leads SET quote_lines=?, quote_regime=?, quote_discount=?, quote_deposit=?, quote_notes=?, quote_valid_days=?, quote_ref=?, client_vat=?, quote_amount=? WHERE id=?`)
    .run(c.lines.length ? JSON.stringify(c.lines) : null, c.lines.length ? c.regime : null, c.discount ? JSON.stringify(c.discount) : null, c.deposit ? JSON.stringify(c.deposit) : null,
      c.notes || null, c.valid_days, c.ref || null, c.client_vat || null, v.amount, lead.id);
  if (!c.lines.length) {
    const f = db.prepare('SELECT file, file_mime, file_name FROM quote_versions WHERE id=?').get(v.id);
    if (f.file) QF.save(db, lead.account_id, lead.id, { name: f.file_name || 'devis', data: Buffer.from(f.file) }); else QF.remove(db, lead.id);
  }
}
/** Annule la version en attente quand une version précédente avait été acceptée. Renvoie la version acceptée, ou null. */
function fallBack(db, lead, state) {
  const prev = accepted(db, lead);
  if (!prev) return null;
  db.prepare('UPDATE quote_versions SET state=?, decided_at=? WHERE lead_id=? AND state=?').run(state, U.iso(new Date()), lead.id, 'envoye');
  restore(db, lead, prev);
  return prev;
}

/** Fichier joint tel qu'il a été envoyé avec cette version. */
function file(db, v) {
  const f = v && db.prepare('SELECT file data, file_mime mime, file_name filename FROM quote_versions WHERE id=?').get(v.id);
  return f && f.data ? f : null;
}

// ---------- Rétractation (14 jours) ----------
/** Dernier moment pour se rétracter : 14 jours après l'accord, reportés au jour ouvrable suivant (week-end, jour férié). */
function withdrawUntil(v, country) {
  let n = 14, p;
  do { p = U.parisParts(U.addDays(new Date(v.decided_at), n)); n++; } while (/^(sam|dim)/.test(p.wd) || U.holidays(p.y, country).has(`${p.m}-${p.d}`));
  const next = U.parisParts(U.addDays(new Date(v.decided_at), n));
  return new Date(require('./visits').localToUtc(next.y, next.m, next.d, 0).getTime() - 1000);
}
const canWithdraw = (v, at = new Date()) => !!(v && v.state === 'accepte' && v.decided_by === 'client' && v.content.core.withdraw && withdrawUntil(v) >= at);

module.exports = { STATES, byId, list, latest, accepted, current, isExpired, isOpen, hasChanges, snapshot, decide, restore, fallBack, file, amountOf, withdrawalOn, withdrawUntil, canWithdraw, validUntil };
