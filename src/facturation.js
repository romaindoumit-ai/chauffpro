// Devis accepté → un e-mail au comptable ou au logiciel de facturation, avec tout ce qu'il faut pour faire la facture.
const crypto = require('node:crypto');
const U = require('./util');
const Q = require('./quotes');
const QV = require('./quoteversions');

/** Ce que le client a accepté (copie figée), ou à défaut le devis actuel de la fiche. */
function agreed(db, a, l) {
  const v = QV.accepted(db, l);
  return v ? { version: v, core: v.content.core, chosen: v.chosen } : { version: null, core: Q.draft(a, l), chosen: [] };
}
/** Lignes à exécuter : sans les titres, et sans les options que le client n'a pas prises. */
const agreedLines = ({ core, chosen }) => core.lines.filter((x, i) => x.kind !== 'titre' && (x.kind !== 'option' || chosen.includes(i)));

function summary(a, l, deal) {
  const { core, chosen } = deal, vat = core.regime === 'normal', tot = Q.totals(core.lines, { ...core, chosen });
  const mixed = vat && tot.vats.length > 1, ref = core.ref || l.quote_ref;
  return [`Devis accepté${ref ? ` n° ${ref}` : ''} : à facturer`, '',
    'CLIENT', [l.first_name, l.last_name].filter(Boolean).join(' '), l.address, [l.postal_code, l.city].filter(Boolean).join(' '), core.client_vat && `N° de TVA : ${core.client_vat}`, l.phone && U.displayPhone(l.phone), l.email, '',
    'TRAVAUX', l.work_type, ...agreedLines(deal).map((x) => `- ${x.desc} : ${String(x.qty).replace('.', ',')}${x.unit ? ` ${x.unit}` : ''} × ${Q.eur2(x.price)}${vat ? ' HTVA' : ''}${mixed ? ` (TVA ${Q.pct(x.vat)})` : ''}`), '',
    ...(core.lines.length ? Q.sumRows(core, tot).map(([label, value]) => `${label} : ${Q.eur2(value)}`) : l.quote_amount ? [`Total TVAC : ${Q.eur2(l.quote_amount)}`] : []),
    ...(core.lines.length ? Q.vatNotes(a, core, tot) : []),
    core.notes && `\nRemarques : ${core.notes}`, '', `Envoyé par Ouvrago pour ${a.company_name}. Ceci n'est pas une facture.`].filter((x) => x === '' || x).join('\n');
}

/** Mis dans la file d'envoi, une seule fois tant que le contenu accepté ne change pas. Le PDF accepté est joint. */
function handoff(db, a, l) {
  if (!a.billing_email || a.is_demo || !l.quote_amount) return 0;
  const deal = agreed(db, a, l), text = summary(a, l, deal), key = crypto.createHash('sha256').update(text).digest('hex');
  if (l.billed_key === key) return 0;
  const body = l.billed_key ? `Ce devis remplace celui déjà envoyé pour ce client.\n\n${text}` : text;
  const t = U.iso(new Date()), who = [l.first_name, l.last_name].filter(Boolean).join(' ') || U.displayPhone(l.phone), ref = deal.core.ref || l.quote_ref;
  db.prepare("INSERT INTO messages (account_id, kind, channel, to_addr, subject, body, html, respect_window, scheduled_at, created_at, attach) VALUES (?,'facturation','email',?,?,?,?,0,?,?,?)")
    .run(a.id, a.billing_email, `À facturer : ${who}${ref ? `, devis ${ref}` : ''}`, body, require('./engine').emailHtml(a, body), t, t, deal.version ? JSON.stringify({ version: deal.version.id }) : null);
  db.prepare('UPDATE leads SET billed_key=? WHERE id=?').run(key, l.id);
  require('./engine').logEvent(db, a.id, l.id, 'facturation', `Devis accepté envoyé à ${a.billing_email}`);
  return 1;
}
module.exports = { agreed, agreedLines, summary, handoff };
