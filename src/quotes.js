// Devis faits dans l'appli : lignes, TVA belge (ou française) ligne par ligne, totaux, numérotation et affichage.
const U = require('./util');
const Calc = require('../public/devis-calc');

// Taux proposés selon le pays de l'artisan : [taux, libellé court, mention imprimée sur le devis]
const VAT = {
  BE: [
    [21, 'TVA 21 %', ''],
    [6, 'TVA 6 %', "TVA 6 % : taux réduit pour la rénovation d'un logement occupé depuis plus de 10 ans, utilisé surtout comme habitation privée et facturée au consommateur final. En acceptant le devis, le client confirme ces conditions. La mention légale figurera aussi sur la facture."],
  ],
  FR: [
    [20, 'TVA 20 %', ''],
    [10, 'TVA 10 %', "TVA 10 % : taux intermédiaire pour l'amélioration d'un logement de plus de 2 ans. Le client confirme ces conditions en acceptant le devis."],
    [5.5, 'TVA 5,5 %', "TVA 5,5 % : taux réduit pour les travaux de rénovation énergétique d'un logement de plus de 2 ans."],
  ],
};
// Régime du devis entier : TVA normale (par ligne), autoliquidation (client assujetti) ou franchise de l'artisan.
const REGIMES = {
  normal: 'TVA normale (taux par ligne)',
  autoliq: 'Autoliquidation (client assujetti à la TVA)',
  franchise: 'Franchise de TVA (je ne facture pas de TVA)',
};
const REGIME_NOTE = {
  BE: {
    autoliq: "Autoliquidation : TVA due par le cocontractant (art. 20 de l'AR n° 1), client assujetti qui dépose des déclarations périodiques à la TVA.",
    franchise: 'Régime particulier de franchise des petites entreprises : TVA non applicable.',
  },
  FR: { autoliq: 'Autoliquidation : TVA due par le preneur (art. 283-2 nonies du CGI).', franchise: 'TVA non applicable, art. 293 B du CGI.' },
};

const ratesFor = (account) => VAT[U.countryOf(account)] || VAT.BE;
// Taux par défaut : 6 % (rénovation de logement) pour le bâtiment ; 21 % pour les métiers hors bâtiment (électroménager, déménagement).
const defaultRate = (account) => {
  const t = require('./trades').tradeOf(account);
  if (U.countryOf(account) === 'FR') return t.vat ? 20 : 10;
  return t.vat || 6;
};
const rateInfo = (account, rate) => ratesFor(account).find(([r]) => r === Number(rate)) || [Number(rate), `TVA ${String(rate).replace('.', ',')} %`, ''];

const num = (x) => { const n = U.parseNumber(x); return Number.isFinite(n) ? n : 0; };
const { round2 } = Calc;
const { eur: eur2 } = Calc;
const asArray = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const json = (v, fallback) => { try { return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
const MAX_LINES = 80;

/** Préférences de devis de l'artisan (page Réglages › Devis). */
const prefs = (account) => ({ regime: 'normal', iban: '', conditions: '', valid: 30, deposit: 0, ...json(account.quote_prefs, {}) });

/**
 * Lignes envoyées par le formulaire (champs répétés kind, desc, qty, unit, price, vat). Les lignes vides sont ignorées.
 * Renvoie { lines, errors } : un prix illisible est signalé, jamais remplacé par zéro en silence.
 */
function readLines(b, account, fallbackRate) {
  const k = asArray(b.kind), d = asArray(b.desc), q = asArray(b.qty), u = asArray(b.unit), p = asArray(b.price), v = asArray(b.vat_line);
  const rates = ratesFor(account).map(([r]) => r), lines = [], errors = [];
  for (let i = 0; i < d.length; i++) {
    const desc = String(d[i] || '').trim().slice(0, 300), kind = ['titre', 'option'].includes(k[i]) ? k[i] : undefined;
    const priceTxt = String(p[i] ?? '').trim(), qtyTxt = String(q[i] ?? '').trim();
    if (!desc) { if (priceTxt && kind !== 'titre') errors.push(`Une ligne à ${priceTxt} € n'a pas de description.`); else continue; }
    if (kind === 'titre') { lines.push({ kind, desc }); continue; }
    const price = U.parseNumber(priceTxt), qty = qtyTxt === '' ? 1 : U.parseNumber(qtyTxt), vat = Number(v[i]);
    if (desc && !Number.isFinite(price)) errors.push(priceTxt ? `Prix illisible pour « ${desc} » : ${priceTxt}` : `Il manque le prix de « ${desc} » (tapez 0 si c'est offert).`);
    if (!Number.isFinite(qty)) errors.push(`Quantité illisible pour « ${desc} » : ${qtyTxt}`);
    lines.push({ ...(kind ? { kind } : {}), desc, qty: Number.isFinite(qty) ? qty : 1, unit: String(u[i] || '').trim().slice(0, 12), price: Number.isFinite(price) ? round2(price) : 0,
      vat: v[i] !== undefined && rates.includes(vat) ? vat : fallbackRate, raw: { qty: qtyTxt, price: priceTxt } });
  }
  if (lines.length > MAX_LINES) errors.push(`Un devis peut contenir ${MAX_LINES} lignes au maximum.`);
  return { lines, errors };
}

/** Lignes du brouillon, avec le taux de chaque ligne (les anciens devis n'en avaient qu'un pour tout le devis). */
function parse(lead) {
  const l = json(lead.quote_lines, []);
  if (!Array.isArray(l)) return [];
  return l.map((x) => (x.kind === 'titre' || x.vat != null ? x : { ...x, vat: lead.quote_vat ?? 0 }));
}
/** Régime du devis. Ancien format belge : « 0 % » voulait dire autoliquidation. */
const regimeOf = (account, lead) => (REGIMES[lead.quote_regime] ? lead.quote_regime : lead.quote_vat === 0 ? 'autoliq' : lead.quote_lines ? 'normal' : prefs(account).regime);

/** Contenu du brouillon en cours : tout ce que l'accord du client engage. */
function draft(account, lead) {
  return {
    ref: lead.quote_ref || '', lines: parse(lead), regime: regimeOf(account, lead),
    discount: json(lead.quote_discount, null), deposit: json(lead.quote_deposit, null),
    notes: lead.quote_notes || '', valid_days: lead.quote_valid_days || null, client_vat: lead.client_vat || '',
    withdraw: lead.quote_withdraw === 'non' ? 'non' : 'oui',
  };
}
/** Totaux : totals(lignes, taux unique) ou totals(lignes, { regime, discount, deposit, chosen }). */
const totals = (lines, o) => (o && typeof o === 'object' ? Calc.compute(lines, o) : Calc.compute(lines.map((l) => ({ ...l, vat: Number(o) || 0 })), {}));

/** Prochain numéro de devis de l'artisan : 2026-001, 2026-002… */
function nextRef(db, account) {
  const y = U.parisParts(new Date()).y;
  const refs = db.prepare(`SELECT quote_ref r FROM leads WHERE account_id=? AND quote_ref LIKE ? UNION SELECT ref FROM quote_versions WHERE account_id=? AND ref LIKE ?`)
    .all(account.id, `${y}-%`, account.id, `${y}-%`).map((x) => parseInt(x.r.slice(5), 10)).filter(Number.isFinite);
  return `${y}-${String((refs.length ? Math.max(...refs) : 0) + 1).padStart(3, '0')}`;
}
/** Autre client de l'artisan qui porte déjà ce numéro de devis. */
const refOwner = (db, account, ref, leadId) => (ref ? db.prepare('SELECT * FROM leads WHERE account_id=? AND id<>? AND lower(trim(quote_ref))=lower(trim(?)) LIMIT 1').get(account.id, leadId, ref) : null);

/** Ce qui empêche d'envoyer ce devis au client. Liste de phrases ; vide = prêt. */
function problems(db, account, lead) {
  const c = draft(account, lead), out = [];
  if (!c.lines.length) {
    // Devis fait dans un autre logiciel : il faut au moins un montant ou un fichier.
    return lead.quote_amount > 0 || require('./quotefiles').info(db, lead.id) ? [] : ['Ajoutez au moins une ligne au devis.'];
  }
  if (lead.status === 'termine') out.push('Ce chantier est terminé : pour un nouveau devis, créez une nouvelle demande, puis utilisez « Copier un ancien devis ».');
  if (!(totals(c.lines, c).ttc > 0)) out.push("Le total du devis est de 0 € ou moins : vérifiez les prix avant de l'envoyer.");
  const other = refOwner(db, account, c.ref, lead.id);
  if (other) out.push(`Le n° ${c.ref} est déjà utilisé pour ${[other.first_name, other.last_name].filter(Boolean).join(' ') || 'un autre client'}. Prochain numéro libre : ${nextRef(db, account)}.`);
  if (c.regime === 'autoliq' && !c.client_vat) out.push("Autoliquidation : indiquez le n° de TVA du client. Sans numéro (un particulier, par exemple), ce régime ne s'applique pas.");
  if (U.countryOf(account) === 'BE' && c.regime === 'normal' && !lead.quote_vat_ok && Calc.fossilLines(c.lines).length)
    out.push('Chaudière gaz ou mazout à 6 % : le taux est en principe de 21 %. Corrigez les lignes signalées, ou cochez « J\'ai vérifié ».');
  return out;
}

const L = {
  fr: { desc: 'Description', qty: 'Qté', unit: 'Unité', price: 'Prix unit. HTVA', total: 'Total HTVA', ht: 'Total HTVA', sum: 'Sous-total HTVA', disc: 'Remise', vat: 'TVA', on: 'sur', ttc: 'Total TVAC', plainPrice: 'Prix unitaire', plainTotal: 'Total', toPay: 'Total à payer', option: 'En option', notIn: 'non compris dans le total', valid: (d) => `Devis valable ${d} jours.`, until: (d) => `Devis valable jusqu'au ${d}.`, client: 'Client', date: 'Date', quote: 'Devis', deposit: 'Acompte à la commande', balance: 'Solde', clientVat: 'N° de TVA' },
  nl: { desc: 'Omschrijving', qty: 'Aantal', unit: 'Eenheid', price: 'Eenheidsprijs excl. btw', total: 'Totaal excl. btw', ht: 'Totaal excl. btw', sum: 'Subtotaal excl. btw', disc: 'Korting', vat: 'Btw', on: 'op', ttc: 'Totaal incl. btw', plainPrice: 'Eenheidsprijs', plainTotal: 'Totaal', toPay: 'Te betalen', option: 'Optioneel', notIn: 'niet inbegrepen in het totaal', valid: (d) => `Offerte geldig gedurende ${d} dagen.`, until: (d) => `Offerte geldig tot ${d}.`, client: 'Klant', date: 'Datum', quote: 'Offerte', deposit: 'Voorschot bij bestelling', balance: 'Saldo', clientVat: 'Btw-nummer' },
};
const NOTE_NL = {
  6: 'Btw 6 %: verlaagd tarief voor de renovatie van een woning die al meer dan 10 jaar bewoond is, hoofdzakelijk als privéwoning gebruikt en gefactureerd aan de eindverbruiker. Door de offerte te aanvaarden bevestigt de klant deze voorwaarden. De wettelijke vermelding komt ook op de factuur.',
  autoliq: 'Verlegging van heffing: btw te voldoen door de medecontractant (art. 20 KB nr. 1), btw-plichtige klant die periodieke aangiften indient.',
  franchise: 'Bijzondere vrijstellingsregeling kleine ondernemingen: btw niet toepasselijk.',
};
// Unités connues, traduites pour un client néerlandophone ; une unité inconnue reste telle quelle.
const UNIT_NL = { forfait: 'forfait', ft: 'forfait', h: 'u', heure: 'uur', heures: 'uur', jour: 'dag', jours: 'dagen', j: 'dag', pc: 'st.', pce: 'st.', 'pièce': 'stuk', 'pièces': 'stuks', piece: 'stuk', semaine: 'week', semaines: 'weken', mois: 'maand', 'mètre': 'm', 'mètres': 'm', litre: 'l', litres: 'l', sac: 'zak', sacs: 'zakken', ensemble: 'geheel', ens: 'geheel', lot: 'geheel' };
const unitLabel = (u, lang) => (lang === 'nl' && UNIT_NL[String(u || '').trim().toLowerCase().replace(/\.$/, '')]) || u || '';
const labels = (lang) => L[lang === 'nl' ? 'nl' : 'fr'];
const { pct } = Calc;

/** Mentions de TVA à imprimer sous les totaux. */
function vatNotes(account, core, tot, lang = 'fr') {
  if (core.regime !== 'normal') return [lang === 'nl' ? NOTE_NL[core.regime] : REGIME_NOTE[U.countryOf(account)][core.regime]];
  return tot.vats.map((v) => (lang === 'nl' ? NOTE_NL[v.rate] : rateInfo(account, v.rate)[2])).filter(Boolean);
}
/** Lignes de totaux [libellé, montant, important], communes à la page du client et au PDF. */
const sumRows = (core, tot, lang = 'fr') => Calc.sumRows(core, tot, labels(lang));
const sumHtml = (core, tot, lang) => sumRows(core, tot, lang).map(([l, v, big]) => `<div${big ? ' class="big"' : ''}><span>${U.esc(l)}</span><b>${eur2(v)}</b></div>`).join('');

/** Tableau du devis (page client, aperçu). core = contenu figé ou brouillon ; tick = le client peut cocher les options. */
function table(account, core, lang = 'fr', { chosen = [], tick = false } = {}) {
  const t = labels(lang);
  if (!core.lines.length) return '';
  const vat = core.regime === 'normal', tot = totals(core.lines, { ...core, chosen });
  const mixed = vat && new Set(core.lines.filter((l) => l.kind !== 'titre').map((l) => l.vat)).size > 1;
  const row = (l, i) => {
    if (l.kind === 'titre') return `<tr class="qt"><td colspan="4">${U.esc(l.desc)}</td></tr>`;
    const opt = l.kind === 'option', on = chosen.includes(i);
    const box = !opt ? '' : tick ? `<input type="checkbox" name="opt" value="${i}" form="accept" data-opt aria-label="${U.esc(l.desc)}" ${on ? 'checked' : ''}> ` : on ? '✓ ' : '';
    return `<tr${opt ? ` class="qo${on ? ' on' : ''}"` : ''}><td>${opt ? '<label>' : ''}${box}${U.esc(l.desc)}${opt ? `</label><span class="small muted"><br>${t.option}${on ? '' : `, ${t.notIn}`}</span>` : ''}${mixed ? ` <span class="small muted" style="white-space:nowrap">· ${t.vat} ${pct(l.vat)}</span>` : ''}</td><td class="n">${String(l.qty).replace('.', ',')}${l.unit ? ' ' + U.esc(unitLabel(l.unit, lang)) : ''}<span class="pu-m"><br>× ${eur2(l.price)}</span></td><td class="n">${eur2(l.price)}</td><td class="n">${eur2(tot.lineTotals[i])}</td></tr>`;
  };
  return `<table class="quote"><thead><tr><th>${t.desc}</th><th class="n">${t.qty}</th><th class="n">${vat ? t.price : t.plainPrice}</th><th class="n">${vat ? t.total : t.plainTotal}</th></tr></thead><tbody>
${core.lines.map(row).join('')}
</tbody></table>
<div class="qsum" data-qsum>${sumHtml(core, tot, lang)}</div>
${vatNotes(account, core, tot, lang).map((n) => `<p class="small muted">${U.esc(n)}</p>`).join('')}${core.notes ? `<p style="white-space:pre-wrap">${U.esc(core.notes)}</p>` : ''}`;
}

module.exports = { VAT, REGIMES, MAX_LINES, Calc, prefs, ratesFor, defaultRate, rateInfo, readLines, parse, regimeOf, draft, totals, nextRef, refOwner, problems, vatNotes, sumRows, sumHtml, table, eur2, num, pct, L, labels, unitLabel, json };
