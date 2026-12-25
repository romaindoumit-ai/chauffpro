// Vrai fichier PDF du devis, dessiné à partir de la copie figée (ou du brouillon pour l'aperçu de l'artisan).
// Le PDF d'un devis accepté contient la preuve d'accord ; il est créé une seule fois puis gardé en base.
const path = require('node:path');
const PDFDocument = require('pdfkit');
const U = require('./util');
const Q = require('./quotes');
const QV = require('./quoteversions');
const QT = require('./quotetext');
const I = require('./i18n');

const FONT = path.join(__dirname, 'fonts');
const INK = '#0f1115', MUT = '#6e727b', LINE = '#dfe1e5';
const M = 48, W = 595.28 - 2 * M, BOTTOM = 841.89 - 60;

/** Logo de l'artisan (module images de la fiche entreprise). Un logo illisible ne doit jamais bloquer un devis. */
function logoOf(db, accountId) {
  try { return require('./images').logo(db, accountId); } catch { return undefined; }
}
const clean = (s) => String(s ?? '').replace(/\r/g, '').replace(/[\u202f\u00a0]/g, ' ');
const eur = (n) => clean(Q.eur2(n));

/** v = version (contenu figé + décision) ; draft = aperçu pas encore envoyé. */
function render(account, v, { logo, draft = false } = {}) {
  const c = v.content, core = c.core, lang = c.lang, t = QT.t(lang), l = Q.labels(lang);
  const color = /^#[0-9a-f]{6}$/i.test(account.primary_color || '') ? account.primary_color : INK;
  const doc = new PDFDocument({ size: 'A4', margin: M, bufferPages: true, info: { Title: `${l.quote} ${core.ref || ''}`.trim(), Author: c.artisan.name, CreationDate: new Date(v.decided_at || v.sent_at) } });
  const chunks = [];
  const done = new Promise((ok, ko) => { doc.on('data', (d) => chunks.push(d)); doc.on('end', () => ok(Buffer.concat(chunks))); doc.on('error', ko); });
  doc.registerFont('r', path.join(FONT, 'Inter-Regular.ttf')); doc.registerFont('b', path.join(FONT, 'Inter-SemiBold.ttf'));
  const text = (s, x, y, o = {}) => { doc.font(o.bold ? 'b' : 'r').fontSize(o.size || 9.5).fillColor(o.color || INK).text(clean(s), x, y, { width: o.width || W, align: o.align || 'left', lineGap: 1.5 }); return doc.y; };
  const height = (s, o = {}) => doc.font(o.bold ? 'b' : 'r').fontSize(o.size || 9.5).heightOfString(clean(s), { width: o.width || W, lineGap: 1.5 });
  const rule = (y, col = LINE) => doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.7).strokeColor(col).stroke();
  let y = M;
  const room = (h) => { if (y + h <= BOTTOM) return false; doc.addPage(); y = M; return true; };

  // En-tête : logo ou nom, coordonnées de l'artisan à gauche, client à droite
  doc.rect(0, 0, 595.28, 6).fill(color);
  if (logo) { try { doc.image(logo.data, M, y, { fit: [150, 56] }); y += 66; } catch { /* logo illisible : le nom suffit */ } }
  const half = W / 2 - 12, top = y;
  const left = [c.artisan.address, c.artisan.bce && `${U.C(account).bizShort} ${c.artisan.bce}`, U.displayPhone(c.artisan.phone), c.artisan.email].filter(Boolean).join('\n');
  let yl = text(c.artisan.name, M, top, { bold: true, size: 13, width: half }) + 2;
  if (left) yl = text(left, M, yl, { color: MUT, width: half });
  const right = [c.client.address, [c.client.postal_code, c.client.city].filter(Boolean).join(' '), U.displayPhone(c.client.phone), c.client.email, core.client_vat && `${l.clientVat} ${core.client_vat}`].filter(Boolean).join('\n');
  let yr = text(l.client, M + half + 24, top, { color: MUT, size: 8.5, width: half });
  yr = text(c.client.name || '-', M + half + 24, yr + 1, { bold: true, size: 11, width: half }) + 1;
  if (right) yr = text(right, M + half + 24, yr, { color: MUT, width: half });
  y = Math.max(yl, yr) + 22;

  y = text(`${l.quote} ${core.ref || ''}`.trim(), M, y, { bold: true, size: 18 }) + 2;
  const meta = [c.version > 1 && `${t('version')} ${c.version}`, `${l.date}${lang === 'nl' ? ':' : ' :'} ${QT.day(v.sent_at, lang)}`, v.valid_until && l.until(QT.day(v.valid_until, lang)).replace(/\.$/, ''), c.work_type && I.workLabel(c.work_type, lang)].filter(Boolean).join('  ·  ');
  y = text(meta, M, y, { color: MUT }) + 14;

  if (core.lines.length) {
    const vat = core.regime === 'normal', chosen = v.chosen || [], tot = Q.totals(core.lines, { ...core, chosen });
    // Colonnes : description, quantité, prix, (TVA), total
    const cw = vat ? [W - 270, 62, 80, 42, 86] : [W - 238, 62, 86, 0, 90];
    const cx = cw.map((_, i) => M + cw.slice(0, i).reduce((s, n) => s + n, 0));
    const cells = (a, o = {}) => { let h = 0; a.forEach((s, i) => { if (!cw[i]) return; text(s, cx[i] + (i ? 4 : 0), y, { ...o, width: cw[i] - 6, align: i ? 'right' : 'left' }); h = Math.max(h, doc.y - y); }); return h; };
    const header = () => { y += cells([l.desc, l.qty, vat ? l.price : l.plainPrice, l.vat, vat ? l.total : l.plainTotal], { size: 7.8, color: MUT }) + 4; rule(y, INK); y += 6; };
    header();
    core.lines.forEach((x, i) => {
      if (x.kind === 'titre') { if (room(height(x.desc, { bold: true, size: 10 }) + 34)) header(); y = text(x.desc, M, y + 4, { bold: true, size: 10 }) + 5; rule(y); y += 6; return; }
      const on = x.kind !== 'option' || chosen.includes(i);
      const desc = x.kind === 'option' ? `${x.desc}\n${l.option}${on ? ' ✓' : `, ${l.notIn}`}` : x.desc;
      if (room(height(desc, { width: cw[0] - 6 }) + 12)) header();
      const h = cells([desc, `${String(x.qty).replace('.', ',')}${x.unit ? ` ${Q.unitLabel(x.unit, lang)}` : ''}`, eur(x.price), Q.pct(x.vat), eur(tot.lineTotals[i])], on ? {} : { color: MUT });
      y += h + 5; rule(y); y += 6;
    });
    const rows = Q.sumRows(core, tot, lang);
    room(rows.length * 17 + 10); y += 4;
    for (const [lab, val, big] of rows) {
      if (big) { doc.moveTo(M + W - 250, y).lineTo(M + W, y).lineWidth(1).strokeColor(INK).stroke(); y += 5; }
      text(lab, M + W - 250, y, { width: 160, bold: big, size: big ? 11 : 9.5 }); const y1 = doc.y;
      text(eur(val), M + W - 90, y, { width: 90, align: 'right', bold: big, size: big ? 11 : 9.5 }); y = Math.max(y1, doc.y) + 4;
    }
    y += 10;
    const small = (s, o = {}) => { room(Math.min(height(s, o), 300) + 6); y = text(s, M, y, o) + 6; };
    for (const n of Q.vatNotes(account, core, tot, lang)) small(n, { size: 8, color: MUT });
    if (core.notes) small(core.notes);
    if (core.deposit && c.artisan.iban) small(t('deposit_due', eur(tot.deposit), c.artisan.iban, core.ref), {});
  } else if (v.amount != null) y = text(`${l.toPay} : ${eur(v.amount)}`, M, y, { bold: true, size: 13 }) + 10;

  if (core.withdraw) {
    const contact = [c.artisan.name, c.artisan.address, c.artisan.email].filter(Boolean).join(', ');
    room(150); y = text(t('wd_t'), M, y + 8, { bold: true, size: 10 }) + 3;
    for (const s of [t('wd_1'), t('wd_2', contact), t('wd_3'), t('wd_4')]) { room(height(s, { size: 8 }) + 4); y = text(s, M, y, { size: 8 }) + 4; }
    room(100); y = text(t('wd_form_t'), M, y + 4, { bold: true, size: 8 }) + 2; y = text(t('wd_form', contact), M, y, { size: 8, color: MUT }) + 6;
  }

  // Preuve d'accord
  if (['accepte', 'retracte'].includes(v.state)) {
    const online = v.decided_by === 'client';
    const opts = core.lines.some((x) => x.kind === 'option') && ((v.chosen || []).map((i) => core.lines[i].desc).join(', ') || t('p_none'));
    const rows = [[t('p_date'), QT.dateTime(v.decided_at, lang)], v.amount != null && [t('p_amount'), eur(v.amount)], opts && [t('p_opts'), opts],
      online && v.start_early && [t('p_early'), t('p_yes')], online && v.signer_ip && [t('p_ip'), v.signer_ip], online && v.signer_ua && [t('p_ua'), v.signer_ua], [t('p_hash'), v.hash]].filter(Boolean);
    const sig = v.signature && Buffer.from(v.signature, 'base64');
    room(rows.length * 16 + 60 + (sig ? 80 : 0)); y += 10;
    rule(y, color); y += 10;
    y = text(t('p_title'), M, y, { bold: true, size: 12, color }) + 4;
    y = text(online ? t('p_client', v.signer_name || c.client.name || l.client) : t('p_pro'), M, y, { bold: true }) + 5;
    if (online && v.signer_name) y = text(`${t('p_check')}« ${t('check', core.ref)} »`, M, y, { size: 8.5 }) + 5;
    for (const [k, val] of rows) { text(k, M, y, { size: 8.5, color: MUT, width: 170 }); const y1 = doc.y; text(val, M + 176, y, { size: 8.5, width: W - 176 }); y = Math.max(y1, doc.y) + 3; }
    if (sig) { try { text(t('p_sign'), M, y + 4, { size: 8.5, color: MUT, width: 170 }); doc.image(sig, M + 176, y, { fit: [200, 70] }); y += 76; } catch { /* signature illisible */ } }
    if (v.late) y = text(t('p_late'), M, y + 2, { size: 8, color: MUT }) + 4;
    if (v.withdrawn_at) y = text(`${t('withdrawn', QT.dateTime(v.withdrawn_at, lang))} (${v.withdrawn_name || ''})`, M, y + 4, { bold: true, color: '#c42b2b' });
  }

  // Pied de page (et filigrane d'un brouillon) sur chaque page
  const n = doc.bufferedPageRange().count;
  for (let i = 0; i < n; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // le pied de page est dans la marge : sans cela, une page vide serait ajoutée
    if (draft) { doc.save().rotate(-35, { origin: [297, 420] }).font('b').fontSize(80).fillColor('#000', 0.06).text(t('draft'), 0, 380, { width: 595, align: 'center' }).restore(); doc.fillColor(INK, 1); }
    text([c.artisan.name, c.artisan.bce && `${U.C(account).bizShort} ${c.artisan.bce}`, core.ref].filter(Boolean).join(' · '), M, 805, { size: 7.5, color: MUT, width: W - 80 });
    text(`${t('page')} ${i + 1}/${n}`, M + W - 80, 805, { size: 7.5, color: MUT, width: 80, align: 'right' });
  }
  doc.end();
  return done;
}

/** PDF d'une version envoyée. Une fois acceptée, le fichier est gardé tel quel (il ne changera plus jamais). */
async function versionPdf(db, id) {
  const v = QV.byId(db, id);
  if (!v) return null;
  const kept = v.state === 'accepte' && db.prepare('SELECT pdf FROM quote_versions WHERE id=?').get(id).pdf;
  if (kept) return Buffer.from(kept);
  const account = db.prepare('SELECT * FROM accounts WHERE id=?').get(v.account_id);
  const pdf = await render(account, v, { logo: logoOf(db, account.id) });
  if (v.state === 'accepte') db.prepare("UPDATE quote_versions SET pdf=? WHERE id=? AND state='accepte'").run(pdf, id);
  return pdf;
}
/** Aperçu du brouillon, avec filigrane. */
function draftPdf(db, account, lead) {
  const at = U.iso(new Date()), core = Q.draft(account, lead);
  core.withdraw = QV.withdrawalOn(db) && core.regime !== 'autoliq' && !core.client_vat && core.withdraw !== 'non';
  const content = { core, version: 1, lang: lead.lang === 'nl' ? 'nl' : 'fr', work_type: lead.work_type,
    artisan: { name: account.company_name, address: account.address, bce: account.siret, phone: account.phone, email: account.email, iban: Q.prefs(account).iban },
    client: { name: [lead.first_name, lead.last_name].filter(Boolean).join(' '), address: lead.address, postal_code: lead.postal_code, city: lead.city, phone: lead.phone, email: lead.email } };
  return render(account, { content, state: 'brouillon', sent_at: at, valid_until: QV.validUntil(new Date(), core.valid_days), amount: QV.amountOf(core), chosen: [] }, { logo: logoOf(db, account.id), draft: true });
}
/** PDF du devis d'un client : la version en cours si elle existe, sinon le brouillon. Null si la fiche n'a pas de devis. */
async function quotePdf(db, account, lead) {
  const v = QV.current(db, lead);
  if (v) return versionPdf(db, v.id);
  return Q.parse(lead).length ? draftPdf(db, account, lead) : null;
}

const fileName = (v) => `${v.content.lang === 'nl' ? 'offerte' : 'devis'}-${String(v.ref || v.id).replace(/[^\w.-]+/g, '-')}${v.version > 1 ? `-v${v.version}` : ''}${v.state === 'accepte' ? (v.content.lang === 'nl' ? '-aanvaard' : '-accepte') : ''}.pdf`;
/** Pièces jointes de l'e-mail d'une version : le PDF (devis de l'appli, ou preuve d'accord) et le fichier fait ailleurs. */
async function attachments(db, id) {
  const v = QV.byId(db, id), out = [];
  if (!v) return out;
  if (v.content.core.lines.length || v.state !== 'envoye') out.push({ name: fileName(v), data: await versionPdf(db, id) });
  const f = QV.file(db, v);
  if (f) out.push({ name: `devis-original.${{ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[f.mime] || 'pdf'}`, data: Buffer.from(f.data) });
  return out;
}
function send(res, data, name) {
  res.removeHeader('Content-Security-Policy');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(data);
}

module.exports = { quotePdf, versionPdf, draftPdf, attachments, fileName, send };
