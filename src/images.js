// Photos : celles que le client joint à sa demande (lead_photos), le logo et les photos de chantiers de l'artisan (account_images).
// Le navigateur les réduit avant l'envoi (public/client.js). Ici on vérifie le vrai format, on retire la position GPS
// et on limite la place prise : le disque de production ne fait que 1 Go.
const express = require('express');
const QF = require('./quotefiles');
const U = require('./util');

const MB = 1024 * 1024;
const LEAD_MAX = 5, SITE_MAX = 12;
const FILE_MAX = 5 * MB;
const ACCOUNT_MAX = () => (Number(process.env.PHOTOS_MAX_MB) || 60) * MB; // photos de clients, par artisan
const TOTAL_MAX = () => (Number(process.env.PHOTOS_TOTAL_MAX_MB) || 400) * MB; // tous artisans confondus
const DRAFT_HOURS = 2;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png' };

const multipart = express.raw({ type: 'multipart/form-data', limit: '16mb' });

/** Champs et photos d'un formulaire (multipart ou classique). */
async function parseForm(req) {
  if (!Buffer.isBuffer(req.body)) return { fields: req.body || {}, files: [] };
  const fd = await new Response(req.body, { headers: { 'content-type': req.headers['content-type'] || '' } }).formData();
  const fields = {}, files = [];
  for (const [k, v] of fd.entries()) {
    if (typeof v === 'string') fields[k] = v;
    else if (v && v.size && files.length < 20) files.push({ field: k, data: Buffer.from(await v.arrayBuffer()) });
  }
  return { fields, files };
}

/** JPEG sans ses informations cachées (lieu GPS, date, appareil). On garde seulement le sens de la photo. */
function cleanJpeg(buf) {
  const out = [buf.subarray(0, 2)];
  let i = 2, turn = 1;
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const m = buf[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xda) break; // début de l'image elle-même
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return null;
    if (m === 0xe1) turn = orientation(buf.subarray(i + 4, i + 2 + len)) || turn;
    // On garde APP0 (JFIF), APP2 (couleurs) et APP14 (Adobe) ; les autres blocs APP et les commentaires partent.
    if (!((m >= 0xe1 && m <= 0xef && m !== 0xe2 && m !== 0xee) || m === 0xfe)) out.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  if (buf[i] !== 0xff || buf[i + 1] !== 0xda) return null;
  if (turn > 1) out.splice(1, 0, Buffer.from([0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0]));
  // On s'arrête à la vraie fin de l'image : des téléphones ajoutent derrière une vidéo ou une seconde photo, avec leur lieu.
  let j = i + 2;
  for (;;) {
    j = buf.indexOf(0xff, j);
    if (j < 0 || j + 1 >= buf.length) { j = buf.length; break; } // image coupée : le navigateur affiche ce qu'il peut
    const m = buf[j + 1];
    if (m === 0xd9) { j += 2; break; }
    if (m === 0xff) j += 1;
    else if (m === 0 || (m >= 0xd0 && m <= 0xd7)) j += 2;
    else j += j + 4 <= buf.length ? 2 + buf.readUInt16BE(j + 2) : 2;
  }
  out.push(buf.subarray(i, j));
  return Buffer.concat(out);
}
function orientation(x) {
  if (x.toString('latin1', 0, 6) !== 'Exif\0\0' || x.length < 20) return 0;
  const t = x.subarray(6), le = t[0] === 0x49, u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)), u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  try {
    const ifd = u32(4), n = u16(ifd);
    for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 0; } }
  } catch { /* bloc abîmé : on l'ignore */ }
  return 0;
}
/** PNG sans ses textes et informations cachés. */
function cleanPng(buf) {
  const out = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i), type = buf.toString('latin1', i + 4, i + 8), end = i + 12 + len;
    if (end > buf.length) return null;
    if (!['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME'].includes(type)) out.push(buf.subarray(i, end));
    if (type === 'IEND') return Buffer.concat(out);
    i = end;
  }
  return null;
}

/** Fichier reçu → { mime, data } prêt à garder, ou { error } : 'format' | 'size'. */
function prepare(data) {
  if (data.length > FILE_MAX) return { error: 'size' };
  const mime = QF.sniff(data);
  const clean = mime === 'image/jpeg' ? cleanJpeg(data) : mime === 'image/png' ? cleanPng(data) : null;
  return clean ? { mime, data: clean } : { error: 'format' };
}

// ---------- Photos d'une demande ----------
const sum = (db, sql, ...a) => db.prepare(sql).get(...a).n || 0;
/**
 * Garde les photos en attente (formulaire pas encore accepté) sous une clé secrète : si le formulaire revient avec
 * une erreur, le client ne les choisit pas une deuxième fois. Renvoie { draft, count, skipped }.
 */
function saveDraft(db, account, files, draft = '') {
  const key = /^[\w-]{16,64}$/.test(draft || '') ? draft : '';
  db.prepare("DELETE FROM lead_photos WHERE lead_id IS NULL AND created_at<datetime('now', ?)").run(`-${DRAFT_HOURS} hours`);
  let count = key ? sum(db, 'SELECT COUNT(*) n FROM lead_photos WHERE draft=? AND account_id=? AND lead_id IS NULL', key, account.id) : 0, skipped = 0;
  const id = count ? key : U.token();
  for (const f of files) {
    const p = count >= LEAD_MAX ? { error: 'count' } : prepare(f.data);
    if (p.error || !room(db, account.id, p.data.length)) { skipped++; continue; }
    db.prepare("INSERT INTO lead_photos (account_id, draft, mime, size, data, created_at) VALUES (?,?,?,?,?,datetime('now'))").run(account.id, id, p.mime, p.data.length, p.data);
    count++;
  }
  return { draft: count ? id : '', count, skipped };
}
/** Place disponible ? Les photos des projets terminés ou perdus depuis plus de 6 mois laissent la leur aux nouvelles. */
function room(db, accountId, size) {
  const used = () => sum(db, 'SELECT COALESCE(SUM(size),0) n FROM lead_photos WHERE account_id=?', accountId);
  if (used() + size > ACCOUNT_MAX()) {
    db.prepare(`DELETE FROM lead_photos WHERE account_id=? AND lead_id IN (SELECT id FROM leads WHERE account_id=? AND status IN ('termine','refuse','perdu') AND updated_at<?)`).run(accountId, accountId, U.iso(U.addDays(new Date(), -182)));
    if (used() + size > ACCOUNT_MAX()) return false;
  }
  return sum(db, 'SELECT COALESCE(SUM(size),0) n FROM lead_photos') + size <= TOTAL_MAX();
}
const attach = (db, accountId, draft, leadId) => (draft ? db.prepare('UPDATE lead_photos SET lead_id=?, draft=NULL WHERE draft=? AND account_id=? AND lead_id IS NULL').run(leadId, draft, accountId).changes : 0);
const ofLead = (db, leadId) => db.prepare('SELECT id, mime, size FROM lead_photos WHERE lead_id=? ORDER BY id').all(leadId);
const leadPhoto = (db, accountId, leadId, id) => db.prepare('SELECT * FROM lead_photos WHERE id=? AND lead_id=? AND account_id=?').get(id, leadId, accountId);

// ---------- Logo et photos du mini-site ----------
const logo = (db, accountId) => db.prepare("SELECT id, mime, data FROM account_images WHERE account_id=? AND kind='logo'").get(accountId);
const ofSite = (db, accountId) => db.prepare('SELECT id, kind, mime FROM account_images WHERE account_id=? ORDER BY kind, id').all(accountId);
const siteImage = (db, accountId, id) => db.prepare('SELECT * FROM account_images WHERE id=? AND account_id=?').get(id, accountId);
const removeSite = (db, accountId, id) => db.prepare('DELETE FROM account_images WHERE id=? AND account_id=?').run(id, accountId).changes;
/** Ajoute des photos de chantiers, ou remplace le logo. Renvoie { added, error }. */
function addSite(db, accountId, kind, files) {
  let added = 0, error = '';
  for (const f of files) {
    const p = prepare(f.data);
    if (p.error) { error = p.error === 'size' ? 'Photo trop lourde (5 Mo au maximum).' : 'Format non reconnu : choisissez une image JPG ou PNG.'; continue; }
    if (kind === 'logo') db.prepare("DELETE FROM account_images WHERE account_id=? AND kind='logo'").run(accountId);
    else if (sum(db, "SELECT COUNT(*) n FROM account_images WHERE account_id=? AND kind='photo'", accountId) >= SITE_MAX) { error = `${SITE_MAX} photos au maximum : supprimez-en une pour en ajouter.`; break; }
    db.prepare("INSERT INTO account_images (account_id, kind, mime, size, data, created_at) VALUES (?,?,?,?,?,datetime('now'))").run(accountId, kind, p.mime, p.data.length, p.data);
    added++;
    if (kind === 'logo') break;
  }
  return { added, error };
}

/** Envoie l'image au navigateur, jamais interprétée comme une page. */
function send(res, img, { shared = false } = {}) {
  res.set({ 'Content-Type': img.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename="photo-${img.id}.${EXT[img.mime]}"`, 'Cache-Control': shared ? 'public, max-age=604800, immutable' : 'private, max-age=3600' });
  res.end(Buffer.from(img.data));
}

module.exports = { LEAD_MAX, SITE_MAX, EXT, multipart, parseForm, prepare, saveDraft, attach, ofLead, leadPhoto, logo, ofSite, siteImage, addSite, removeSite, send };
