// Lecture d'un devis fait ailleurs, pour éviter à l'artisan de tout ressaisir : montant, n° de devis, coordonnées du client.
// 1) le texte (e-mail, texte du PDF) est lu par de simples règles, sans aucun service extérieur ;
// 2) si l'assistant IA est activé, il complète ce qui manque (indispensable pour une photo de devis).
// Tout ce qui est trouvé reste une proposition : l'artisan voit et corrige les champs avant d'enregistrer.
const zlib = require('node:zlib');
const U = require('./util');

/** Texte d'un PDF « numérique » (exporté depuis un logiciel, un navigateur ou Word). Un PDF scanné ne contient pas de texte : il faut l'IA. */
function pdfText(buf) {
  if (!Buffer.isBuffer(buf) || buf.subarray(0, 5).toString('latin1') !== '%PDF-') return '';
  try {
    const objs = pdfObjects(buf);
    const fonts = fontMaps(objs);
    const chunks = [];
    let total = 0;
    for (const o of objs.values()) {
      if (!o.stream || /\/(Subtype\s*\/(Image|XML)|Type\s*\/(XRef|ObjStm|Metadata))/.test(o.dict) || /\/Length1|\/FontFile/.test(o.dict)) continue;
      const txt = textOps(o.stream.toString('latin1'), fonts);
      if (txt) { chunks.push(txt); total += txt.length; }
      if (total > 200000) break;
    }
    return chunks.join('\n').replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').trim();
  } catch { return ''; }
}

/** Objets du PDF : dictionnaire (texte) et flux décompressé, y compris ceux rangés dans des « flux d'objets ». */
function pdfObjects(buf) {
  const raw = buf.toString('latin1');
  const objs = new Map(), budget = { left: MAX_TOTAL };
  const re = /(\d+)\s+\d+\s+obj\b/g;
  let m;
  while ((m = re.exec(raw)) && objs.size < 20000) {
    const start = m.index + m[0].length;
    const end = raw.indexOf('endobj', start);
    if (end < 0) break;
    let dict = raw.slice(start, end), stream = null;
    const si = dict.search(/\bstream\r?\n/);
    if (si >= 0) {
      const s0 = start + si + dict.slice(si).match(/^stream\r?\n/)[0].length;
      const e0 = raw.indexOf('endstream', s0);
      dict = dict.slice(0, si);
      stream = e0 > 0 ? decodeStream(buf.subarray(s0, e0), dict, budget) : null;
    }
    objs.set(Number(m[1]), { dict, stream });
    re.lastIndex = end;
  }
  for (const o of [...objs.values()]) {
    if (!/\/Type\s*\/ObjStm/.test(o.dict) || !o.stream) continue;
    const n = Number((o.dict.match(/\/N\s+(\d+)/) || [])[1]), first = Number((o.dict.match(/\/First\s+(\d+)/) || [])[1]);
    const s = o.stream.toString('latin1');
    const head = s.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) {
      const num = head[2 * i], off = head[2 * i + 1], next = i + 1 < n ? head[2 * i + 3] : s.length - first;
      if (!objs.has(num)) objs.set(num, { dict: s.slice(first + off, first + next), stream: null });
    }
  }
  return objs;
}
// Un PDF piégé de quelques centaines de Ko peut se décompresser en plusieurs Go : on plafonne chaque flux et le total.
const MAX_STREAM = 8 * 1024 * 1024, MAX_TOTAL = 32 * 1024 * 1024;
function decodeStream(data, dict, budget) {
  const filters = (dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/) || [])[1] || '';
  if (!filters) return data;
  if (!/^\[?\s*\/FlateDecode\s*\]?$/.test(filters.trim())) return null; // images (DCT…) et filtres rares : ignorés
  if (budget.left <= 0) return null;
  const maxOutputLength = Math.min(MAX_STREAM, budget.left);
  let out = null;
  try { out = zlib.inflateSync(data, { maxOutputLength }); } catch (e) {
    if (e.code === 'ERR_BUFFER_TOO_LARGE') { budget.left -= maxOutputLength; return null; }
    try { out = zlib.inflateSync(data, { maxOutputLength, finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { return null; }
  }
  budget.left -= out.length;
  return out;
}

/** Polices nommées dans les ressources des pages (/F4 …) -> table code -> texte (ToUnicode). */
function fontMaps(objs) {
  const out = {};
  const ref = (s) => { const x = String(s || '').match(/^\s*(\d+)\s+\d+\s+R/); return x ? objs.get(Number(x[1])) : null; };
  for (const o of objs.values()) {
    for (const fm of o.dict.matchAll(/\/Font\s*(<<(?:[^<>]|<<[^<>]*>>)*>>|\d+\s+\d+\s+R)/g)) {
      const fontDict = fm[1].startsWith('<<') ? fm[1] : (ref(fm[1]) || {}).dict || '';
      for (const [, name, num] of fontDict.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
        if (out[name]) continue;
        const font = objs.get(Number(num));
        const tu = font && font.dict.match(/\/ToUnicode\s+(\d+\s+\d+\s+R)/);
        const cm = tu && ref(tu[1]);
        if (cm && cm.stream) out[name] = parseCMap(cm.stream.toString('latin1'));
      }
    }
  }
  return out;
}
function parseCMap(s) {
  const map = new Map();
  const hex = (h) => { const b = Buffer.from(h.length % 2 ? h + '0' : h, 'hex'); let t = ''; for (let i = 0; i + 1 < b.length; i += 2) t += String.fromCharCode(b.readUInt16BE(i)); return t; };
  const cs = s.match(/begincodespacerange\s*<([0-9a-f]+)>/i);
  const bytes = cs ? Math.max(1, cs[1].length / 2) : 2;
  for (const blk of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, src, dst] of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]*)>/gi)) map.set(parseInt(src, 16), hex(dst));
  for (const blk of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const [, lo, hi, dst, arr] of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]*)>|\[([^\]]*)\])/gi)) {
      const a = parseInt(lo, 16), z = Math.min(parseInt(hi, 16), a + 5000);
      if (arr) { const items = [...arr.matchAll(/<([0-9a-f]*)>/gi)].map((x) => hex(x[1])); for (let c = a; c <= z && c - a < items.length; c++) map.set(c, items[c - a]); }
      else { const base = hex(dst); for (let c = a; c <= z; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - a))); }
    }
  return { map, bytes };
}

/** Chaînes des opérateurs de texte (Tj, TJ, ', ") d'un flux de contenu, décodées avec la police en cours. */
function textOps(s, fonts = {}) {
  if (!/\bBT\b/.test(s) || !/(Tj|TJ|')/.test(s)) return '';
  const out = [];
  let font = null;
  const lit = (str) => str.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (x, c) => ({ n: '\n', r: '', t: ' ', b: '', f: '', '(': '(', ')': ')', '\\': '\\' }[c] ?? (/^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : '')));
  const decode = (bytes) => {
    if (!font) return bytes;
    let t = '';
    for (let i = 0; i + font.bytes <= bytes.length; i += font.bytes) {
      let code = 0;
      for (let k = 0; k < font.bytes; k++) code = code * 256 + bytes.charCodeAt(i + k);
      t += font.map.get(code) ?? '';
    }
    return t;
  };
  const str = (p) => (p[0] === '<' ? decode(Buffer.from(p.slice(1, -1).replace(/\s/g, ''), 'hex').toString('latin1')) : decode(lit(p.slice(1, -1))));
  const tokens = /\/([^\s/<>[\]()]+)\s+[-\d.]+\s+Tf|\[((?:\\.|[^\]\\])*)\]\s*TJ|(\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]*>)\s*(?:Tj|'|")|(?:(-?[\d.]+)\s+(-?[\d.]+)\s+)?\b(T\*|Td|TD|ET)\b/g;
  let m;
  while ((m = tokens.exec(s))) {
    if (m[1]) { font = fonts[m[1]] || null; continue; }
    // Déplacement sur la même ligne (crénage, cellule voisine) : pas de retour à la ligne.
    if (m[6]) { if (/^T[dD]$/.test(m[6]) && m[5] !== undefined && Math.abs(Number(m[5])) < 0.01) { if (Number(m[4]) > 30) out.push(' '); } else out.push('\n'); continue; }
    if (m[3] !== undefined) { out.push(str(m[3])); continue; }
    for (const p of m[2].match(/\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]*>|-?\d+(?:\.\d+)?/g) || []) {
      if (p[0] === '(' || p[0] === '<') out.push(str(p));
      else if (Number(p) < -200) out.push(' ');
    }
  }
  return out.join('').replace(/\n{2,}/g, '\n').trim();
}

/** « 4 850,50 », « 4.850,50 », « 4,850.50 », « 4850 » -> 4850.5 */
function parseAmount(v) {
  let t = String(v || '').replace(/[\s\u00a0\u202f']/g, '').replace(/€|eur(os?)?/gi, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (lc >= 0) t = /,\d{3}$/.test(t) && (t.match(/,/g) || []).length > 1 ? t.replace(/,/g, '') : t.replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, '');
  else if (ld >= 0 && /\.\d{3}$/.test(t)) t = t.replace(/\./g, '');
  const n = parseFloat(t);
  return n > 0 && n < 10000000 ? Math.round(n * 100) / 100 : null;
}

const NUM = '(\\d{1,3}(?:[ .\\u00a0\\u202f]\\d{3})+(?:[,.]\\d{1,2})?|\\d+(?:[,.]\\d{1,2})?)';
// Libellés du total à payer, du plus sûr au moins sûr (FR et NL).
const TOTAL_LABELS = [
  /total\s*(?:g[ée]n[ée]ral\s*)?(?:ttc|tvac|t\.v\.a\.c\.?|tva\s*comprise|tva\s*incluse)/i, /net\s*[àa]\s*payer|montant\s*[àa]\s*payer|[àa]\s*payer|reste\s*[àa]\s*payer/i,
  /totaal\s*(?:incl\.?|inclusief)\s*btw|te\s*betalen|totaal\s*bedrag|tvac|ttc/i, /montant\s*total|total\s*du\s*devis|totaal|total/i,
];

/** Ce que l'on peut lire sans IA dans un texte de devis ou d'e-mail. */
function parseText(text, { ignoreEmails = [], ignorePhones = [], country = 'BE' } = {}) {
  const t = String(text || '');
  const out = {};
  const lines = t.split(/\r?\n/);
  for (const label of TOTAL_LABELS) {
    const found = [];
    lines.forEach((line, i) => {
      if (!label.test(line)) return;
      const after = line.slice(line.search(label)) + ' ' + (lines[i + 1] || '');
      for (const m of after.matchAll(new RegExp(`${NUM}\\s*(?:€|eur)|(?:€|eur)\\s*${NUM}|${NUM}`, 'gi'))) {
        const n = parseAmount(m[1] || m[2] || m[3]);
        if (n && !/^(19|20)\d\d$/.test(String(n)) && !/^\d{1,2}$/.test(String(n))) found.push(n);
      }
    });
    if (found.length) { out.amount = Math.max(...found); break; }
  }
  const ref = t.match(/(?:devis|offre|offerte|quote|proposition)\s*(?:n[°ºo]\.?|nr\.?|num[ée]ro|nummer|#|:)?\s*:?\s*([A-Z0-9][A-Z0-9\-/_.]{1,24})/i);
  if (ref && /\d/.test(ref[1])) out.quote_ref = ref[1].replace(/[.\-/]+$/, '');
  const skipE = new Set(ignoreEmails.map((e) => String(e || '').toLowerCase()).filter(Boolean));
  const emails = [...new Set((t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map((e) => e.toLowerCase()))]
    .filter((e) => !skipE.has(e) && !/^(no-?reply|ne-?pas-?repondre|mailer-daemon|postmaster)@/.test(e) && !skipDomain(e, skipE));
  if (emails.length) out.email = emails[0];
  const skipP = new Set(ignorePhones.filter(Boolean));
  for (const m of t.matchAll(/(?:\+|00)?\d[\d .\/-]{7,16}\d/g)) {
    const p = U.normalizePhone(m[0], country);
    if (p && U.isMobile(p) && !skipP.has(p)) { out.phone = p; break; }
  }
  return out;
}
const skipDomain = (e, skip) => [...skip].some((s) => s.startsWith('@') && e.endsWith(s));

/**
 * Lit un devis (fichier et/ou texte). Renvoie { first_name, last_name, email, phone, quote_amount, quote_ref, sent_on, source }
 * avec seulement les champs trouvés. `ai` : module ai.js (ou null), `db` + `account` pour l'IA et pour ignorer les coordonnées de l'artisan.
 */
async function extract({ db, account, ai = null, file = null, text = '', ignoreEmails = [] }) {
  const mime = file && file.data ? require('./quotefiles').sniff(file.data) : null;
  const pdf = mime === 'application/pdf' ? pdfText(file.data) : '';
  const ignore = { ignoreEmails: [account.email, ...ignoreEmails], ignorePhones: [account.phone], country: U.countryOf(account) };
  // Le PDF d'abord (c'est le devis lui-même), puis le texte de l'e-mail pour ce qui manque.
  const fromPdf = parseText(pdf, ignore), fromText = parseText(text, ignore);
  const found = { ...fromText, ...fromPdf };
  const out = {};
  if (found.amount) out.quote_amount = found.amount;
  if (found.quote_ref) out.quote_ref = found.quote_ref;
  if (found.email) out.email = found.email;
  if (found.phone) out.phone = found.phone;
  out.source = 'texte';
  const needAi = mime && (!out.quote_amount || !out.email && !out.phone || mime !== 'application/pdf');
  if (ai && ai.enabled() && needAi) {
    try {
      const j = await ai.readQuote(db, account, { data: file.data, mime, text: text.slice(0, 4000) });
      const own = (e) => [account.email, ...ignoreEmails].map((x) => String(x || '').toLowerCase()).includes(String(e || '').toLowerCase());
      if (!out.quote_amount && parseAmount(j.amount)) out.quote_amount = parseAmount(j.amount);
      if (!out.quote_ref && j.quote_ref) out.quote_ref = String(j.quote_ref).slice(0, 30);
      if (!out.email && /@/.test(j.email || '') && !own(j.email)) out.email = String(j.email).trim().toLowerCase().slice(0, 120);
      const p = U.normalizePhone(j.phone, U.countryOf(account));
      if (!out.phone && p && p !== account.phone) out.phone = p;
      if (j.first_name) out.first_name = String(j.first_name).slice(0, 60);
      if (j.last_name) out.last_name = String(j.last_name).slice(0, 60);
      if (/^\d{4}-\d{2}-\d{2}$/.test(j.date || '')) out.sent_on = j.date;
      out.source = 'ia';
    } catch (e) { out.ai_error = e.message; }
  }
  return out;
}

module.exports = { pdfText, parseText, parseAmount, extract };
