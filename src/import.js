// Import des contacts d'un artisan (anciens clients) : CSV (Gmail, Outlook, tableur), Excel .xlsx et vCard (.vcf, téléphone).
// Aucune dépendance : le .xlsx est un ZIP lu avec zlib, le reste est du texte.
const zlib = require('node:zlib');
const U = require('./util');

const MAX_ROWS = 5000;

// ---------- Champs d'Ouvrago vers lesquels on peut envoyer une colonne ----------
const FIELDS = {
  '': 'Ne pas importer',
  first_name: 'Prénom',
  last_name: 'Nom',
  full_name: 'Nom complet (prénom + nom)',
  company: 'Société',
  phone: 'Téléphone',
  email: 'E-mail',
  address: 'Adresse (rue et n°)',
  postal_code: 'Code postal',
  city: 'Ville / commune',
  address_full: 'Adresse complète (sur une ligne)',
  work_type: 'Projet / travaux',
  last_service: 'Date du dernier passage',
  notes: 'Notes',
};

// En-têtes reconnus (FR, NL, EN : exports Gmail, Outlook, iPhone, tableurs). Comparés sans accents ni ponctuation.
const GUESS = [
  [/\b(label|type|libelle|etiquette)\b|^(e ?mail|phone|address|adresse|website|relation|event|im) ?\d* ?- ?(label|type)/, ''],
  [/^(first|given) ?name$|^prenom|^voornaam|^pr[eé]nom/, 'first_name'],
  [/^(middle|additional) ?name|^deuxieme prenom|^tweede voornaam|^(name )?(prefix|suffix)|^titre|^suffixe/, ''],
  [/^(last|family|sur) ?name$|^nom( de famille)?$|^achternaam|^familienaam|^naam$/, 'last_name'],
  [/^(full |display )?name$|^nom complet|^nom et prenom|^nom prenom|^prenom nom|^client$|^contact$|^volledige naam|^klant/, 'full_name'],
  [/organi[sz]ation|^company|^societe|^entreprise|^bedrijf|^firma/, 'company'],
  [/e ?-?mail|courriel|adresse de messagerie|^mail/, 'email'],
  [/phone|^tel|^gsm|^mobile?|^portable|^telefoon|^mobiel|^numero$|^n(um)? ?tel/, 'phone'],
  [/postal ?code|zip|^code postal|^cp$|^postcode|postnummer/, 'postal_code'],
  [/city|^ville|^commune|^localite|^gemeente|^plaats|^woonplaats|^stad/, 'city'],
  [/formatted|adresse complete|^adresse postale|^volledig adres/, 'address_full'],
  [/street|^rue|^adresse|^address|^straat|^adres/, 'address'],
  [/dernier (passage|entretien)|derniere (intervention|visite)|^date (du )?(passage|entretien|intervention|chantier)|laatste onderhoud|last service/, 'last_service'],
  [/^(projet|travaux|prestation|intervention|type de travaux|werken|project)$/, 'work_type'],
  [/^notes?$|^remarques?|^commentaires?|^opmerking|^memo|^description/, 'notes'],
];

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Devine la correspondance de chaque colonne d'après son en-tête. */
function guessMapping(columns) {
  return columns.map((c) => {
    const h = norm(c);
    if (!h) return '';
    // Colonnes secondaires des exports Outlook / Gmail qu'on ne veut pas (pays, région, boîte postale, fax, web…)
    if (/country|^pays|region|state|province|po box|boite postale|fax|web|url|site|birthday|anniversaire|geboorte|photo|group|labels|categor|sensitivity|priority|gender|language|initials|nickname|job|title|fonction|department|manager|assistant|spouse|children|hobby|user ?\d|custom|^im|skype|^id$/.test(h)) return '';
    for (const [re, f] of GUESS) if (re.test(h)) return f;
    return '';
  });
}

// ---------- Lecture du fichier ----------

/** Texte d'un fichier : UTF-8 (avec ou sans BOM), UTF-16, sinon Windows-1252 (CSV d'Excel en français). */
function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

/** CSV : séparateur deviné (; , tabulation |), guillemets, retours à la ligne dans les cellules. */
function parseCsv(text) {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const count = (ch) => { let n = 0, q = false; for (const c of firstLine) { if (c === '"') q = !q; else if (!q && c === ch) n++; } return n; };
  const sep = [';', ',', '\t', '|'].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell.trim() === '') { q = true; cell = ''; }
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ''));
}

/** Lecture minimale d'un ZIP (fichiers .xlsx). */
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip');
  const n = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    files[name] = () => {
      const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
      const data = buf.subarray(start, start + size);
      // Limite à la décompression : un faux .xlsx « bombe » ne peut pas saturer la mémoire du serveur.
      return method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: 40 * 1024 * 1024 }) : data;
    };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const xmlText = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(d)).replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');

/** Excel .xlsx : première feuille, valeurs affichées (texte, nombres ; dates gardées en nombre de jours Excel). */
function parseXlsx(buf) {
  const z = unzip(buf);
  const read = (name) => (z[name] ? z[name]().toString('utf8') : '');
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlText(t[1])).join(''));
  let sheet = 'xl/worksheets/sheet1.xml';
  const firstRid = (read('xl/workbook.xml').match(/<sheet\b[^>]*r:id="([^"]+)"/) || [])[1];
  const rel = firstRid && (read('xl/_rels/workbook.xml.rels').match(new RegExp(`<Relationship[^>]*Id="${firstRid}"[^>]*Target="([^"]+)"`)) || read('xl/_rels/workbook.xml.rels').match(new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${firstRid}"`)) || [])[1];
  if (rel) sheet = rel.startsWith('/') ? rel.slice(1) : `xl/${rel.replace(/^\.\//, '')}`;
  if (!z[sheet]) sheet = Object.keys(z).find((k) => /^xl\/worksheets\/[^/]+\.xml$/.test(k));
  if (!sheet) throw new Error('feuille');
  const rows = [];
  const colIdx = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  for (const rm of read(sheet).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || '';
      const ref = (attrs.match(/\br="([A-Z]+)\d+"/) || [])[1];
      const t = (attrs.match(/\bt="(\w+)"/) || [])[1];
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = '';
      if (t === 's') val = shared[Number(v)] || '';
      else if (t === 'inlineStr') val = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => xmlText(x[1])).join('');
      else if (v !== undefined) val = xmlText(v);
      const i = ref ? colIdx(ref) : row.length;
      while (row.length < i) row.push('');
      row[i] = String(val).trim();
    }
    if (row.some((x) => x)) rows.push(row);
  }
  return rows;
}

/** vCard (.vcf) exportée d'un iPhone, d'Android, de Google ou d'Outlook : une ligne par contact. */
const VCARD_COLUMNS = ['Prénom', 'Nom', 'Société', 'Mobile', 'Autre téléphone', 'E-mail', 'Rue', 'Code postal', 'Ville', 'Notes'];
const VCARD_MAPPING = ['first_name', 'last_name', 'company', 'phone', 'phone', 'email', 'address', 'postal_code', 'city', 'notes'];
function parseVcard(text) {
  const lines = text.replace(/=\r?\n/g, (m, off, s) => (/QUOTED-PRINTABLE/i.test(s.slice(s.lastIndexOf('\n', off), off)) ? '' : m)) // lignes coupées en quoted-printable
    .replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const cards = []; let cur = null;
  const unesc = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;:\\])/g, '$1');
  const split = (s) => { const out = []; let c = ''; for (let i = 0; i < s.length; i++) { if (s[i] === '\\' && i + 1 < s.length) { c += s[i] + s[i + 1]; i++; } else if (s[i] === ';') { out.push(unesc(c)); c = ''; } else c += s[i]; } out.push(unesc(c)); return out.map((x) => x.trim()); };
  const qp = (s, charset) => { const bytes = []; for (let i = 0; i < s.length; i++) { if (s[i] === '=' && /^[0-9A-F]{2}$/i.test(s.substr(i + 1, 2))) { bytes.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; } else bytes.push(...Buffer.from(s[i], 'utf8')); } const b = Buffer.from(bytes); return /utf-?8/i.test(charset || 'utf-8') ? b.toString('utf8') : new TextDecoder('windows-1252').decode(b); };
  for (const line of lines) {
    if (/^BEGIN:VCARD/i.test(line)) { cur = { tels: [], emails: [], n: null, fn: '', org: '', adr: null, note: '' }; continue; }
    if (/^END:VCARD/i.test(line)) { if (cur) cards.push(cur); cur = null; continue; }
    if (!cur) continue;
    const colon = line.indexOf(':'); if (colon < 0) continue;
    const [nameRaw, ...params] = line.slice(0, colon).split(';');
    const name = nameRaw.replace(/^[^.]+\./, '').toUpperCase();
    const p = params.join(';').toUpperCase();
    let value = line.slice(colon + 1);
    if (/QUOTED-PRINTABLE/.test(p)) value = qp(value, (p.match(/CHARSET=([\w-]+)/) || [])[1]);
    if (name === 'N') cur.n = split(value);
    else if (name === 'FN') cur.fn = unesc(value).trim();
    else if (name === 'ORG') cur.org = split(value).filter(Boolean).join(' ');
    else if (name === 'TEL') cur.tels.push({ v: unesc(value).replace(/^tel:/i, '').trim(), cell: /CELL|MOBILE|IPHONE/.test(p), pref: /PREF/.test(p) });
    else if (name === 'EMAIL') cur.emails.push(unesc(value).replace(/^mailto:/i, '').trim());
    else if (name === 'ADR' && !cur.adr) cur.adr = split(value);
    else if (name === 'NOTE') cur.note = unesc(value).trim();
  }
  return cards.map((c) => {
    let first = '', last = '';
    if (c.n && (c.n[0] || c.n[1])) { last = c.n[0] || ''; first = [c.n[1], c.n[2]].filter(Boolean).join(' '); } else if (c.fn) ({ first, last } = splitName(c.fn));
    const tels = [...c.tels].sort((a, b) => (b.cell - a.cell) || (b.pref - a.pref)).map((t) => t.v).filter(Boolean);
    const adr = c.adr || [];
    const street = [adr[2], adr[1]].filter(Boolean).join(' ').replace(/\n/g, ', ');
    const notes = [c.note, c.emails.length > 1 ? `Autres e-mails : ${c.emails.slice(1).join(', ')}` : '', tels.length > 2 ? `Autres numéros : ${tels.slice(2).join(', ')}` : ''].filter(Boolean).join('\n');
    return [first, last, c.org, tels[0] || '', tels[1] || '', c.emails[0] || '', street, adr[5] || '', adr[3] || '', notes];
  });
}

/** Lit le fichier envoyé. Renvoie { kind, columns, rows, mapping } ou lève une erreur au message lisible. */
function parseFile(buf, filename = '') {
  const ext = (String(filename).toLowerCase().match(/\.(\w+)$/) || [])[1] || '';
  if (!buf || !buf.length) throw new Error('Le fichier est vide.');
  if (ext === 'xls' || (buf[0] === 0xd0 && buf[1] === 0xcf)) throw new Error('Ancien format Excel (.xls) : dans Excel, faites « Enregistrer sous » › « Classeur Excel (.xlsx) » ou « CSV », puis réessayez.');
  if (ext === 'numbers' || ext === 'ods') throw new Error('Exportez d\'abord ce fichier en .xlsx ou en .csv (menu Fichier › Exporter), puis réessayez.');
  let kind, table;
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    kind = 'xlsx';
    try { table = parseXlsx(buf); } catch { throw new Error('Impossible de lire ce fichier Excel. Enregistrez-le en .xlsx ou en .csv, puis réessayez.'); }
  } else {
    const text = decodeText(buf);
    if (/^\s*BEGIN:VCARD/i.test(text)) {
      const rows = parseVcard(text);
      if (!rows.length) throw new Error('Aucun contact trouvé dans ce fichier vCard.');
      return finish({ kind: 'vcard', columns: VCARD_COLUMNS, rows, mapping: VCARD_MAPPING });
    }
    if (/\u0000/.test(text.slice(0, 2000))) throw new Error('Format de fichier non reconnu. Utilisez un fichier .csv, .xlsx ou .vcf.');
    kind = 'csv'; table = parseCsv(text);
  }
  if (!table.length) throw new Error('Aucune ligne trouvée dans ce fichier.');
  // Première ligne = en-têtes, sauf si elle contient déjà un e-mail ou un numéro (fichier sans en-têtes).
  const width = Math.max(...table.map((r) => r.length));
  const looksLikeData = table[0].some((x) => /@/.test(x) || /^[+0][\d\s./-]{7,}$/.test(x));
  const columns = looksLikeData ? Array.from({ length: width }, (_, i) => `Colonne ${i + 1}`) : Array.from({ length: width }, (_, i) => table[0][i] || `Colonne ${i + 1}`);
  const rows = (looksLikeData ? table : table.slice(1)).map((r) => Array.from({ length: width }, (_, i) => r[i] || ''));
  let mapping = guessMapping(columns);
  if (looksLikeData) mapping = guessFromValues(rows, width);
  return finish({ kind, columns, rows, mapping });
}
function finish(r) {
  if (r.rows.length > MAX_ROWS) throw new Error(`Ce fichier contient ${r.rows.length} lignes : la limite est de ${MAX_ROWS} par import. Coupez-le en plusieurs fichiers.`);
  return r;
}
/** Sans en-têtes : on devine d'après le contenu (e-mail, téléphone, code postal belge). */
function guessFromValues(rows, width) {
  const sample = rows.slice(0, 30);
  const share = (i, re) => sample.filter((r) => re.test(r[i])).length / Math.max(1, sample.filter((r) => r[i]).length);
  const out = Array(width).fill('');
  let named = 0;
  for (let i = 0; i < width; i++) {
    if (share(i, /@/) > 0.6) out[i] = 'email';
    else if (share(i, /^[+0(][\d\s./()-]{7,}$/) > 0.6) out[i] = 'phone';
    else if (share(i, /^\d{4}$/) > 0.6) out[i] = 'postal_code';
    else if (named < 2 && share(i, /^[\p{L}' -]+$/u) > 0.6) out[i] = named++ ? 'last_name' : 'first_name';
  }
  return out;
}

// ---------- Construction des contacts ----------

function splitName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: '', last: parts[0] || '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

/** Date du dernier passage : JJ/MM/AAAA, AAAA-MM-JJ, JJ.MM.AA, nombre de jours Excel. Renvoie AAAA-MM-JJ ou ''. */
function parseDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  let y, m, d;
  let x;
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) [y, m, d] = [x[1], x[2], x[3]];
  else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/))) [d, m, y] = [x[1], x[2], x[3].length === 2 ? `20${x[3]}` : x[3]];
  else if (/^\d{5}(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000).toISOString().slice(0, 10);
  else if ((x = s.match(/^(\d{1,2})[-/.](\d{4})$/))) [d, m, y] = ['1', x[1], x[2]];
  else return '';
  const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (dt.getUTCMonth() !== Number(m) - 1 || Number(y) < 1950) return '';
  const iso = dt.toISOString().slice(0, 10);
  return iso > new Date().toISOString().slice(0, 10) ? '' : iso;
}

/** Une ligne du fichier + la correspondance des colonnes → un contact prêt à importer (ou null). */
function buildContact(row, mapping, columns, account) {
  const vals = (f) => mapping.map((m, i) => (m === f ? String(row[i] || '').trim() : '')).filter(Boolean);
  const first = (f) => vals(f)[0] || '';
  const c = { first_name: first('first_name'), last_name: first('last_name'), email: '', phone: '', address: first('address'), postal_code: first('postal_code'), city: first('city'), work_type: first('work_type'), last_service: '', notes: [], warnings: [] };
  if (!c.first_name && !c.last_name && first('full_name')) { const n = splitName(first('full_name')); c.first_name = n.first; c.last_name = n.last; }
  const company = first('company');
  if (company) { if (!c.first_name && !c.last_name) c.last_name = company; else c.notes.push(`Société : ${company}`); }
  // E-mail : le premier valide ; les autres en note.
  const emails = vals('email').flatMap((v) => v.split(/\s*(?::::|[;,\s])\s*/)).map((e) => e.toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e));
  c.email = emails[0] || '';
  if (emails.length > 1) c.notes.push(`Autres e-mails : ${[...new Set(emails.slice(1))].join(', ')}`);
  // Téléphone : un mobile de préférence (pour les SMS) ; les autres en note.
  const phones = [...new Set(vals('phone').flatMap((v) => v.split(/\s*(?::::|[;,]|\s\/\s|\sou\s)\s*/i)).map((p) => cleanPhone(p, account)).filter(Boolean))];
  const mobile = phones.find((p) => U.isMobile(p));
  c.phone = mobile || phones[0] || '';
  const others = phones.filter((p) => p !== c.phone);
  if (others.length) c.notes.push(`Autre${others.length > 1 ? 's' : ''} numéro${others.length > 1 ? 's' : ''} : ${others.map((p) => U.displayPhone(p) || p).join(', ')}`);
  if (c.phone && !c.phone.startsWith('+')) c.warnings.push('numéro à vérifier');
  // Adresse sur une ligne : « Rue de la Paix 12, 1050 Ixelles »
  const full = first('address_full');
  if (full) {
    const m = full.replace(/\n/g, ', ').match(/^(.*?)[,\s]+(?:B-|BE-)?(\d{4,5})\s+([^,\n]+)/i);
    if (m) { c.address = c.address || m[1].replace(/,\s*$/, '').trim(); c.postal_code = c.postal_code || m[2]; c.city = c.city || m[3].replace(/,?\s*(belgique|belgium|belgi[eë]|france)$/i, '').trim(); } else if (!c.address) c.address = full.replace(/\n/g, ', ');
  }
  if (/^\d{4}\s/.test(c.city) && !c.postal_code) { c.postal_code = c.city.slice(0, 4); c.city = c.city.slice(5).trim(); }
  const rawDate = first('last_service');
  if (rawDate) { c.last_service = parseDate(rawDate); if (!c.last_service) c.warnings.push(`date « ${rawDate.slice(0, 20)} » non comprise`); }
  mapping.forEach((m, i) => { if (m === 'notes' && String(row[i] || '').trim()) c.notes.push(vals('notes').length > 1 || mapping.filter((x) => x === 'notes').length > 1 ? `${columns[i]} : ${String(row[i]).trim()}` : String(row[i]).trim()); });
  c.notes = c.notes.join('\n').slice(0, 2000);
  for (const k of ['first_name', 'last_name', 'address', 'postal_code', 'city', 'work_type']) c[k] = c[k].slice(0, 200);
  if (!c.first_name && !c.last_name && !c.phone && !c.email) return null;
  return c;
}

function cleanPhone(raw, account) {
  let p = String(raw || '').trim();
  if (!p) return '';
  if (/^\d+\.0$/.test(p)) p = p.slice(0, -2); // nombre Excel
  const digits = p.replace(/[^\d+]/g, '');
  if (digits.replace(/\D/g, '').length < 8) return '';
  const cc = U.countryOf(account);
  if (cc !== 'FR' && /^4[5-9]\d{7}$/.test(digits)) p = '0' + digits; // 0 de tête perdu par Excel
  if (cc === 'FR' && /^[1-9]\d{8}$/.test(digits)) p = '0' + digits;
  return U.normalizePhone(p, account.country);
}

const nameKey = (c) => norm(`${c.first_name} ${c.last_name}`);

/**
 * Prépare l'aperçu : chaque ligne devient { i, contact, status, dup } avec status
 *  'nouveau' | 'doublon' (déjà dans Ouvrago) | 'doublon_fichier' (déjà plus haut dans le fichier) | 'vide'.
 */
function preview(db, account, batch) {
  const existing = db.prepare('SELECT id, first_name, last_name, phone, email, postal_code, city FROM leads WHERE account_id=?').all(account.id);
  const byPhone = new Map(), byEmail = new Map(), byName = new Map();
  for (const l of existing) {
    if (l.phone) byPhone.set(l.phone, l);
    if (l.email) byEmail.set(l.email.toLowerCase(), l);
    const k = nameKey(l); if (k.includes(' ')) byName.set(k, l);
  }
  const seen = new Set();
  return batch.rows.map((row, i) => {
    const c = buildContact(row, batch.mapping, batch.columns, account);
    if (!c) return { i, contact: null, status: 'vide' };
    const k = nameKey(c);
    const named = k.includes(' ') ? byName.get(k) : null;
    // Même nom : doublon seulement si rien ne les contredit (autre numéro, autre e-mail, autre code postal).
    const sameName = named && !(c.phone && named.phone && c.phone !== named.phone) && !(c.email && named.email && c.email !== named.email.toLowerCase())
      && !(c.postal_code && named.postal_code && c.postal_code !== named.postal_code) ? named : null;
    const dup = (c.phone && byPhone.get(c.phone)) || (c.email && byEmail.get(c.email)) || sameName || null;
    const keys = [c.phone && `p:${c.phone}`, c.email && `e:${c.email}`, !c.phone && !c.email && k && `n:${k}`].filter(Boolean);
    const inFile = keys.some((x) => seen.has(x));
    keys.forEach((x) => seen.add(x));
    return { i, contact: c, status: dup ? 'doublon' : inFile ? 'doublon_fichier' : 'nouveau', dup };
  });
}

/**
 * Importe les lignes choisies. Les nouveaux contacts sont créés en « Chantier terminé » (anciens clients),
 * sans aucun message envoyé. Un doublon coché complète seulement les champs vides de la fiche existante.
 * opts.reminders : programmer le rappel d'entretien d'après la date du dernier passage.
 */
function runImport(db, account, batch, selected, { reminders = false } = {}) {
  const E = require('./engine');
  const items = preview(db, account, batch).filter((p) => p.contact && selected.has(p.i));
  const res = { created: 0, merged: 0, reminders: 0, late: 0, skipped: 0 };
  const now = new Date();
  const months = Number(E.settingsOf(account).entretien.months) || 12;
  let lateIdx = 0;
  db.exec('BEGIN');
  try {
    for (const p of items) {
      const c = p.contact;
      let leadId;
      if (p.status === 'doublon' && p.dup) {
        const cur = db.prepare('SELECT * FROM leads WHERE id=? AND account_id=?').get(p.dup.id, account.id);
        const fields = {};
        for (const k of ['first_name', 'last_name', 'phone', 'email', 'address', 'postal_code', 'city', 'work_type']) if (!cur[k] && c[k]) fields[k] = c[k];
        if (c.notes && !(cur.notes || '').includes(c.notes)) fields.notes = [cur.notes, c.notes].filter(Boolean).join('\n');
        if (Object.keys(fields).length) { E.updateLead(db, cur.id, fields); E.logEvent(db, account.id, cur.id, 'import', `Fiche complétée par l'import « ${batch.filename} » (${Object.keys(fields).length} champ(s))`); res.merged++; } else res.skipped++;
        leadId = cur.id;
        if (!(reminders && c.last_service)) continue;
      } else if (p.status === 'doublon_fichier') { res.skipped++; continue; } else {
        const l = E.createLead(db, account, { ...c, message: '', consent: reminders ? 1 : 0, status: 'termine' }, { source: 'import', notify: false, confirm: false });
        leadId = l.id;
        E.updateLead(db, l.id, { notes: c.notes || null, completed_at: c.last_service ? `${c.last_service}T10:00:00.000Z` : null });
        E.logEvent(db, account.id, l.id, 'import', `Ancien client importé depuis « ${batch.filename} »${c.last_service ? ` (dernier passage le ${U.frDate(`${c.last_service}T10:00:00Z`, false)})` : ''}`);
        res.created++;
      }
      if (reminders && c.last_service) {
        const last = new Date(`${c.last_service}T10:00:00Z`);
        const due = new Date(last); due.setUTCMonth(due.getUTCMonth() + months);
        // Entretien déjà en retard : on ne prévient pas tout le monde le même jour, les rappels sont étalés sur 30 jours.
        let at = null;
        if (due <= now) { at = new Date(now.getTime() + (1 + (lateIdx++ % 30)) * 86400000); res.late++; }
        if (p.status === 'doublon') E.updateLead(db, leadId, { consent: 1 });
        if (E.scheduleMaintenance(db, account, E.getLead(db, leadId), last, at, { force: true })) res.reminders++;
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return res;
}

module.exports = { FIELDS, MAX_ROWS, parseFile, parseCsv, parseXlsx, parseVcard, decodeText, guessMapping, buildContact, parseDate, preview, runImport, splitName };
