// Devis accepté → un e-mail au comptable ou au logiciel de facturation, avec tout ce qu'il faut pour faire la facture.
const U = require('./util');
const Q = require('./quotes');

function summary(a, l) {
  const lines = Q.parse(l), rate = l.quote_vat ?? Q.defaultRate(a), tot = Q.totals(lines, rate);
  return [`Devis accepté${l.quote_ref ? ` n° ${l.quote_ref}` : ''} : à facturer`, '',
    'CLIENT', [l.first_name, l.last_name].filter(Boolean).join(' '), l.address, [l.postal_code, l.city].filter(Boolean).join(' '), l.phone && U.displayPhone(l.phone), l.email, '',
    'TRAVAUX', l.work_type, ...lines.map((x) => `- ${x.desc} : ${String(x.qty).replace('.', ',')}${x.unit ? ` ${x.unit}` : ''} × ${Q.eur2(x.price)} HTVA`), '',
    ...(lines.length ? [`Total HTVA : ${Q.eur2(tot.ht)}`, `TVA ${rate} % : ${Q.eur2(tot.tva)}`, `Total TVAC : ${Q.eur2(tot.ttc)}`] : l.quote_amount ? [`Total TVAC : ${Q.eur2(l.quote_amount)}`] : []),
    l.quote_notes && `\nRemarques : ${l.quote_notes}`, '', `Envoyé par Ouvrago pour ${a.company_name}. Ceci n'est pas une facture.`].filter((x) => x === '' || x).join('\n');
}

/** Mis dans la file d'envoi, une seule fois par devis (n° et montant). */
function handoff(db, a, l) {
  if (!a.billing_email || a.is_demo || !l.quote_amount) return 0;
  const key = `${l.quote_ref || ''}|${l.quote_amount}`;
  if (l.billed_key === key) return 0;
  const text = summary(a, l), t = U.iso(new Date()), who = [l.first_name, l.last_name].filter(Boolean).join(' ') || U.displayPhone(l.phone);
  db.prepare("INSERT INTO messages (account_id, kind, channel, to_addr, subject, body, html, respect_window, scheduled_at, created_at) VALUES (?,'facturation','email',?,?,?,?,0,?,?)")
    .run(a.id, a.billing_email, `À facturer : ${who}${l.quote_ref ? `, devis ${l.quote_ref}` : ''}`, text, require('./engine').emailHtml(a, text), t, t);
  db.prepare('UPDATE leads SET billed_key=? WHERE id=?').run(key, l.id);
  require('./engine').logEvent(db, a.id, l.id, 'facturation', `Devis accepté envoyé à ${a.billing_email}`);
  return 1;
}
module.exports = { summary, handoff };
