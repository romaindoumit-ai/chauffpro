// Devis faits dans l'appli : lignes, TVA belge (ou française), totaux, numérotation et affichage.
const U = require('./util');

// Taux proposés selon le pays de l'artisan : [taux, libellé court, explication]
const VAT = {
  BE: [
    [21, 'TVA 21 %', ''],
    [6, 'TVA 6 %', "Taux réduit pour la rénovation d'un logement privé de plus de 10 ans : le client confirme ces conditions en acceptant le devis."],
    [0, 'Autoliquidation', 'Autoliquidation : TVA due par le cocontractant (client assujetti, art. 20 AR n° 1).'],
  ],
  FR: [
    [20, 'TVA 20 %', ''],
    [10, 'TVA 10 %', "Taux intermédiaire pour l'amélioration d'un logement de plus de 2 ans : le client confirme ces conditions en acceptant le devis."],
    [5.5, 'TVA 5,5 %', "Taux réduit pour les travaux de rénovation énergétique d'un logement de plus de 2 ans."],
  ],
};
const ratesFor = (account) => VAT[U.countryOf(account)] || VAT.BE;
// Taux par défaut : 6 % (rénovation de logement) pour le bâtiment ; 21 % pour les métiers hors bâtiment (électroménager, déménagement).
const defaultRate = (account) => {
  const t = require('./trades').tradeOf(account);
  if (U.countryOf(account) === 'FR') return t.vat ? 20 : 10;
  return t.vat || 6;
};
const rateInfo = (account, rate) => ratesFor(account).find(([r]) => r === Number(rate)) || [Number(rate), `TVA ${rate} %`, ''];

const num = (x) => { const n = parseFloat(String(x ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const typed = (x) => { const n = U.parseNumber(x); return Number.isFinite(n) ? n : 0; }; // saisie de l'artisan (« 1.250,50 ») ; num() relit les nombres déjà enregistrés
const round2 = (n) => Math.round(n * 100) / 100;
const eur2 = (n) => Number(n || 0).toLocaleString('fr-BE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const asArray = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Lignes envoyées par le formulaire (champs répétés desc, qty, unit, price). Les lignes vides sont ignorées. */
function linesFromForm(b) {
  const d = asArray(b.desc), q = asArray(b.qty), u = asArray(b.unit), p = asArray(b.price);
  const out = [];
  for (let i = 0; i < d.length; i++) {
    const desc = String(d[i] || '').trim().slice(0, 300);
    if (!desc) continue;
    out.push({ desc, qty: typed(q[i]) || 1, unit: String(u[i] || '').trim().slice(0, 12), price: round2(typed(p[i])) });
  }
  return out.slice(0, 40);
}

function parse(lead) { try { const l = JSON.parse(lead.quote_lines || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } }

function totals(lines, rate) {
  const ht = round2(lines.reduce((s, l) => s + num(l.qty) * num(l.price), 0));
  const tva = round2(ht * (Number(rate) || 0) / 100);
  return { ht, tva, ttc: round2(ht + tva) };
}

/** Prochain numéro de devis de l'artisan : 2026-001, 2026-002… */
function nextRef(db, account) {
  const y = new Date().getFullYear();
  const refs = db.prepare(`SELECT quote_ref FROM leads WHERE account_id=? AND quote_ref LIKE ?`).all(account.id, `${y}-%`).map((r) => parseInt(r.quote_ref.slice(5), 10)).filter(Number.isFinite);
  return `${y}-${String((refs.length ? Math.max(...refs) : 0) + 1).padStart(3, '0')}`;
}

const L = {
  fr: { desc: 'Description', qty: 'Qté', unit: 'Unité', price: 'Prix unit. HTVA', total: 'Total HTVA', ht: 'Total HTVA', ttc: 'Total TVAC', valid: (d) => `Devis valable ${d} jours.`, client: 'Client', date: 'Date', quote: 'Devis' },
  nl: { desc: 'Omschrijving', qty: 'Aantal', unit: 'Eenheid', price: 'Eenheidsprijs excl. btw', total: 'Totaal excl. btw', ht: 'Totaal excl. btw', ttc: 'Totaal incl. btw', valid: (d) => `Offerte geldig gedurende ${d} dagen.`, client: 'Klant', date: 'Datum', quote: 'Offerte' },
};
const VAT_NL = { 'TVA 21 %': 'Btw 21 %', 'TVA 6 %': 'Btw 6 %', Autoliquidation: 'Verlegging van heffing' };
const NOTE_NL = {
  6: 'Verlaagd tarief voor de renovatie van een privéwoning ouder dan 10 jaar: de klant bevestigt deze voorwaarden door de offerte te aanvaarden.',
  0: 'Verlegging van heffing: btw te voldoen door de medecontractant (btw-plichtige klant, art. 20 KB nr. 1).',
};

/** Tableau du devis (page client, impression, aperçu dans l'appli). */
function table(account, lead, lang = 'fr') {
  const t = L[lang === 'nl' ? 'nl' : 'fr'];
  const lines = parse(lead);
  if (!lines.length) return '';
  const rate = lead.quote_vat ?? defaultRate(account);
  const [, vatLabel, vatNote] = rateInfo(account, rate);
  const tot = totals(lines, rate);
  const note = lang === 'nl' ? NOTE_NL[rate] || '' : vatNote;
  return `<table class="quote"><thead><tr><th>${t.desc}</th><th class="n">${t.qty}</th><th class="n">${t.price}</th><th class="n">${t.total}</th></tr></thead><tbody>
${lines.map((l) => `<tr><td>${U.esc(l.desc)}</td><td class="n">${String(l.qty).replace('.', ',')}${l.unit ? ' ' + U.esc(l.unit) : ''}<span class="pu-m"><br>× ${eur2(l.price)}</span></td><td class="n">${eur2(l.price)}</td><td class="n">${eur2(num(l.qty) * num(l.price))}</td></tr>`).join('')}
</tbody></table>
<div class="qsum"><div><span>${t.ht}</span><b>${eur2(tot.ht)}</b></div><div><span>${U.esc(lang === 'nl' ? VAT_NL[vatLabel] || vatLabel : vatLabel)}</span><b>${eur2(tot.tva)}</b></div><div class="big"><span>${t.ttc}</span><b>${eur2(tot.ttc)}</b></div></div>
${note ? `<p class="small muted">${U.esc(note)}</p>` : ''}${lead.quote_notes ? `<p style="white-space:pre-wrap">${U.esc(lead.quote_notes)}</p>` : ''}
${lead.quote_valid_days ? `<p class="small muted">${t.valid(lead.quote_valid_days)}</p>` : ''}`;
}

module.exports = { VAT, ratesFor, defaultRate, rateInfo, linesFromForm, parse, totals, nextRef, table, eur2, L };
