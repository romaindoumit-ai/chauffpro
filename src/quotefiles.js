// Devis fait dans un autre logiciel (Trust Up, Excel, Word, papier…) : l'artisan joint le PDF ou une photo.
// Le fichier est gardé dans la base, montré au client sur la page de son devis, et les relances partent comme d'habitude.
const express = require('express');

const MAX_BYTES = 6 * 1024 * 1024;
// Formulaires avec fichier (multipart) : lus seulement sur les routes qui en ont besoin.
// Garde placée AVANT la lecture du fichier : la démo est ouverte à tous, un fichier refusé ne doit pas occuper la mémoire.
const MB = 1024 * 1024;
const DEMO_MAX = 2 * MB;                              // un devis PDF normal pèse quelques centaines de Ko
const quota = (isDemo) => (isDemo ? 5 : 200) * MB;    // place totale des fichiers d'un compte (disque de 1 Go partagé)
const { limiter } = require('./security');
const perDemo = limiter({ windowMs: 3600000, max: 10 }), perAccount = limiter({ windowMs: 3600000, max: 120 });
function guard(req, res, next) {
  const a = req.account || {}, size = Number(req.headers['content-length'] || 0);
  const refuse = (status, msg) => {
    req.resume(); // le reste de l'envoi est ignoré, sans être gardé en mémoire
    if (/\/(lire|fichier)$/.test(req.path)) return res.status(status).json({ ok: false, error: msg });
    res.redirect(303, `${req.path.startsWith('/demandes/') ? `/app/demandes/${Number(req.params.id)}` : '/app/devis-externe'}?err=${encodeURIComponent(msg)}`);
  };
  if (a.is_demo && (!size || size > DEMO_MAX)) return refuse(413, 'Fichier trop lourd pour la démo (2 Mo au maximum).');
  if ((a.is_demo ? perDemo : perAccount).hit(a.id)) return refuse(429, 'Trop de fichiers envoyés. Réessayez dans une heure.');
  next();
}
const multipart = [guard, express.raw({ type: 'multipart/form-data', limit: '8mb' })];

/** Champs et fichiers d'un formulaire multipart (lecture par le moteur de Node, sans dépendance). */
async function parseForm(req) {
  if (!Buffer.isBuffer(req.body)) return { fields: req.body || {}, files: {} };
  const fd = await new Response(req.body, { headers: { 'content-type': req.headers['content-type'] || '' } }).formData();
  const fields = {}, files = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v === 'string') fields[k] = v;
    else if (v && v.size) files[k] = { name: String(v.name || 'devis').slice(0, 120), data: Buffer.from(await v.arrayBuffer()) };
  }
  return { fields, files };
}

/** Type réel du fichier d'après ses premiers octets (on ne fait pas confiance au nom ni au navigateur). */
function sniff(buf) {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

/** Enregistre (ou remplace) le fichier du devis. Renvoie un message d'erreur, ou null si tout va bien. */
function save(db, accountId, leadId, file) {
  if (!file || !file.data || !file.data.length) return null;
  if (file.data.length > MAX_BYTES) return 'Fichier trop lourd (6 Mo au maximum).';
  const mime = sniff(file.data);
  if (!mime) return 'Format non reconnu : joignez un PDF, ou une photo JPG ou PNG du devis.';
  const used = db.prepare('SELECT COALESCE(SUM(size),0) n FROM quote_files WHERE account_id=? AND lead_id<>?').get(accountId, leadId).n;
  const acc = db.prepare('SELECT is_demo FROM accounts WHERE id=?').get(accountId);
  if (used + file.data.length > quota(acc && acc.is_demo)) return acc && acc.is_demo ? 'La démo ne garde que quelques fichiers.' : 'Votre espace de fichiers est plein. Contactez-nous pour l\'agrandir.';
  db.prepare(`INSERT INTO quote_files (lead_id, account_id, filename, mime, size, data, created_at) VALUES (?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(lead_id) DO UPDATE SET filename=excluded.filename, mime=excluded.mime, size=excluded.size, data=excluded.data, created_at=excluded.created_at`)
    .run(leadId, accountId, file.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_'), mime, file.data.length, file.data);
  return null;
}

const info = (db, leadId) => db.prepare('SELECT lead_id, filename, mime, size, created_at FROM quote_files WHERE lead_id=?').get(leadId);
const get = (db, leadId) => db.prepare('SELECT * FROM quote_files WHERE lead_id=?').get(leadId);
const remove = (db, leadId) => db.prepare('DELETE FROM quote_files WHERE lead_id=?').run(leadId);

/** Envoie le fichier au navigateur, affiché dans l'onglet (PDF ou image), jamais interprété comme une page. */
function send(res, f) {
  const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[f.mime];
  const name = (f.filename || 'devis').replace(/\.[a-z0-9]{2,4}$/i, '') + '.' + ext;
  // Fichier brut (pas une page) : sans la politique de contenu des pages, que certains lecteurs PDF refusent.
  res.removeHeader('Content-Security-Policy');
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Content-Disposition', `inline; filename="devis.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.end(Buffer.from(f.data));
}

module.exports = { guard, multipart, parseForm, sniff, save, info, get, remove, send, MAX_BYTES };
