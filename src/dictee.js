// Dictée d'un devis : « main-d'œuvre 8 heures à 55 euros, déplacement 35 euros, 2 mitigeurs à 189 euros » -> lignes.
// Avec l'assistant IA s'il est activé, sinon avec des règles simples. L'artisan relit toujours les lignes avant d'enregistrer.
const U = require('./util');
const AI = require('./ai');

const WORDS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12 };
const UNITS = [[/^(heures?|h)$/i, 'h'], [/^(jours?|j)$/i, 'jour'], [/^(m²|m2|mètres? carrés?|metres? carres?)$/i, 'm²'], [/^(mètres? courants?|mètres?|metres?|m)$/i, 'm'], [/^(pièces?|pieces?|pc)$/i, 'pc'], [/^(kg|kilos?)$/i, 'kg'], [/^(litres?|l)$/i, 'l'], [/^forfaits?$/i, 'forfait']];
const UNIT_RE = "mètres? carrés?|metres? carres?|mètres? courants?|m²|m2|heures?|jours?|mètres?|metres?|pièces?|pieces?|kilos?|litres?|forfaits?|kg|pc|h|m";
const unitOf = (s) => (UNITS.find(([re]) => re.test(String(s || '').trim())) || [])[1] || '';

function parseText(text) {
  const parts = String(text || '').replace(/\bvirgule\b/gi, ',').replace(/\b(?:à|a) la ligne\b/gi, '\n')
    // La dictée du téléphone met rarement des virgules : un prix termine en général une ligne.
    .replace(/(€|\beuros?\b)\s+(?!\d|de l|par\b|l'|le m|la p|du m|chac|hors|htva|\/|(?:avec )?tva)/gi, '$1, ')
    .split(/\n|;|\.\s|,\s+|\s+(?:et )?(?:puis|ensuite)\s+/i).map((s) => s.trim().replace(/^(?:et|plus)\s+/i, '').replace(/[.,]$/, '')).filter(Boolean);
  const out = [];
  for (const part of parts) {
    let s = part, price = null, vat = null, total = false, qty = 1, unit = '';
    s = s.replace(/\b(?:avec )?tva (?:à |de )?(\d{1,2}(?:[.,]\d)?)\s*(?:%|pour ?cents?)?/i, (m, r) => { vat = Number(r.replace(',', '.')); return ''; }).trim();
    const pm = s.match(/(?:(?:^|\s)(à|pour)\s+|:\s*)?(\d[\d\s.,]*?)\s*(?:€|euros?\b|eur\b)\s*(\d{1,2})?(?:\s*(?:hors tva|htva|hors taxe))?(?:\s*(?:de l'|par |l'|la |le |du |\/\s?)(heure|h|jour|pièce|m²|m2|mètre carré|mètre))?(?:\s*chacune?s?)?/i);
    if (pm) {
      price = U.parseNumber(`${pm[2]}${pm[3] ? `,${pm[3].padStart(2, '0')}` : ''}`);
      total = /pour/i.test(pm[1] || '');
      unit = unitOf(pm[4]);
      s = `${s.slice(0, pm.index)} ${s.slice(pm.index + pm[0].length)}`.trim();
    }
    const word = Object.keys(WORDS).join('|');
    const qu = s.match(new RegExp(`(?:^|\\s)(\\d+(?:[.,]\\d+)?|${word})\\s*(${UNIT_RE})(?=\\s|$)(?:\\s+(?:de |d'))?`, 'i'));
    const q0 = !qu && s.match(new RegExp(`^(\\d+(?:[.,]\\d+)?|${word})\\s+(?=\\D)`, 'i'));
    // « radiateurs acier 4 à 250 euros » : le nombre juste avant « à » est la quantité.
    const q1 = !qu && !q0 && /^à$/i.test(pm?.[1] || '') && s.match(/\s(\d{1,3})$/);
    const m = qu || q0 || q1;
    if (m) {
      qty = WORDS[m[1].toLowerCase()] || U.parseNumber(m[1]);
      if (qu) unit = unitOf(qu[2]);
      s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`.trim();
    }
    if (total && qty > 1 && price != null) { // « 3 vannes pour 90 euros » : 90 € en tout
      const each = Math.round(price / qty * 100) / 100;
      if (Math.abs(each * qty - price) < 0.005) price = each; else { s = `${s} (${qty}${unit ? ` ${unit}` : ''})`; qty = 1; unit = 'forfait'; }
    }
    s = s.replace(/\s+/g, ' ').replace(/^(?:de |d'|la |le |les )/i, '').replace(/\s+(?:à|pour|de)$/i, '').trim();
    if (!s && price == null) continue;
    out.push({ desc: s ? s[0].toUpperCase() + s.slice(1) : '', qty, unit, price, vat });
  }
  return out;
}

const finite = (n) => (Number.isFinite(Number(n)) && n !== null && n !== '' ? Number(n) : null);
/** Lignes prêtes pour l'éditeur : { lines, ai }. */
async function read(db, account, text) {
  let lines = null, ai = false;
  if (AI.enabled()) {
    try { lines = await AI.quoteLines(db, account, text); ai = true; } catch (e) { if (!(e instanceof AI.AiError)) throw e; }
  }
  lines = (lines || parseText(text)).slice(0, 40).map((l) => ({ desc: String(l.desc || '').slice(0, 300), qty: finite(l.qty) ?? 1, unit: String(l.unit || '').slice(0, 12), price: finite(l.price), vat: finite(l.vat) }));
  return { lines: lines.filter((l) => l.desc || l.price != null), ai };
}

module.exports = { parseText, read };
