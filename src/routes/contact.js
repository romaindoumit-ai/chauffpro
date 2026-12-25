// « Rappelez-moi » : un artisan intéressé laisse son nom et son numéro (site ouvrago.be, démo, inscription).
// La demande est enregistrée ici d'abord, puis Romain est prévenu (e-mail + téléphone) : même si l'alerte échoue, rien n'est perdu.
const express = require('express');
const U = require('../util');
const TR = require('../trades');
const { appLayout, publicLayout, pageHead, icon, when, APP_NAME } = require('../views');

const MOMENTS = ['Peu importe', 'Le matin', 'Sur le temps de midi', "L'après-midi", 'Le soir après 18 h'];
const FROM = { site: 'site ouvrago.be', demo: 'démo', inscription: "page d'inscription" };
const KEEP_DAYS = 365; // durée annoncée dans la politique de confidentialité
const TEL = '0478 75 36 18', TEL_LINK = 'tel:+32478753618';
const WHATSAPP = `https://wa.me/32478753618?text=${encodeURIComponent("Bonjour Romain, je suis artisan et j'aimerais en savoir plus sur Ouvrago.")}`;

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS callbacks (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, trade TEXT, moment TEXT, message TEXT, origin TEXT,
    done_at TEXT, created_at TEXT NOT NULL)`);
}
/** Efface les demandes de plus d'un an. */
function purge(db, at = new Date()) {
  ensure(db);
  return Number(db.prepare('DELETE FROM callbacks WHERE created_at<=?').run(U.iso(U.addDays(at, -KEEP_DAYS))).changes);
}
const waiting = (db) => { ensure(db); return db.prepare('SELECT COUNT(*) n FROM callbacks WHERE done_at IS NULL').get().n; };

function publicRoutes(db) {
  ensure(db);
  const r = express.Router();
  const hits = require('../security').limiter({ windowMs: 3600000, max: 8 });

  function page(v = {}, error = '') {
    const x = (k) => U.esc(v[k] || '');
    return publicLayout(`Être rappelé · ${APP_NAME()}`, `<div class="card"><h1>Romain vous rappelle</h1>
<p class="muted">Laissez votre numéro. Un appel de 15 minutes sur votre cas, sans engagement.</p>
${error ? `<div class="flash err" role="alert">${U.esc(error)}</div>` : ''}
<form method="post" action="/rappelez-moi"><input type="hidden" name="de" value="${x('de')}">
<label for="cb-name">Votre nom *</label><input id="cb-name" name="name" required maxlength="80" autocomplete="name" value="${x('name')}">
<label for="cb-phone">Votre numéro *</label><input id="cb-phone" name="phone" type="tel" required maxlength="30" autocomplete="tel" placeholder="0470 12 34 56" value="${x('phone')}">
<div class="row"><div><label for="cb-trade">Votre métier</label><select id="cb-trade" name="metier"><option value="">Choisir</option>${TR.tradeOptions(v.metier || null).replace(v.metier ? '' : / selected/g, '')}</select></div>
<div><label for="cb-when">Quand vous appeler ?</label><select id="cb-when" name="moment">${MOMENTS.map((m) => `<option${m === v.moment ? ' selected' : ''}>${U.esc(m)}</option>`).join('')}</select></div></div>
<label for="cb-msg">Un mot sur votre besoin (facultatif)</label><textarea id="cb-msg" name="message" maxlength="1000">${x('message')}</textarea>
<input class="hp" name="ne_pas_remplir" tabindex="-1" autocomplete="off" aria-hidden="true">
<p><button class="btn" style="width:100%">Rappelez-moi</button></p>
<p class="small muted">Votre numéro sert uniquement à vous rappeler. <a href="/confidentialite">Confidentialité</a></p></form>
<p class="small">Plus rapide : <a href="${WHATSAPP}" rel="noopener">écrire sur WhatsApp</a> ou appeler le <a href="${TEL_LINK}">${TEL}</a>. Déjà décidé ? <a href="/inscription${v.metier ? `?metier=${encodeURIComponent(v.metier)}` : ''}">Créer votre compte</a>.</p></div>`, { legal: true });
  }

  r.get('/rappelez-moi', (req, res) => {
    // Depuis une démo : le métier est déjà connu, et le nom et le numéro aussi si la démo a été préparée pour ce prospect.
    const a = req.account && req.account.is_demo ? req.account : null;
    const link = a ? require('../demo').linkOfAccount(db, a.id) : null;
    const q = (k, n) => String(req.query[k] || '').slice(0, n);
    res.send(page({
      de: a ? 'demo' : q('de', 20), metier: a ? a.trade : TR.TRADES[req.query.metier] ? req.query.metier : '',
      name: link ? [link.owner_name, link.company_name].filter(Boolean).join(', ') : '', phone: link ? U.displayPhone(link.phone) : '',
    }));
  });

  r.post('/rappelez-moi', (req, res) => {
    const b = req.body || {};
    const f = (k, n) => String(b[k] || '').trim().slice(0, n);
    const v = { name: f('name', 80), phone: f('phone', 30), metier: TR.TRADES[b.metier] ? b.metier : '', moment: MOMENTS.includes(b.moment) ? b.moment : MOMENTS[0], message: f('message', 1000), de: FROM[b.de] ? b.de : '' };
    if (hits.hit(req.ip)) return res.status(429).send(page(v, `Trop de demandes depuis votre connexion. Appelez directement le ${TEL}.`));
    const phone = U.normalizePhone(v.phone, 'BE');
    if (!v.name) return res.status(400).send(page(v, 'Indiquez votre nom.'));
    if (!phone) return res.status(400).send(page(v, 'Ce numéro semble incomplet. Exemple : 0470 12 34 56.'));
    // Champ caché rempli : souvent un robot, parfois le remplissage automatique du navigateur. On garde la demande et on le signale, pour ne jamais perdre un artisan.
    if (b.ne_pas_remplir) v.message = `[Peut-être un robot] ${v.message}`.trim();
    const now = new Date();
    // Double clic ou page rechargée : une seule demande par numéro et par heure.
    const twice = db.prepare('SELECT 1 FROM callbacks WHERE phone=? AND done_at IS NULL AND created_at>?').get(phone, U.iso(U.addHours(now, -1)));
    if (!twice) {
      db.prepare('INSERT INTO callbacks (name, phone, trade, moment, message, origin, created_at) VALUES (?,?,?,?,?,?,?)').run(v.name, phone, v.metier, v.moment, v.message, v.de, U.iso(now));
      const trade = v.metier ? TR.TRADES[v.metier].label : 'métier non précisé';
      require('../billing').notifyAdmin(db, `À rappeler : ${v.name}`, `${v.name} (${trade}) demande à être rappelé au ${U.displayPhone(phone)}.\nMoment : ${v.moment}\nVenu de : ${FROM[v.de] || 'lien direct'}${v.message ? `\nMessage : ${v.message}` : ''}\nToutes les demandes : ${require('../engine').BASE()}/admin/rappels`);
    }
    res.redirect(303, '/rappelez-moi/merci');
  });

  r.get('/rappelez-moi/merci', (req, res) => res.send(publicLayout(`Demande reçue · ${APP_NAME()}`, `<div class="card"><h1>C'est noté, merci !</h1>
<p>Romain vous rappelle personnellement. Si c'est pressé, écrivez-lui sur <a href="${WHATSAPP}" rel="noopener">WhatsApp</a> ou appelez le <a href="${TEL_LINK}">${TEL}</a>.</p>
<p><a class="btn" href="/demo">Essayer la démo en attendant</a> <a class="btn sec" href="https://ouvrago.be/">Retour au site</a></p></div>`, { legal: true })));
  return r;
}

/** /admin/rappels : liste des demandes, à cocher une fois l'appel passé. */
function adminRoutes(db) {
  const r = express.Router();
  r.get('/rappels', (req, res) => {
    purge(db);
    const rows = db.prepare('SELECT * FROM callbacks ORDER BY done_at IS NOT NULL, created_at DESC LIMIT 200').all().map((c) => `<tr${c.done_at ? ' class="muted"' : ''}><td><b>${U.esc(c.name)}</b><div class="small muted">${U.esc(c.trade && TR.TRADES[c.trade] ? TR.TRADES[c.trade].label : 'Métier non précisé')} · ${U.esc(FROM[c.origin] || 'lien direct')}</div></td>
<td><a href="tel:${U.esc(c.phone)}">${U.esc(U.displayPhone(c.phone))}</a><div class="small muted">${U.esc(c.moment || '')}</div></td><td>${U.esc(c.message || '')}</td><td>${when(c.created_at)}</td>
<td><form method="post" action="/admin/rappels/${c.id}"><button class="btn sm${c.done_at ? ' sec' : ''}">${c.done_at ? 'À rappeler de nouveau' : `${icon('check')}Rappelé`}</button></form></td></tr>`).join('');
    res.send(appLayout(req, 'Artisans à rappeler', `${pageHead('Artisans à rappeler', 'Demandes « Rappelez-moi » du site, de la démo et de la page d\'inscription. Effacées au bout d\'un an.', '<a class="btn sec" href="/admin/interesses">Tous les artisans intéressés</a>')}
${rows ? `<div class="tbl-wrap" style="overflow-x:auto"><table><tr><th>Artisan</th><th>Numéro</th><th>Message</th><th>Reçue</th><th></th></tr>${rows}</table></div>` : '<div class="card muted">Aucune demande pour l\'instant.</div>'}`, 'interesses'));
  });
  r.post('/rappels/:id', (req, res) => {
    db.prepare('UPDATE callbacks SET done_at=CASE WHEN done_at IS NULL THEN ? END WHERE id=?').run(U.iso(new Date()), req.params.id);
    res.redirect(req.body.back === '/admin/interesses' ? '/admin/interesses' : '/admin/rappels');
  });
  return r;
}

module.exports = { ensure, publicRoutes, adminRoutes, purge, waiting };
